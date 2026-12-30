'use strict';

// Studio projects on this device (IndexedDB) and as .aepj files. Audio files
// are stored once, under their asset id, and shared by copies of a project.
(function (root) {
  const M = root.StudioModel;
  const Zip = root.StudioZip;
  const NAME = 'audio-editor-studio';
  let opening = null;

  function open() {
    if (!root.indexedDB) return Promise.reject(new Error('This browser does not keep projects here. Save a project file instead.'));
    if (!opening) {
      opening = new Promise((resolve, reject) => {
        const request = root.indexedDB.open(NAME, 1);
        request.onupgradeneeded = () => { request.result.createObjectStore('projects', { keyPath: 'id' }); request.result.createObjectStore('assets', { keyPath: 'id' }); };
        request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); opening = null; }; request.result.onclose = () => { opening = null; }; resolve(request.result); };
        request.onerror = () => { opening = null; reject(new Error('This browser does not keep projects here. Save a project file instead.')); };
      });
    }
    return opening;
  }

  async function run(store, mode, action) {
    const database = await open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(store, mode); const request = action(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request && request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error && transaction.error.name === 'QuotaExceededError' ? new Error('There is not enough space on this device.') : transaction.error || new Error('The project could not be saved.'));
    });
  }

  // Only what is in use is described in the saved project.
  function describe(project) {
    const used = M.usedAssets(project); const data = M.copy(project);
    // Frozen audio nobody uses any more can always be made again.
    data.assets = Object.fromEntries(Object.entries(data.assets).filter(([id, asset]) => used.has(id) || asset.kind !== 'freeze'));
    return data;
  }

  async function saveProject(project) {
    const data = describe(project);
    const record = { id: project.id, name: project.name, savedAt: Date.now(), createdAt: project.createdAt, length: M.projectEnd(project), tracks: project.tracks.length, clips: project.tracks.reduce((total, track) => total + track.clips.length, 0), assets: Object.keys(data.assets), data: JSON.stringify(data) };
    await run('projects', 'readwrite', (store) => store.put(record));
    return record;
  }

  async function loadProject(id) { const record = await run('projects', 'readonly', (store) => store.get(id)); if (!record) throw new Error('This project is no longer on this device.'); return M.normalize(JSON.parse(record.data)); }
  async function listProjects() { const all = await run('projects', 'readonly', (store) => store.getAll()); return all.map(({ data, ...rest }) => rest).sort((a, b) => b.savedAt - a.savedAt); }

  // Bytes, not Blobs: Safari cannot store Blobs in private windows.
  async function saveAsset(id, blob) { const bytes = await blob.arrayBuffer(); await run('assets', 'readwrite', (store) => store.put({ id, name: blob.name || '', type: blob.type, bytes })); }
  async function loadAsset(id) { const record = await run('assets', 'readonly', (store) => store.get(id)); return record ? new File([record.bytes], record.name || id, { type: record.type }) : null; }
  async function savedAssets() { return new Set(await run('assets', 'readonly', (store) => store.getAllKeys())); }

  // Deletes audio that no project uses. `keep` are assets of the open project.
  async function sweep(keep) {
    const used = new Set(keep || []);
    (await listProjects()).forEach((project) => (project.assets || []).forEach((id) => used.add(id)));
    for (const id of await savedAssets()) if (!used.has(id)) await run('assets', 'readwrite', (store) => store.delete(id));
  }
  async function removeProject(id, keep) { await run('projects', 'readwrite', (store) => store.delete(id)); await sweep(keep); }

  const EXTENSIONS = { 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/webm': 'webm' };
  const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', webm: 'audio/webm' };

  // getBlob(id) gives the original file of an asset.
  async function pack(project, getBlob, onProgress) {
    const data = describe(project); const files = []; const ids = Object.keys(data.assets);
    for (let i = 0; i < ids.length; i++) {
      const blob = await getBlob(ids[i]);
      if (!blob) throw new Error(`The audio of ${data.assets[ids[i]].name} is missing, so the project file would be incomplete.`);
      const known = /\.([a-z0-9]{2,4})$/i.exec(blob.name || ''); const extension = EXTENSIONS[blob.type] || (known ? known[1].toLowerCase() : 'bin');
      data.assets[ids[i]].file = `audio/${ids[i]}.${extension}`;
      files.push({ name: data.assets[ids[i]].file, blob });
      if (onProgress) onProgress((i + 1) / ids.length);
    }
    return Zip.create([{ name: 'project.json', blob: new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }) }, ...files], 'application/octet-stream');
  }

  async function unpack(file) {
    const files = await Zip.open(file); const description = files.get('project.json');
    if (!description) throw new Error('This file is not an Audio Editor project.');
    let project;
    try { project = M.normalize(JSON.parse(await description.text())); } catch (error) { throw error instanceof SyntaxError ? new Error('This project file is damaged or incomplete.') : error; }
    const audio = new Map();
    Object.entries(project.assets).forEach(([id, asset]) => { const blob = files.get(asset.file); if (blob) audio.set(id, new File([blob], asset.fileName || asset.name || id, { type: TYPES[String(asset.file).split('.').pop()] || '' })); delete asset.file; });
    return { project, audio };
  }

  // Generated audio is stored as 32-bit float WAV: exact, and any program reads it.
  function floatWav(buffer) {
    const { numberOfChannels: count, length, sampleRate } = buffer; const size = length * count * 4;
    const head = new DataView(new ArrayBuffer(58)); const text = (at, value) => { for (let i = 0; i < value.length; i++) head.setUint8(at + i, value.charCodeAt(i)); };
    text(0, 'RIFF'); head.setUint32(4, 50 + size, true); text(8, 'WAVE'); text(12, 'fmt '); head.setUint32(16, 18, true); head.setUint16(20, 3, true); head.setUint16(22, count, true); head.setUint32(24, sampleRate, true); head.setUint32(28, sampleRate * count * 4, true); head.setUint16(32, count * 4, true); head.setUint16(34, 32, true);
    text(38, 'fact'); head.setUint32(42, 4, true); head.setUint32(46, length, true); text(50, 'data'); head.setUint32(54, size, true);
    const parts = [head.buffer]; const channels = Array.from({ length: count }, (_, index) => buffer.getChannelData(index)); const step = 1 << 18;
    for (let at = 0; at < length; at += step) { const frames = Math.min(step, length - at); const block = new Float32Array(frames * count); channels.forEach((channel, c) => { for (let i = 0; i < frames; i++) block[i * count + c] = channel[at + i]; }); parts.push(new Blob([block])); }
    return new Blob(parts, { type: 'audio/wav' });
  }

  // Asks the browser not to clear this site when space runs low.
  async function protect() { try { return Boolean(root.navigator.storage && root.navigator.storage.persist && (await root.navigator.storage.persisted() || await root.navigator.storage.persist())); } catch (error) { return false; } }

  root.StudioStore = { saveProject, loadProject, listProjects, removeProject, saveAsset, loadAsset, savedAssets, sweep, pack, unpack, floatWav, protect };
})(typeof window !== 'undefined' ? window : globalThis);

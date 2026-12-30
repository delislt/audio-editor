'use strict';

// Keeps the open project in IndexedDB so it survives a crash or a reload.
// There is one project: the original file as it was imported, the settings,
// and the edited audio only when it differs from the original. Edited audio is
// written in small pieces under a new revision, and the project only points to
// it once every piece is stored, so a crash while saving never loses the
// previous version.
(function (root) {
  const NAME = 'audio-editor-project';
  const CHUNK_FRAMES = 1 << 20;
  let opening = null;

  function open() {
    if (!root.indexedDB) return Promise.reject(new Error('IndexedDB is not available.'));
    if (!opening) {
      opening = new Promise((resolve, reject) => {
        const request = root.indexedDB.open(NAME, 1);
        request.onupgradeneeded = () => { ['project', 'files', 'audio'].forEach((store) => request.result.createObjectStore(store)); };
        request.onsuccess = () => {
          request.result.onversionchange = () => { request.result.close(); opening = null; };
          request.result.onclose = () => { opening = null; };
          resolve(request.result);
        };
        request.onerror = () => { opening = null; reject(request.error); };
        request.onblocked = () => { opening = null; reject(new Error('The saved project is open in another tab.')); };
      });
    }
    return opening;
  }

  async function run(store, mode, action) {
    const database = await open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(store, mode);
      const request = action(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request && request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('The project could not be saved.'));
    });
  }

  const pause = () => new Promise((resolve) => root.setTimeout(resolve, 0));
  const range = (revision) => root.IDBKeyRange.bound([revision], [revision, []]);

  // Is there room for `bytes` more? Unknown counts as yes; the write can still fail safely.
  async function hasRoom(bytes) {
    try {
      const { quota, usage } = await root.navigator.storage.estimate();
      return !quota || quota - usage > bytes * 1.2;
    } catch (error) { return true; }
  }

  // Resolves to the audio descriptor, or null when it stopped or did not fit.
  async function saveAudio(data, shouldStop) {
    const channels = data.channels;
    const length = channels[0].length;
    if (!(await hasRoom(length * channels.length * 4))) return null;
    const revision = Date.now();
    try {
      for (let channel = 0; channel < channels.length; channel++) {
        for (let start = 0, index = 0; start < length; start += CHUNK_FRAMES, index++) {
          if (shouldStop && shouldStop()) { await dropAudio(revision); return null; }
          const piece = data.channels[channel].slice(start, start + CHUNK_FRAMES);
          await run('audio', 'readwrite', (store) => store.put(piece, [revision, channel, index]));
          await pause();
        }
      }
    } catch (error) {
      await dropAudio(revision).catch(() => {});
      throw error;
    }
    return { revision, sampleRate: data.sampleRate, length, channels: channels.length };
  }

  function dropAudio(revision) { return run('audio', 'readwrite', (store) => store.delete(range(revision))); }

  async function keepOnlyAudio(revision) {
    const keys = await run('audio', 'readonly', (store) => store.getAllKeys());
    const old = [...new Set(keys.map((key) => key[0]))].filter((value) => value !== revision);
    for (const value of old) await dropAudio(value);
  }

  async function loadAudio(descriptor) {
    const channels = [];
    for (let channel = 0; channel < descriptor.channels; channel++) {
      const output = new Float32Array(descriptor.length);
      for (let start = 0, index = 0; start < descriptor.length; start += CHUNK_FRAMES, index++) {
        const piece = await run('audio', 'readonly', (store) => store.get([descriptor.revision, channel, index]));
        if (!piece) throw new Error('A part of the saved audio is missing.');
        output.set(piece, start);
      }
      channels.push(output);
    }
    return { sampleRate: descriptor.sampleRate, channels };
  }

  // Kept as plain bytes: Safari cannot store File objects in private windows.
  async function saveFile(file) {
    if (!(await hasRoom(file.size))) throw new Error('There is not enough space on this device.');
    const record = { name: file.name, type: file.type, lastModified: file.lastModified, bytes: await file.arrayBuffer() };
    await run('files', 'readwrite', (store) => store.put(record, 'original'));
  }
  async function loadFile() {
    const record = await run('files', 'readonly', (store) => store.get('original'));
    return record ? new File([record.bytes], record.name, { type: record.type, lastModified: record.lastModified }) : null;
  }
  const saveProject = (project) => run('project', 'readwrite', (store) => store.put({ ...project, version: 1, savedAt: Date.now() }, 'current'));
  const loadProject = () => run('project', 'readonly', (store) => store.get('current'));

  async function clear() {
    await run('project', 'readwrite', (store) => store.clear());
    await run('files', 'readwrite', (store) => store.clear());
    await run('audio', 'readwrite', (store) => store.clear());
  }

  // A note that heavy work is running. If it is still there on the next visit,
  // the page died during that work.
  const ACTIVITY = 'audio-editor-activity';
  function mark(what) { try { if (what) localStorage.setItem(ACTIVITY, JSON.stringify({ what, at: Date.now() })); else localStorage.removeItem(ACTIVITY); } catch (error) {} }
  function takeCrash() {
    try {
      const note = JSON.parse(localStorage.getItem(ACTIVITY));
      localStorage.removeItem(ACTIVITY);
      return note && Date.now() - note.at < 24 * 3600 * 1000 ? note.what : '';
    } catch (error) { return ''; }
  }

  root.AudioEditorStore = { saveAudio, loadAudio, keepOnlyAudio, saveFile, loadFile, saveProject, loadProject, clear, mark, takeCrash, CHUNK_FRAMES };
  if (typeof module === 'object' && module.exports) module.exports = root.AudioEditorStore;
})(typeof window !== 'undefined' ? window : globalThis);

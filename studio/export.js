'use strict';

// The export dialog of the studio. What is heard is what is rendered: the same
// graph, off the page's clock. Encoding is shared with the simple editor.
(function (root) {
  const M = root.StudioModel;
  const Ui = root.StudioUi;
  const Zip = root.StudioZip;
  const { render } = root.StudioEngine;
  const { el, select, field, toggle } = Ui;
  const { RATE } = M;
  const KEY = 'audio-editor-studio-export';
  const saved = () => { try { return JSON.parse(root.localStorage.getItem(KEY)) || {}; } catch (error) { return {}; } };

  // The choices that make sense for this project, in order.
  function scopes(app) {
    const { project } = app; const { loop } = project; const audio = project.tracks.filter((track) => track.type !== 'bus' && (track.clips.length || track.frozen));
    const list = [['all', 'Full project']];
    if (app.range) list.push(['range', 'Selected time']);
    if (loop.end > loop.start) list.push(['loop', 'Loop region']);
    const regions = M.regionsOf(project).length; if (regions) list.push(['regions', regions > 1 ? 'Each region as its own file' : 'The region']);
    if (M.trackOf(project, app.selectedTrack) && audio.length > 1) list.push(['track', 'Selected track and its group']);
    if (audio.length > 1) list.push(['tracks', 'Each track as its own file']);
    if (app.selection.size) list.push(['clips', app.selection.size > 1 ? 'Each selected clip as its own file' : 'Selected clip']);
    return list;
  }

  const coverBytes = (url) => { const match = /^data:([^;]+);base64,(.+)$/.exec(url || ''); if (!match) return undefined; const text = root.atob(match[2]); const data = new Uint8Array(text.length); for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i); return { data, mimeType: match[1] }; };

  // `ask` may bring the scope and the name to start with.
  function open(app, ask) {
    if (!app.hasContent) { app.message('Import or record some audio first.', 'info'); return; }
    const old = saved(); const choices = scopes(app); const values = { scope: app.range ? 'range' : 'all', format: 'wav', sampleRate: '48000', bitDepth: '24', bitrate: '320', channels: '2', loudness: '0', shape: 'vertical', master: true, ...old };
    if (!choices.some(([id]) => id === values.scope) || values.scope === 'clips') values.scope = choices[0][0]; if (app.range) values.scope = 'range'; if (ask && ask.scope) values.scope = ask.scope;
    const set = (key) => (value) => { values[key] = value; sync(); };
    const what = select({ label: 'What to export', options: choices, value: values.scope, onChange: set('scope') });
    const format = select({ label: 'Format', options: [['wav', 'WAV: maximum quality'], ['flac', 'FLAC: lossless and smaller'], ['mp3', 'MP3: compatible and small'], ['m4a', 'M4A/AAC: efficient'], ['mp4', 'MP4 video with animated spectrum']], value: values.format, onChange: set('format') });
    const rate = select({ label: 'Sample Rate', options: [['48000', '48 kHz'], ['44100', '44.1 kHz']], value: values.sampleRate, onChange: set('sampleRate') }); const depth = select({ label: 'Bit Depth', options: [['24', '24-bit'], ['16', '16-bit']], value: values.bitDepth, onChange: set('bitDepth') }); const bitrate = select({ label: 'Bitrate', options: ['320', '256', '192', '128'].map((value) => [value, `${value} kbps`]), value: values.bitrate, onChange: set('bitrate') });
    const channels = select({ label: 'Channels', options: [['2', 'Stereo'], ['1', 'Mono']], value: values.channels, onChange: set('channels') }); const loudness = select({ label: 'Loudness', options: [['0', 'Keep as is'], ['-14', '-14 LUFS (Spotify, YouTube)'], ['-16', '-16 LUFS (Apple Music, podcasts)'], ['-9', '-9 LUFS (club, loud)']], value: values.loudness, onChange: set('loudness') }); const shape = select({ label: 'Shape', options: [['vertical', 'Vertical 9:16'], ['square', 'Square 1:1'], ['landscape', 'Landscape 16:9']], value: values.shape, onChange: set('shape') });
    const master = toggle('Include the master effects and limiter', (value) => { values.master = value; }, values.master); const name = field({ label: 'Filename', value: app.host.core.sanitizeBaseName((ask && ask.name) || app.project.metadata.title || app.project.name), maxlength: 120, onCommit: (value) => { name.set(value); } });
    const place = app.host.hasDrive ? select({ label: 'Save to', options: [['device', 'This device'], ['drive', 'Google Drive']], value: 'device', onChange: (value) => { values.place = value; } }) : null; values.place = 'device';
    const note = el('p.st-hint');
    const sync = () => {
      const video = values.format === 'mp4'; const regions = values.scope === 'regions' ? M.regionsOf(app.project).length : 0; const many = values.scope === 'tracks' || (values.scope === 'clips' && app.selection.size > 1);
      depth.hidden = values.format !== 'wav'; bitrate.hidden = !['mp3', 'm4a'].includes(values.format); shape.hidden = !video; rate.hidden = channels.hidden = video; loudness.hidden = many; master.hidden = values.scope === 'clips';
      note.textContent = many ? 'You get one ZIP file. All files start at the same moment, so they line up in any program.' : values.scope === 'clips' ? 'The clip with its own fades and effects, without the track and the master.' : 'What you hear is what you get, with the echoes and reverbs after the last clip.';
      if (regions) note.textContent = regions > 1 ? 'You get one ZIP file with a numbered file for each region. The name of the region is also the title of its file.' : 'The name of the region is also the title of the file.';
      if (values.scope === 'clips') note.textContent = 'Clips keep their own fades and effects, without the track and the master.';
    };
    sync();
    Ui.dialog({ title: 'Export', wide: true, body: el('div.st-export-form', {}, what, format, rate, depth, bitrate, channels, loudness, shape, place, name, master, note), actions: [['', 'Cancel'], ['go', 'Export', true]] }).then((answer) => {
      if (answer !== 'go') return; try { root.localStorage.setItem(KEY, JSON.stringify({ ...values, scope: undefined, place: undefined })); } catch (error) {}
      run(app, { ...values, name: name.input.value.trim() || app.project.name }).catch((error) => { if (error.cancelled) app.message('Export cancelled.', 'info', 2500); else app.fail(error, 'Export failed.'); });
    });
  }

  // Frees nothing by itself, so it only warns: rendering needs two copies.
  async function fits(app, frames) { const bytes = frames * 8 * 2; if ((bytes + app.bank.memory().audio) < root.AudioEditorDevice.budgets.audioWarning * 1.3) return true; return app.host.confirm({ title: 'This export needs a lot of memory', text: `Rendering needs about ${Math.round(bytes / 1e6)} MB for a moment. Your project is saved first, but the page may close on this device.`, confirm: 'Export anyway' }); }

  async function run(app, values) {
    const project = M.copy(app.project); const end = M.projectEnd(project) || Math.max(0, ...project.tracks.filter((track) => track.frozen).map((track) => project.assets[track.frozen.assetId].frames)); const video = values.format === 'mp4'; const sampleRate = video ? 48000 : Number(values.sampleRate); const span = values.scope === 'range' ? app.range : values.scope === 'loop' ? { from: project.loop.start, to: project.loop.end } : { from: 0, to: end };
    const regions = values.scope === 'regions' ? M.regionsOf(project) : [];
    if (!(await fits(app, regions.length ? Math.max(...regions.map((region) => region.end - region.t)) : span.to - span.from)) || !(await app.host.readyFor(values.place))) return; if (app.dirty) await app.saveNow();
    const settings = { format: values.format, sampleRate, channels: video ? 2 : Number(values.channels), bitDepth: Number(values.bitDepth), bitrate: Number(values.bitrate), loudness: Number(values.loudness) }; const { cover, ...tags } = project.metadata; const metadata = app.host.core.normalizeMetadata({ ...tags, cover: coverBytes(cover) }); const { core, exporter } = app.host; const parts = [];
    const audio = project.tracks.filter((track) => track.type !== 'bus' && (track.clips.length || track.frozen));
    if (values.scope === 'tracks') audio.forEach((track, index) => parts.push({ name: `${String(index + 1).padStart(2, '0')} ${track.name}`, options: { only: new Set([track.id]), master: values.master ? undefined : false, from: 0, to: end }, project: soloed(project, track.id) }));
    else if (regions.length) regions.forEach((region, index) => parts.push({ name: regions.length > 1 ? `${String(index + 1).padStart(2, '0')} ${region.name}` : region.name, options: { from: region.t, to: region.end, tail: false, master: values.master ? undefined : false }, project, metadata: { ...metadata, title: region.name, ...(regions.length > 1 ? { trackNumber: index + 1 } : {}) } }));
    else if (values.scope === 'clips') [...app.selection].map((id) => M.find(project, id)).filter(Boolean).sort((a, b) => a.clip.start - b.clip.start).forEach(({ track, clip }, index, all) => { const own = M.copy(project); const strip = M.trackOf(own, track.id); Object.assign(strip, { fx: [], automation: {}, gain: 0, frozen: null }); M.find(own, clip.id).clip.muted = false; parts.push({ name: all.length > 1 ? `${String(index + 1).padStart(2, '0')} ${clip.name}` : clip.name, options: { only: new Set([track.id]), clips: new Set([clip.id]), master: false, preFader: true, from: clip.start, to: M.clipEnd(clip) }, project: own }); });
    else { const group = values.scope === 'track' ? M.groupOf(project, M.trackOf(project, app.selectedTrack)).map((track) => track.id) : null; if (group) project.tracks.forEach((track) => { if (track.type !== 'bus') track.solo = group.includes(track.id); }); parts.push({ name: values.name, options: { from: span.from, to: span.to, tail: values.scope !== 'range' && values.scope !== 'loop', master: values.master ? undefined : false }, project }); }
    // Resolves to false when it went to the device because Drive failed.
    const hand = async (blob, name) => { if (values.place !== 'drive') { app.host.download(blob, name); return true; } return (await app.task('Sending to Google Drive', (report, signal) => app.host.deliver(blob, name, 'drive', { signal, onProgress: report }))) === 'drive'; };
    const files = await app.task('Exporting', async (report, signal) => {
      const made = [];
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]; const progress = (share, text) => report((i + share) / parts.length, text);
        const rendered = await render(part.project, { assets: app.bank, signal, sampleRate, onProgress: (share) => progress(share * 0.55, 'Rendering the mix...'), ...part.options });
        const own = part.metadata || metadata; const options = { rendered, settings, metadata: own, signal, onProgress: (share, text) => progress(Math.max(0.55, share), text) };
        if (video) { const result = await exporter.exportVideo({ ...options, captions: values.captions, shape: values.shape, title: own.title || app.project.name, subtitle: metadata.artist || `${Math.round(project.bpm)} BPM`, colors: app.host.colors() }); made.push({ name: `${core.sanitizeBaseName(part.name)}.mp4`, blob: result.blob, peak: 0 }); } else { const result = await exporter.exportAudio({ ...options, settings: parts.length > 1 && !regions.length ? { ...settings, loudness: 0 } : settings }); made.push({ name: core.buildExportFilename(part.name, result.extension), blob: result.blob, peak: result.peak, loudness: result.loudness }); }
      }
      return made;
    });
    if (files.length > 1) { const names = new Set(); files.forEach((file) => { let { name } = file; let n = 2; while (names.has(name.toLowerCase())) name = file.name.replace(/(\.[^.]+)$/, ` ${n++}$1`); names.add(name.toLowerCase()); file.name = name; }); const blob = await app.task('Making the ZIP file', () => Zip.create(files)); if (await hand(blob, `${core.sanitizeBaseName(values.name)}.zip`)) { if (files.some((file) => file.peak >= 0.9999 && !file.loudness)) app.message(`${files.length} files exported, but some clip. Lower the master or turn on its limiter, then export again.`, 'error', 0); else app.message(`${files.length} files exported.`, 'success', 5000); } return; }
    const [file] = files; if (!(await hand(file.blob, file.name))) return; const clipped = file.peak >= 0.9999 && !file.loudness;
    if (clipped && values.format !== 'mp4') app.message(`${file.name} was exported, but it clips. Lower the master or turn on its limiter, then export again.`, 'error', 0, { label: 'Turn on the limiter', run: () => app.edit('Master limiter', (own) => { own.master.limiter.enabled = true; }) }); else app.message(values.place === 'drive' ? `${file.name} is in your Google Drive.` : `${file.name} exported.`, 'success', 5000);
  }

  // One track with everything it passes through; the others are silent.
  function soloed(project, id) { const own = M.copy(project); own.tracks.forEach((track) => { if (track.type !== 'bus') { track.solo = false; track.mute = track.id !== id; } else track.solo = false; }); return own; }

  root.StudioExport = { open, run, scopes };
})(window);

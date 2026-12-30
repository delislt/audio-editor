'use strict';

// The sound of a video file, taken out on this device with Mediabunny. The
// compressed audio is copied as it is into an audio file of its own, so nothing
// is encoded again and nothing is lost; only a codec this browser cannot open
// that way is decoded, to an uncompressed WAV. The picture is never read.
// Loaded by AudioEditorLoader.needVideo() the first time a video is imported.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorMedia = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  const cancelled = () => Object.assign(new Error('Cancelled.'), { cancelled: true });
  const NAMES = { aac: 'AAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', flac: 'FLAC', ac3: 'Dolby Digital (AC-3)', eac3: 'Dolby Digital Plus (E-AC-3)' };
  const codecName = (codec) => NAMES[codec] || (/^pcm|law$/.test(codec || '') ? 'PCM' : 'unknown');

  // The audio file each codec fits in without being encoded again.
  function target(media, codec) {
    if (codec === 'aac') return { format: new media.Mp4OutputFormat({ fastStart: false }), extension: 'm4a', type: 'audio/mp4', options: {} };
    if (codec === 'mp3') return { format: new media.Mp3OutputFormat(), extension: 'mp3', type: 'audio/mpeg', options: {} };
    if (codec === 'opus' || codec === 'vorbis') return { format: new media.OggOutputFormat(), extension: 'ogg', type: 'audio/ogg', options: {} };
    if (codec === 'flac') return { format: new media.FlacOutputFormat(), extension: 'flac', type: 'audio/flac', options: {} };
    // WAV wants the bytes in the other order than some cameras write them.
    if (/^pcm/.test(codec)) return { format: new media.WavOutputFormat(), extension: 'wav', type: 'audio/wav', options: /be$/.test(codec) ? { codec: codec.replace(/be$/, '') } : {} };
    return null;
  }
  const decoded = (media) => ({ format: new media.WavOutputFormat(), extension: 'wav', type: 'audio/wav', options: { codec: 'pcm-f32', forceTranscode: true } });

  // AAC starts with a few milliseconds that only prepare the decoder. The video
  // says how many to skip; this says the same in the new file, with an edit
  // list, so the sound does not start late. Works on files with `moov` last.
  function skipStart(bytes, seconds) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const find = (from, to, name) => { for (let at = from; at + 8 <= to;) { const size = view.getUint32(at); if (size < 8) return null; if (String.fromCharCode(...bytes.subarray(at + 4, at + 8)) === name) return { at, size, end: at + size }; at += size; } return null; };
    const inside = (box, name) => box && find(box.at + 8, box.end, name);
    const moov = find(0, bytes.length, 'moov'); const trak = inside(moov, 'trak'); const mdhd = inside(inside(trak, 'mdia'), 'mdhd'); const mvhd = inside(moov, 'mvhd'); const tkhd = inside(trak, 'tkhd');
    if (!mdhd || !mvhd || !tkhd || inside(trak, 'edts') || moov.end !== bytes.length) return bytes;
    const time = (box) => { const long = view.getUint8(box.at + 8) === 1; const at = box.at + (long ? 28 : 20); return { scale: view.getUint32(at), length: long ? view.getUint32(at + 4) * 2 ** 32 + view.getUint32(at + 8) : view.getUint32(at + 4) }; };
    const track = time(mdhd); const movie = time(mvhd); const skip = Math.round(seconds * track.scale); if (skip <= 0 || skip >= track.length) return bytes;
    const box = new DataView(new ArrayBuffer(36)); const name = (at, text) => { for (let i = 0; i < 4; i++) box.setUint8(at + i, text.charCodeAt(i)); };
    box.setUint32(0, 36); name(4, 'edts'); box.setUint32(8, 28); name(12, 'elst'); box.setUint32(20, 1);
    box.setUint32(24, Math.round((track.length - skip) / track.scale * movie.scale)); box.setInt32(28, skip); box.setUint32(32, 0x00010000);
    const out = new Uint8Array(bytes.length + 36); out.set(bytes.subarray(0, tkhd.end)); out.set(new Uint8Array(box.buffer), tkhd.end); out.set(bytes.subarray(tkhd.end), tkhd.end + 36);
    const sizes = new DataView(out.buffer); sizes.setUint32(moov.at, moov.size + 36); sizes.setUint32(trak.at, trak.size + 36);
    return out;
  }

  async function convert(media, input, track, to, { signal, onProgress, start, seconds } = {}) {
    const output = new media.Output({ format: to.format, target: new media.BufferTarget() });
    const conversion = await media.Conversion.init({ input, output, video: { discard: true }, audio: (item) => (item.id === track.id ? to.options : { discard: true }), showWarnings: false, trim: { start, ...(seconds ? { end: start + seconds } : {}) } });
    if (!conversion.isValid) throw new Error('unfit');
    if (onProgress) conversion.onProgress = onProgress;
    const stop = () => { conversion.cancel().catch(() => {}); };
    if (signal) { if (signal.aborted) throw cancelled(); signal.addEventListener('abort', stop, { once: true }); }
    try { await conversion.execute(); } catch (error) { if (signal && signal.aborted) throw cancelled(); throw error; } finally { if (signal) signal.removeEventListener('abort', stop); }
    if (signal && signal.aborted) throw cancelled();
    const made = new Uint8Array(output.target.buffer);
    return new Blob([to.extension === 'm4a' && start < 0 ? skipStart(made, -start) : made], { type: to.type });
  }

  async function describe(track, index) {
    return { id: track.id, index: index + 1, name: await track.getName() || '', language: await track.getLanguageCode() || '', codec: codecName(await track.getCodec()), channels: await track.getNumberOfChannels().catch(() => 0) };
  }

  // choose(list) picks among several tracks and resolves to an id, or null.
  // canOpen(blob) says if this browser opens a short piece of that kind.
  async function extract(file, { media, choose, canOpen, signal, onProgress } = {}) {
    const library = media || root.Mediabunny;
    const input = new library.Input({ formats: library.ALL_FORMATS, source: new library.BlobSource(file) });
    try {
      let tracks;
      try { tracks = await input.getAudioTracks(); } catch (error) { throw new Error(`${file.name} could not be read. Use an MP4, MOV, MKV or WebM video. If it already is one, the file may be damaged.`); }
      if (signal && signal.aborted) throw cancelled();
      if (!tracks.length) throw new Error(`${file.name} has no sound to import.`);
      let track = tracks[0];
      if (tracks.length > 1 && choose) {
        const id = await choose(await Promise.all(tracks.map(describe)));
        if (id === null || id === undefined) throw cancelled();
        track = tracks.find((item) => item.id === id) || track;
      }
      const codec = await track.getCodec();
      const start = await track.getFirstTimestamp();
      const copy = target(library, codec);
      const named = (blob, extension) => new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'video'}.${extension}`, { type: blob.type, lastModified: file.lastModified });
      if (copy) {
        let fits = true;
        // Half a second first, to know before copying hours of audio.
        if (canOpen) { try { fits = await canOpen(await convert(library, input, track, target(library, codec), { start, seconds: 0.5, signal }), copy.extension); } catch (error) { if (error.cancelled) throw error; fits = false; } }
        if (fits) {
          try { return named(await convert(library, input, track, copy, { start, signal, onProgress }), copy.extension); } catch (error) { if (error.cancelled || !(await track.canDecode())) throw error.cancelled ? error : new Error(`The sound of ${file.name} could not be read. The file may be damaged.`); }
        }
      }
      if (!codec || !(await track.canDecode())) throw new Error(`The sound of this video is in ${codecName(codec)}, a format this browser cannot open.`);
      const to = decoded(library);
      return named(await convert(library, input, track, to, { start: Math.max(0, start), signal, onProgress }), to.extension);
    } finally { try { input.dispose(); } catch (error) {} }
  }

  // ---------------- Choosing a track ----------------
  function languageName(code) { if (!code || code === 'und') return ''; try { const name = new Intl.DisplayNames([root.document.documentElement.lang || 'en'], { type: 'language' }).of(code); return name === code ? '' : name.charAt(0).toUpperCase() + name.slice(1); } catch (error) { return ''; } }
  function chooseTrack(tracks) {
    const { document } = root;
    const t = (text) => (root.AudioEditorI18n ? root.AudioEditorI18n.t(text) : text);
    const dialog = document.createElement('dialog'); dialog.className = 'app-dialog track-dialog'; dialog.setAttribute('aria-labelledby', 'trackDialogTitle');
    const form = document.createElement('form'); form.method = 'dialog';
    const title = document.createElement('h2'); title.id = 'trackDialogTitle'; title.textContent = 'Which audio track?';
    const text = document.createElement('p'); text.textContent = `This video has ${tracks.length} audio tracks. Import one at a time.`;
    const list = document.createElement('div'); list.className = 'welcome-options track-options';
    tracks.forEach((track, i) => {
      const label = document.createElement('label'); const input = document.createElement('input'); input.type = 'radio'; input.name = 'audioTrack'; input.value = String(track.id); input.checked = !i;
      const box = document.createElement('span'); box.translate = false; const strong = document.createElement('strong'); const language = languageName(track.language);
      strong.textContent = [`${track.index}.`, track.name || language || t('No name')].join(' ');
      const small = document.createElement('small'); small.textContent = [track.name && language, track.codec, track.channels === 1 ? t('Mono') : track.channels === 2 ? t('Stereo') : track.channels ? `${track.channels} ${t('channels')}` : ''].filter(Boolean).join(', ');
      box.append(strong, small); label.append(input, box); list.append(label);
    });
    const foot = document.createElement('div'); foot.className = 'dialog-actions';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'dialog-secondary'; cancel.textContent = 'Cancel'; cancel.addEventListener('click', () => dialog.close(''));
    const go = document.createElement('button'); go.className = 'dialog-primary'; go.value = 'ok'; go.textContent = 'Import this track';
    foot.append(cancel, go); form.append(title, text, list, foot); dialog.append(form); document.body.append(dialog); dialog.showModal();
    return new Promise((resolve) => dialog.addEventListener('close', () => { const picked = form.querySelector('input:checked'); dialog.remove(); resolve(dialog.returnValue === 'ok' && picked ? Number(picked.value) : null); }, { once: true }));
  }

  return { extract, chooseTrack, codecName, skipStart };
});

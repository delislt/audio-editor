(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AudioEditorExport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  function requireBrowserDependency(name, value) {
    if (!value) throw new Error(`${name} did not load. Reload the page and try again.`);
    return value;
  }

  function clamp(value, min, max) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : min;
  }

  function report(onProgress, value, message) {
    if (typeof onProgress === 'function') onProgress(clamp(value, 0, 1), message);
  }

  function effectTailSeconds(state) {
    const reverbTail = clamp(state.reverb, 0, 100) > 0 ? 2.05 : 0;
    const echoTail = clamp(state.echo, 0, 100) > 0 ? 1.8 : 0;
    const pitchTail = Math.abs(
      clamp(state.pitch == null ? 0 : state.pitch, -12, 12)
      + clamp(state.fineTune == null ? 0 : state.fineTune, -100, 100) / 100,
    ) > 0.0001 ? 0.12 : 0;
    return Math.max(reverbTail, echoTail, pitchTail);
  }

  // The same render without the browser's own renderer, for browsers that add
  // noise to what they render (see clean-render.js).
  async function renderClean(buffer, state, plan, onProgress, signal) {
    const engineApi = root.AudioEditorEngine;
    const { channels, sampleRate, duration, lead, playbackRate, cleanLimiter } = plan;
    const context = new root.AudioEditorCleanRender.Context(channels, Math.round(duration * sampleRate), sampleRate);
    if (cleanLimiter) await context.addModules([engineApi.LIMITER_MODULE_URL]);
    const graph = engineApi.createPlainEffectGraph(context, state, { cleanLimiter });
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = playbackRate;
    source.connect(graph.input);
    graph.output.connect(context.destination);
    source.start(lead);
    const stop = () => context.stop();
    if (signal) signal.addEventListener('abort', stop);
    const timer = root.setInterval(() => report(onProgress, 0.03 + 0.5 * Math.min(1, context.currentTime / duration), 'Rendering effects...'), 300);
    try {
      return await context.startRendering();
    } catch (error) {
      throw signal && signal.aborted ? cancelledError() : error;
    } finally {
      root.clearInterval(timer);
      if (signal) signal.removeEventListener('abort', stop);
    }
  }

  async function renderProcessedAudio(buffer, effectState, exportSettings, onProgress, signal) {
    const Tone = requireBrowserDependency('Tone.js', root.Tone);
    const engineApi = requireBrowserDependency('The audio engine', root.AudioEditorEngine);
    if (!buffer || !buffer.numberOfChannels || !buffer.length) throw new Error('There is no audio to export.');
    const state = effectState || {};
    const playbackRate = engineApi.playbackRateForState(state, 'modified');
    const channels = Number(exportSettings.channels) === 1 ? 1 : 2;
    const sampleRate = Number(exportSettings.sampleRate) === 48000 ? 48000 : 44100;
    // Compressors need a moment of silence to settle, and answer a few
    // milliseconds late. Both are cut from the start of the result.
    const lead = 0.3;
    const duration = lead + Math.max(0.02, buffer.duration / playbackRate + effectTailSeconds(state)) + 0.02;
    report(onProgress, 0.03, 'Rendering effects...');
    if (root.AudioEditorCleanRender && await root.AudioEditorCleanRender.needed()) {
      const cleanLimiter = Boolean(exportSettings.cleanLimiter);
      const clean = await renderClean(buffer, state, { channels, sampleRate, duration, lead, playbackRate, cleanLimiter }, onProgress, signal);
      report(onProgress, 0.55, 'Encoding file...');
      return audioFrom(clean, Math.round((lead + engineApi.graphLatency(state, cleanLimiter)) * sampleRate), Math.round((duration - lead - 0.02) * sampleRate));
    }
    const context = new Tone.OfflineContext(channels, duration, sampleRate);
    const live = Tone.getContext();
    Tone.setContext(context);
    let graph;
    let source;
    let skip = lead;
    try {
      const cleanLimiter = exportSettings.cleanLimiter ? await engineApi.loadLimiterModule(Tone.getContext()) : false;
      graph = engineApi.createToneEffectGraph(state, { toDestination: true, cleanLimiter, lean: true });
      skip += engineApi.graphLatency(state, cleanLimiter);
      source = new Tone.Player(buffer);
      source.playbackRate = playbackRate;
      source.connect(graph.input);
      source.start(lead, 0);
      if (typeof context.workletsAreReady === 'function') await context.workletsAreReady();
    } finally {
      Tone.setContext(live);
    }
    const raw = context.rawContext;
    const timer = root.setInterval(() => {
      const done = Number(raw.currentTime) / duration;
      if (done > 0) report(onProgress, 0.03 + 0.5 * Math.min(1, done), 'Rendering effects...');
    }, 300);
    let rendered;
    let abort;
    try {
      // A render cannot be stopped. Cancelling takes the effects away, so what
      // is left is silence that finishes almost at once, without waiting for it.
      const cancelled = new Promise((resolve, reject) => { abort = () => reject(cancelledError()); if (signal) signal.addEventListener('abort', abort); });
      rendered = await Promise.race([raw.startRendering(), cancelled]);
    } finally {
      root.clearInterval(timer);
      if (signal) signal.removeEventListener('abort', abort);
      // Free the whole graph now, not when the garbage collector gets to it.
      try { source.dispose(); } catch (error) {}
      engineApi.disposeToneGraph(graph);
    }
    report(onProgress, 0.55, 'Encoding file...');
    if (!rendered || !rendered.length) throw new Error('The rendered audio is empty.');
    return audioFrom(rendered, Math.round(skip * sampleRate), Math.round((duration - lead - 0.02) * sampleRate));
  }

  // Part of an AudioBuffer that reads like one, without copying it.
  function audioFrom(buffer, start, length) {
    return {
      length, sampleRate: buffer.sampleRate, numberOfChannels: buffer.numberOfChannels, duration: length / buffer.sampleRate,
      getChannelData: (channel) => buffer.getChannelData(channel).subarray(start, start + length),
    };
  }

  function writeAscii(view, offset, text) {
    for (let index = 0; index < text.length; index++) view.setUint8(offset + index, text.charCodeAt(index));
  }

  function metadataCore(metadata) {
    const core = root.AudioEditorCore;
    return core && metadata && core.hasMetadata(metadata) ? core : null;
  }

  // Encoders take the audio in blocks, so a long song never needs a second
  // full-size copy just to be written out.
  function createWavStream(options) {
    const { channels, sampleRate, frames, metadata } = options;
    const bits = Number(options.bitDepth) === 24 ? 24 : 16;
    const bytesPerSample = bits / 8;
    const dataBytes = frames * channels * bytesPerSample;
    const padding = dataBytes % 2;
    const core = metadataCore(metadata);
    const chunks = core ? core.wavMetadataChunks(metadata) : [];
    const extraBytes = chunks.reduce((total, chunk) => total + chunk.length, 0);
    const header = new ArrayBuffer(44);
    const view = new DataView(header);
    writeAscii(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataBytes + padding + extraBytes, true);
    writeAscii(view, 8, 'WAVE');
    writeAscii(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * channels * bytesPerSample, true);
    view.setUint16(32, channels * bytesPerSample, true);
    view.setUint16(34, bits, true);
    writeAscii(view, 36, 'data');
    view.setUint32(40, dataBytes, true);
    const parts = [header];
    return {
      push(blocks) {
        const length = blocks[0].length;
        const output = new ArrayBuffer(length * channels * bytesPerSample);
        const target = new DataView(output);
        let offset = 0;
        for (let frame = 0; frame < length; frame++) {
          for (let channel = 0; channel < channels; channel++) {
            const sample = clamp(blocks[channel][frame], -1, 1);
            if (bits === 16) {
              target.setInt16(offset, sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff), true);
              offset += 2;
            } else {
              let integer = sample < 0 ? Math.round(sample * 0x800000) : Math.round(sample * 0x7fffff);
              if (integer < 0) integer += 0x1000000;
              target.setUint8(offset, integer & 0xff);
              target.setUint8(offset + 1, (integer >> 8) & 0xff);
              target.setUint8(offset + 2, (integer >> 16) & 0xff);
              offset += 3;
            }
          }
        }
        parts.push(output);
      },
      finish() {
        if (padding) parts.push(new Uint8Array(1));
        return new Blob(parts.concat(chunks), { type: 'audio/wav' });
      },
    };
  }

  const MP3_BLOCK = 1152;
  function createMp3Stream(options) {
    const lamejs = requireBrowserDependency('The MP3 encoder', root.lamejs);
    const channels = Math.min(2, options.channels);
    const encoder = new lamejs.Mp3Encoder(channels, options.sampleRate, clamp(options.bitrate, 128, 320));
    const encoded = [];
    const tagCore = metadataCore(options.metadata);
    if (tagCore) encoded.push(tagCore.buildId3v2Tag(options.metadata));
    const convert = (source, start, end) => {
      const target = new Int16Array(end - start);
      for (let index = start; index < end; index++) {
        const sample = clamp(source[index], -1, 1);
        target[index - start] = sample < 0 ? sample * 32768 : sample * 32767;
      }
      return target;
    };
    return {
      // Every block but the last must be a multiple of 1152 frames.
      push(blocks) {
        const length = blocks[0].length;
        for (let start = 0; start < length; start += MP3_BLOCK) {
          const end = Math.min(length, start + MP3_BLOCK);
          const left = convert(blocks[0], start, end);
          const bytes = channels === 2 ? encoder.encodeBuffer(left, convert(blocks[1], start, end)) : encoder.encodeBuffer(left);
          if (bytes.length) encoded.push(new Uint8Array(bytes));
        }
      },
      finish() {
        const finalBytes = encoder.flush();
        if (finalBytes.length) encoded.push(new Uint8Array(finalBytes));
        return new Blob(encoded, { type: 'audio/mpeg' });
      },
    };
  }

  function createStream(options) { return options.format === 'mp3' ? createMp3Stream(options) : createWavStream(options); }

  const STREAM_FRAMES = MP3_BLOCK * 256;
  function eachBlock(audioBuffer, visit) {
    const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, index) => audioBuffer.getChannelData(index));
    for (let start = 0; start < audioBuffer.length; start += STREAM_FRAMES) visit(channels.map((channel) => channel.subarray(start, start + STREAM_FRAMES)), start);
  }

  function encodeWav(audioBuffer, bitDepth, metadata) {
    const stream = createWavStream({ channels: audioBuffer.numberOfChannels, sampleRate: audioBuffer.sampleRate, frames: audioBuffer.length, bitDepth, metadata });
    eachBlock(audioBuffer, (blocks) => stream.push(blocks));
    return stream.finish();
  }

  function encodeMp3(audioBuffer, bitrate, onProgress, metadata) {
    const stream = createMp3Stream({ channels: audioBuffer.numberOfChannels, sampleRate: audioBuffer.sampleRate, bitrate, metadata });
    eachBlock(audioBuffer, (blocks, start) => {
      stream.push(blocks);
      report(onProgress, 0.58 + 0.39 * start / audioBuffer.length, 'Encoding MP3...');
    });
    return stream.finish();
  }

  // ------------------------------------------------------------------
  // Background encoding: WAV, MP3 and loudness run in encode-worker.js, so
  // the page keeps responding. Without workers it falls back to the page.
  // ------------------------------------------------------------------

  const SCRIPT_URL = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
  const WORKER_URL = SCRIPT_URL ? new URL('encode-worker.js?v=20261231-24', SCRIPT_URL).href : '';

  function cancelledError() { return Object.assign(new Error('Export cancelled.'), { cancelled: true }); }

  function throwIfCancelled(signal) { if (signal && signal.aborted) throw cancelledError(); }

  async function encodeInWorker(audioBuffer, options, onProgress, signal) {
    const worker = new root.Worker(WORKER_URL);
    const channels = audioBuffer.numberOfChannels;
    const frames = audioBuffer.length;
    let abort;
    try {
      return await new Promise((resolve, reject) => {
        let next = 0;
        abort = () => reject(cancelledError());
        if (signal) signal.addEventListener('abort', abort);
        const send = () => {
          if (next >= frames) return worker.postMessage({ type: 'end' });
          // One block at a time: the next one is only copied when the worker is ready.
          const blocks = Array.from({ length: channels }, (_, index) => audioBuffer.getChannelData(index).slice(next, next + STREAM_FRAMES));
          next += STREAM_FRAMES;
          return worker.postMessage({ type: 'block', blocks }, blocks.map((block) => block.buffer));
        };
        worker.onmessage = ({ data }) => {
          if (data.type === 'ready') { send(); if (!options.loudness) report(onProgress, 0.58 + 0.39 * Math.min(1, next / frames), options.label); }
          else if (data.type === 'progress') report(onProgress, data.value, data.message);
          else if (data.type === 'done') resolve(data);
          else if (data.type === 'error') reject(new Error(data.message));
        };
        worker.onerror = () => reject(Object.assign(new Error('The encoder worker did not start.'), { workerFailed: next === 0 }));
        worker.postMessage({ type: 'start', options: { ...options, channels, frames, sampleRate: audioBuffer.sampleRate, lameUrl: loaderUrl('lame') } });
      });
    } finally {
      if (signal && abort) signal.removeEventListener('abort', abort);
      worker.terminate();
    }
  }

  function loaderUrl(name) { return root.AudioEditorLoader ? root.AudioEditorLoader.urls(name)[0] : ''; }
  function loadLibrary(name) { return root.AudioEditorLoader ? root.AudioEditorLoader.need(name) : Promise.resolve(); }
  function canUseWorker() { return Boolean(WORKER_URL && typeof root.Worker === 'function'); }

  async function ensureMediabunnyEncoder(format, encoding) {
    await loadLibrary('mediabunny');
    // Safari has a fast AAC encoder of its own; the bundled one crawls there.
    if (format !== 'flac' && encoding && /^Apple/.test((root.navigator && root.navigator.vendor) || '') && root.Mediabunny
      && await root.Mediabunny.canEncodeAudio('aac', encoding).catch(() => false)) return root.Mediabunny;
    await loadLibrary(format === 'flac' ? 'flacEncoder' : 'aacEncoder');
    const media = requireBrowserDependency('The lossless/AAC export library', root.Mediabunny);
    if (format === 'flac') {
      const extension = requireBrowserDependency('The FLAC encoder', root.MediabunnyFlacEncoder);
      extension.registerFlacEncoder();
    } else {
      const extension = requireBrowserDependency('The AAC encoder', root.MediabunnyAacEncoder);
      extension.registerAacEncoder();
    }
    return media;
  }

  // Feeds the encoder ten seconds at a time and lets the page breathe between.
  async function addInBlocks(source, audioBuffer, signal, onDone) {
    const size = Math.round(audioBuffer.sampleRate * 10);
    for (let start = 0; start < audioBuffer.length; start += size) {
      throwIfCancelled(signal);
      const length = Math.min(size, audioBuffer.length - start);
      const block = new root.AudioBuffer({ length, numberOfChannels: audioBuffer.numberOfChannels, sampleRate: audioBuffer.sampleRate });
      for (let channel = 0; channel < audioBuffer.numberOfChannels; channel++) block.copyToChannel(audioBuffer.getChannelData(channel).subarray(start, start + length), channel);
      await source.add(block);
      onDone((start + length) / audioBuffer.length);
      await new Promise((resolve) => root.setTimeout(resolve, 0));
    }
  }

  async function encodeMediabunny(audioBuffer, format, bitrate, onProgress, metadata, signal) {
    const media = await ensureMediabunnyEncoder(format, { numberOfChannels: audioBuffer.numberOfChannels, sampleRate: audioBuffer.sampleRate, bitrate: clamp(bitrate, 128, 320) * 1000 });
    const target = new media.BufferTarget();
    const outputFormat = format === 'flac'
      ? new media.FlacOutputFormat()
      : new media.Mp4OutputFormat({ fastStart: 'in-memory' });
    const output = new media.Output({ format: outputFormat, target });
    const encoding = { codec: format === 'flac' ? 'flac' : 'aac' };
    if (format !== 'flac') encoding.bitrate = clamp(bitrate, 128, 320) * 1000;
    const source = new media.AudioBufferSource(encoding);
    output.addAudioTrack(source);
    const tagCore = metadataCore(metadata);
    if (tagCore) output.setMetadataTags(tagCore.toMediabunnyTags(metadata));
    try {
      await output.start();
      const label = format === 'flac' ? 'Encoding FLAC...' : 'Encoding M4A/AAC...';
      report(onProgress, 0.64, label);
      await addInBlocks(source, audioBuffer, signal, (done) => report(onProgress, 0.64 + 0.3 * done, label));
      report(onProgress, 0.94, 'Finalizing file...');
      await output.finalize();
    } catch (error) {
      try { await output.cancel(); } catch (cancelError) {}
      throw error;
    }
    if (!target.buffer) throw new Error('The encoder did not produce a file.');
    const mime = format === 'flac' ? 'audio/flac' : 'audio/mp4';
    return new Blob([target.buffer], { type: mime });
  }

  function extensionFor(format) {
    return format === 'm4a' ? 'm4a' : format;
  }

  function mimeFor(format) {
    return ({ wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac', m4a: 'audio/mp4' })[format] || 'application/octet-stream';
  }

  function audioBufferFromData(data) {
    const AudioBufferClass = root.AudioBuffer;
    const output = new AudioBufferClass({ length: data.channels[0].length, numberOfChannels: data.channels.length, sampleRate: data.sampleRate });
    data.channels.forEach((channel, index) => output.copyToChannel(channel, index));
    return output;
  }

  // Optional loudness normalisation (BS.1770 integrated loudness) followed by a
  // lookahead limiter at -1 dBFS, so the louder targets never clip.
  function audioFromWorker(result) { return audioBufferFromData({ sampleRate: result.sampleRate, channels: result.channels }); }

  function applyLoudnessTarget(rendered, target, onProgress) {
    const lufs = Number(target);
    if (![-9, -14, -16].includes(lufs)) return { buffer: rendered, info: null };
    const core = requireBrowserDependency('The editor core', root.AudioEditorCore);
    report(onProgress, 0.57, 'Matching loudness...');
    const data = { sampleRate: rendered.sampleRate, channels: Array.from({ length: rendered.numberOfChannels }, (_, index) => rendered.getChannelData(index)) };
    const result = core.loudnessNormalize(data, lufs, -1);
    return { buffer: audioBufferFromData(result.buffer), info: { target: lufs, measured: result.measured, gainDb: result.gainDb } };
  }

  function bufferPeak(buffer) {
    let peak = 0;
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel);
      for (let index = 0; index < data.length; index++) { const value = Math.abs(data[index]); if (value > peak) peak = value; }
    }
    return peak;
  }

  // The studio renders its own mix and only needs the rest: options.rendered.
  function renderedAudio(options, settings) {
    if (!options.rendered) return renderProcessedAudio(options.buffer, options.effectState, settings, options.onProgress, options.signal);
    const source = options.rendered;
    if (Number(settings.channels) !== 1 || source.numberOfChannels === 1) return Promise.resolve(source);
    const left = source.getChannelData(0); const right = source.getChannelData(1);
    const mono = new Float32Array(source.length);
    for (let i = 0; i < mono.length; i++) mono[i] = (left[i] + right[i]) * 0.5;
    return Promise.resolve(audioBufferFromData({ sampleRate: source.sampleRate, channels: [mono] }));
  }

  async function renderForExport(options) {
    const settings = options.settings || {};
    const rendered = await renderedAudio(options, settings);
    throwIfCancelled(options.signal);
    const lufs = Number(settings.loudness);
    if (![-9, -14, -16].includes(lufs) || !canUseWorker()) return applyLoudnessTarget(rendered, settings.loudness, options.onProgress);
    report(options.onProgress, 0.57, 'Matching loudness...');
    try {
      const result = await encodeInWorker(rendered, { format: 'raw', loudness: lufs }, options.onProgress, options.signal);
      return { buffer: audioFromWorker(result), info: result.info };
    } catch (error) {
      if (!error.workerFailed) throw error;
      return applyLoudnessTarget(rendered, settings.loudness, options.onProgress);
    }
  }

  async function exportAudio(options) {
    const settings = options.settings || {};
    const format = String(settings.format || 'wav').toLowerCase();
    if (!['wav', 'mp3', 'flac', 'm4a'].includes(format)) throw new Error('Choose a supported export format.');
    let blob;
    let peak;
    let loudness = null;
    if ((format === 'wav' || format === 'mp3') && canUseWorker()) {
      const rendered = await renderedAudio(options, settings);
      throwIfCancelled(options.signal);
      const lufs = [-9, -14, -16].includes(Number(settings.loudness)) ? Number(settings.loudness) : 0;
      const label = format === 'mp3' ? 'Encoding MP3...' : 'Encoding WAV...';
      try {
        const result = await encodeInWorker(rendered, { format, loudness: lufs, label, bitDepth: settings.bitDepth, bitrate: Number(settings.bitrate), metadata: options.metadata }, options.onProgress, options.signal);
        blob = result.blob; peak = result.peak; loudness = result.info;
      } catch (error) {
        if (!error.workerFailed) throw error;
      }
      if (!blob) {
        if (format === 'mp3') await loadLibrary('lame');
        const matched = applyLoudnessTarget(rendered, settings.loudness, options.onProgress);
        loudness = matched.info; peak = bufferPeak(matched.buffer);
        blob = format === 'wav' ? encodeWav(matched.buffer, settings.bitDepth, options.metadata) : encodeMp3(matched.buffer, Number(settings.bitrate), options.onProgress, options.metadata);
      }
    } else {
      const result = await renderForExport(options);
      loudness = result.info; peak = bufferPeak(result.buffer);
      if (format === 'wav') blob = encodeWav(result.buffer, settings.bitDepth, options.metadata);
      else if (format === 'mp3') { await loadLibrary('lame'); blob = encodeMp3(result.buffer, Number(settings.bitrate), options.onProgress, options.metadata); }
      else blob = await encodeMediabunny(result.buffer, format, Number(settings.bitrate), options.onProgress, options.metadata, options.signal);
    }
    report(options.onProgress, 1, 'Export complete.');
    return { blob, peak, loudness, format, extension: extensionFor(format), mimeType: mimeFor(format) };
  }

  // ------------------------------------------------------------------
  // Video export: the rendered audio plus an animated spectrum, as MP4
  // ------------------------------------------------------------------

  const VIDEO_SIZES = { vertical: [720, 1280], square: [1080, 1080], landscape: [1280, 720] };

  function videoSize(shape) { return VIDEO_SIZES[shape] || VIDEO_SIZES.vertical; }

  function spectrumBands(samples, sampleRate, center, bandCount, fft, window) {
    const size = window.length;
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    const start = Math.max(0, Math.round(center - size / 2));
    for (let i = 0; i < size; i++) re[i] = (samples[start + i] || 0) * window[i];
    fft(re, im);
    const bands = new Float32Array(bandCount);
    const minF = 35; const maxF = 16000;
    for (let b = 0; b < bandCount; b++) {
      const f0 = minF * Math.pow(maxF / minF, b / bandCount);
      const f1 = minF * Math.pow(maxF / minF, (b + 1) / bandCount);
      const i0 = Math.max(1, Math.floor(f0 * size / sampleRate));
      const i1 = Math.max(i0 + 1, Math.ceil(f1 * size / sampleRate));
      let peak = 0;
      for (let i = i0; i < i1 && i < size / 2; i++) peak = Math.max(peak, Math.hypot(re[i], im[i]));
      const db = 20 * Math.log10(peak / (size / 4) + 1e-9);
      bands[b] = Math.max(0, Math.min(1, (db + 62) / 58));
    }
    return bands;
  }

  function drawVideoFrame(context, width, height, state) {
    const { bands, progress, colors, title, subtitle, time } = state;
    const [primary, secondary] = colors;
    context.fillStyle = '#121318';
    context.fillRect(0, 0, width, height);
    // slow lava-lamp light in the preset colours
    const blobs = [
      [primary, 0.3 + 0.12 * Math.sin(time * 0.21), 0.28 + 0.1 * Math.cos(time * 0.17), 0.62],
      [secondary, 0.72 + 0.1 * Math.cos(time * 0.19), 0.55 + 0.12 * Math.sin(time * 0.23), 0.58],
      [primary, 0.45 + 0.15 * Math.sin(time * 0.13 + 2), 0.85 + 0.06 * Math.cos(time * 0.29), 0.5],
    ];
    const reach = Math.max(width, height);
    context.globalCompositeOperation = 'lighter';
    blobs.forEach(([color, x, y, r]) => {
      const gradient = context.createRadialGradient(x * width, y * height, 0, x * width, y * height, r * reach);
      gradient.addColorStop(0, color + '55');
      gradient.addColorStop(1, color + '00');
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
    });
    context.globalCompositeOperation = 'source-over';
    const margin = Math.round(Math.min(width, height) * 0.08);
    const barArea = { x: margin, y: height * 0.36, w: width - margin * 2, h: height * 0.3 };
    const count = bands.length;
    const gap = Math.max(2, barArea.w / count * 0.28);
    const barWidth = (barArea.w - gap * (count - 1)) / count;
    const gradient = context.createLinearGradient(barArea.x, 0, barArea.x + barArea.w, 0);
    gradient.addColorStop(0, primary);
    gradient.addColorStop(1, secondary);
    context.fillStyle = gradient;
    for (let i = 0; i < count; i++) {
      const h = Math.max(barWidth, bands[i] * barArea.h);
      const x = barArea.x + i * (barWidth + gap);
      const y = barArea.y + (barArea.h - h) / 2;
      const r = Math.min(barWidth / 2, h / 2);
      context.beginPath();
      if (context.roundRect) context.roundRect(x, y, barWidth, h, r); else context.rect(x, y, barWidth, h);
      context.fill();
    }
    const fontSize = Math.round(Math.min(width, height) * 0.058);
    context.fillStyle = '#ece8e1';
    context.font = `700 ${fontSize}px "Bricolage Grotesque", "Geist", system-ui, sans-serif`;
    context.textBaseline = 'alphabetic';
    let text = title;
    while (context.measureText(text).width > width - margin * 2 && text.length > 4) text = text.slice(0, -2);
    if (text !== title) text = text.slice(0, -1) + '…';
    context.fillText(text, margin, height * 0.78);
    context.fillStyle = 'rgba(236,232,225,.62)';
    context.font = `500 ${Math.round(fontSize * 0.48)}px "Geist", system-ui, sans-serif`;
    context.fillText(subtitle, margin, height * 0.78 + fontSize * 0.9);
    const lineY = height * 0.86;
    context.fillStyle = 'rgba(236,232,225,.16)';
    context.fillRect(margin, lineY, width - margin * 2, 4);
    context.fillStyle = primary;
    context.fillRect(margin, lineY, (width - margin * 2) * progress, 4);
  }

  // One caption, up to three lines, with the word being said in colour.
  // style: { size: 's'|'m'|'l', place: 'top'|'middle'|'bottom', look: 'box'|'outline'|'plain', color, highlight, upper }
  function drawCaption(context, width, height, cue, time, style, colors) {
    const small = Math.min(width, height);
    const size = Math.round(small * ({ s: 0.045, m: 0.062, l: 0.085 }[style.size] || 0.062));
    const most = width - small * 0.16;
    context.save();
    context.font = `700 ${size}px "Geist", "Bricolage Grotesque", system-ui, sans-serif`;
    context.textBaseline = 'middle'; context.textAlign = 'left'; context.lineJoin = 'round';
    const say = (word) => { const text = word.t.replace(/\s+/g, ' '); return style.upper ? text.toLocaleUpperCase() : text; };
    const lines = [[]]; let used = 0;
    cue.words.forEach((word) => {
      let text = say(word); let wide = context.measureText(text).width;
      if (used && used + wide > most) { lines.push([]); used = 0; }
      if (!used) { text = text.trimStart(); wide = context.measureText(text).width; }
      lines[lines.length - 1].push({ text, wide, word }); used += wide;
    });
    const tall = size * 1.32; const middle = height * ({ top: 0.17, middle: 0.5, bottom: 0.71 }[style.place] || 0.71);
    const top = middle - lines.length * tall / 2;
    if (style.look === 'box') {
      const wide = Math.max(...lines.map((line) => line.reduce((sum, part) => sum + part.wide, 0))) + size * 1.1;
      context.fillStyle = 'rgba(12,13,17,.82)'; context.beginPath();
      const x = (width - wide) / 2; const y = top - size * 0.28; const h = lines.length * tall + size * 0.56;
      if (context.roundRect) context.roundRect(x, y, wide, h, size * 0.36); else context.rect(x, y, wide, h);
      context.fill();
    }
    lines.forEach((line, row) => {
      let x = (width - line.reduce((sum, part) => sum + part.wide, 0)) / 2; const y = top + (row + 0.5) * tall;
      line.forEach(({ text, wide, word }) => {
        const now = style.highlight && time >= word.a && time < word.b;
        if (style.look === 'outline') { context.strokeStyle = 'rgba(8,9,12,.92)'; context.lineWidth = size * 0.17; context.strokeText(text, x, y); }
        context.fillStyle = now ? colors[1] : style.color || '#ffffff'; context.fillText(text, x, y); x += wide;
      });
    });
    context.restore();
  }

  async function exportVideo(options) {
    const media = await ensureMediabunnyEncoder('m4a', { numberOfChannels: 2, sampleRate: 48000, bitrate: 192000 });
    const core = requireBrowserDependency('The editor core', root.AudioEditorCore);
    if (typeof root.VideoEncoder !== 'function') throw new Error('This browser cannot encode video. Use a recent Chrome, Edge or Safari.');
    const fps = 30;
    const [width, height] = videoSize(options.shape);
    const videoCodec = await media.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width, height });
    if (!videoCodec) throw new Error('This browser has no video encoder for MP4. Use a recent Chrome, Edge or Safari.');
    const settings = Object.assign({ sampleRate: 48000, channels: 2 }, options.settings || {});
    const { buffer: rendered } = await renderForExport(Object.assign({}, options, { settings }));
    const duration = rendered.duration;
    const canvas = root.document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    const target = new media.BufferTarget();
    const output = new media.Output({ format: new media.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const videoSource = new media.CanvasSource(canvas, { codec: videoCodec, bitrate: media.QUALITY_HIGH });
    const audioSource = new media.AudioBufferSource({ codec: 'aac', bitrate: 192000 });
    output.addVideoTrack(videoSource, { frameRate: fps });
    output.addAudioTrack(audioSource);
    const tagCore = metadataCore(options.metadata);
    if (tagCore) output.setMetadataTags(tagCore.toMediabunnyTags(options.metadata));
    const mono = new Float32Array(rendered.length);
    for (let c = 0; c < rendered.numberOfChannels; c++) {
      const data = rendered.getChannelData(c);
      for (let i = 0; i < data.length; i++) mono[i] += data[i] / rendered.numberOfChannels;
    }
    const windowSize = 2048;
    const window = new Float32Array(windowSize);
    for (let i = 0; i < windowSize; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (windowSize - 1));
    const bandCount = options.shape === 'landscape' ? 64 : 40;
    const smooth = new Float32Array(bandCount);
    const frames = Math.max(1, Math.ceil(duration * fps));
    const captions = options.captions && options.captions.cues.length ? options.captions : null; let cueAt = 0;
    if (captions && root.document.fonts) await root.document.fonts.load('700 40px Geist').catch(() => {});
    try {
      await output.start();
      await addInBlocks(audioSource, rendered, options.signal, () => {});
      audioSource.close();
      for (let frame = 0; frame < frames; frame++) {
        if (frame % 15 === 0) { throwIfCancelled(options.signal); await new Promise((resolve) => root.setTimeout(resolve, 0)); }
        const time = frame / fps;
        const bands = spectrumBands(mono, rendered.sampleRate, time * rendered.sampleRate, bandCount, core.fftInPlace, window);
        for (let b = 0; b < bandCount; b++) smooth[b] = bands[b] > smooth[b] ? bands[b] : smooth[b] * 0.82 + bands[b] * 0.18;
        drawVideoFrame(context, width, height, {
          bands: smooth, progress: time / duration, colors: options.colors || ['#8b5cf6', '#22d3ee'],
          title: options.title || 'Audio Editor', subtitle: options.subtitle || '', time,
        });
        if (captions) { while (cueAt < captions.cues.length && captions.cues[cueAt].end <= time) cueAt++; const cue = captions.cues[cueAt]; if (cue && cue.start <= time) drawCaption(context, width, height, cue, time, captions.style || {}, options.colors || ['#8b5cf6', '#22d3ee']); }
        await videoSource.add(time, 1 / fps);
        if (frame % 15 === 0) report(options.onProgress, 0.6 + 0.36 * frame / frames, `Rendering video... ${Math.round(frame / frames * 100)}%`);
      }
      videoSource.close();
      report(options.onProgress, 0.97, 'Finalizing video...');
      await output.finalize();
    } catch (error) {
      try { await output.cancel(); } catch (cancelError) {}
      throw error;
    }
    if (!target.buffer) throw new Error('The video encoder did not produce a file.');
    return { blob: new Blob([target.buffer], { type: 'video/mp4' }), extension: 'mp4', duration };
  }

  // Reads title/artist/cover… from an imported file. Resolves to {} when the
  // format has no tags or the library cannot read it.
  async function readMetadata(file) {
    try { await loadLibrary('mediabunny'); } catch (error) { return {}; }
    const media = root.Mediabunny;
    const core = root.AudioEditorCore;
    if (!media || !core || !file || typeof media.Input !== 'function') return {};
    let input;
    try {
      input = new media.Input({ formats: media.ALL_FORMATS, source: new media.BlobSource(file) });
      const tags = await Promise.race([input.getMetadataTags(), new Promise((resolve) => setTimeout(() => resolve(null), 8000))]);
      return core.fromMediabunnyTags(tags);
    } catch (error) {
      return {};
    } finally {
      try { if (input && input.dispose) input.dispose(); } catch (error) {}
    }
  }

  return {
    applyLoudnessTarget,
    bufferPeak,
    createStream,
    readMetadata,
    exportVideo,
    drawCaption,
    drawVideoFrame,
    videoSize,
    effectTailSeconds,
    encodeMediabunny,
    encodeMp3,
    encodeWav,
    exportAudio,
    extensionFor,
    mimeFor,
    renderProcessedAudio,
  };
});

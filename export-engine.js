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

  async function renderProcessedAudio(buffer, effectState, exportSettings, onProgress) {
    const Tone = requireBrowserDependency('Tone.js', root.Tone);
    const engineApi = requireBrowserDependency('The audio engine', root.AudioEditorEngine);
    if (!buffer || !buffer.numberOfChannels || !buffer.length) throw new Error('There is no audio to export.');
    const state = effectState || {};
    const playbackRate = engineApi.playbackRateForState(state, 'modified');
    const channels = Number(exportSettings.channels) === 1 ? 1 : 2;
    const sampleRate = Number(exportSettings.sampleRate) === 48000 ? 48000 : 44100;
    const duration = Math.max(0.02, buffer.duration / playbackRate + effectTailSeconds(state));
    report(onProgress, 0.03, 'Rendering effects...');
    const rendered = await Tone.Offline(async () => {
      const cleanLimiter = exportSettings.cleanLimiter ? await engineApi.loadLimiterModule(Tone.getContext()) : false;
      const graph = engineApi.createToneEffectGraph(state, { toDestination: true, cleanLimiter });
      const source = new Tone.Player(buffer);
      source.playbackRate = playbackRate;
      source.connect(graph.input);
      source.start(0, 0);
    }, duration, channels, sampleRate);
    report(onProgress, 0.55, 'Encoding file...');
    const nativeBuffer = typeof rendered.get === 'function' ? rendered.get() : rendered;
    if (!nativeBuffer || !nativeBuffer.length) throw new Error('The rendered audio is empty.');
    return nativeBuffer;
  }

  function writeAscii(view, offset, text) {
    for (let index = 0; index < text.length; index++) view.setUint8(offset + index, text.charCodeAt(index));
  }

  function metadataCore(metadata) {
    const core = root.AudioEditorCore;
    return core && metadata && core.hasMetadata(metadata) ? core : null;
  }

  function encodeWav(audioBuffer, bitDepth, metadata) {
    const bits = Number(bitDepth) === 24 ? 24 : 16;
    const bytesPerSample = bits / 8;
    const channels = audioBuffer.numberOfChannels;
    const frameCount = audioBuffer.length;
    const dataBytes = frameCount * channels * bytesPerSample;
    const padding = dataBytes % 2;
    const output = new ArrayBuffer(44 + dataBytes + padding);
    const view = new DataView(output);
    writeAscii(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataBytes + padding, true);
    writeAscii(view, 8, 'WAVE');
    writeAscii(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, audioBuffer.sampleRate, true);
    view.setUint32(28, audioBuffer.sampleRate * channels * bytesPerSample, true);
    view.setUint16(32, channels * bytesPerSample, true);
    view.setUint16(34, bits, true);
    writeAscii(view, 36, 'data');
    view.setUint32(40, dataBytes, true);
    const channelData = Array.from({ length: channels }, (_, index) => audioBuffer.getChannelData(index));
    let offset = 44;
    for (let frame = 0; frame < frameCount; frame++) {
      for (let channel = 0; channel < channels; channel++) {
        const sample = clamp(channelData[channel][frame], -1, 1);
        if (bits === 16) {
          view.setInt16(offset, sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff), true);
          offset += 2;
        } else {
          let integer = sample < 0 ? Math.round(sample * 0x800000) : Math.round(sample * 0x7fffff);
          if (integer < 0) integer += 0x1000000;
          view.setUint8(offset, integer & 0xff);
          view.setUint8(offset + 1, (integer >> 8) & 0xff);
          view.setUint8(offset + 2, (integer >> 16) & 0xff);
          offset += 3;
        }
      }
    }
    const core = metadataCore(metadata);
    if (core) return new Blob([core.addWavMetadata(new Uint8Array(output), metadata)], { type: 'audio/wav' });
    return new Blob([output], { type: 'audio/wav' });
  }

  function encodeMp3(audioBuffer, bitrate, onProgress, metadata) {
    const lamejs = requireBrowserDependency('The MP3 encoder', root.lamejs);
    const channels = Math.min(2, audioBuffer.numberOfChannels);
    const encoder = new lamejs.Mp3Encoder(channels, audioBuffer.sampleRate, clamp(bitrate, 128, 320));
    const left = audioBuffer.getChannelData(0);
    const right = channels === 2 ? audioBuffer.getChannelData(1) : null;
    const sampleBlockSize = 1152;
    const encoded = [];
    const tagCore = metadataCore(metadata);
    if (tagCore) encoded.push(tagCore.buildId3v2Tag(metadata));
    const convert = (source, start, end) => {
      const target = new Int16Array(end - start);
      for (let index = start; index < end; index++) {
        const sample = clamp(source[index], -1, 1);
        target[index - start] = sample < 0 ? sample * 32768 : sample * 32767;
      }
      return target;
    };
    for (let start = 0; start < audioBuffer.length; start += sampleBlockSize) {
      const end = Math.min(audioBuffer.length, start + sampleBlockSize);
      const leftBlock = convert(left, start, end);
      const bytes = channels === 2
        ? encoder.encodeBuffer(leftBlock, convert(right, start, end))
        : encoder.encodeBuffer(leftBlock);
      if (bytes.length) encoded.push(new Uint8Array(bytes));
      if (start % (sampleBlockSize * 80) === 0) report(onProgress, 0.58 + 0.39 * start / audioBuffer.length, 'Encoding MP3...');
    }
    const finalBytes = encoder.flush();
    if (finalBytes.length) encoded.push(new Uint8Array(finalBytes));
    return new Blob(encoded, { type: 'audio/mpeg' });
  }

  function ensureMediabunnyEncoder(format) {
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

  async function encodeMediabunny(audioBuffer, format, bitrate, onProgress, metadata) {
    const media = ensureMediabunnyEncoder(format);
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
      report(onProgress, 0.64, format === 'flac' ? 'Encoding FLAC...' : 'Encoding M4A/AAC...');
      await source.add(audioBuffer);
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
  function applyLoudnessTarget(rendered, target, onProgress) {
    const lufs = Number(target);
    if (![-9, -14, -16].includes(lufs)) return { buffer: rendered, info: null };
    const core = requireBrowserDependency('The editor core', root.AudioEditorCore);
    report(onProgress, 0.57, 'Matching loudness...');
    const data = { sampleRate: rendered.sampleRate, channels: Array.from({ length: rendered.numberOfChannels }, (_, index) => rendered.getChannelData(index)) };
    const result = core.loudnessNormalize(data, lufs, -1);
    return { buffer: audioBufferFromData(result.buffer), info: { target: lufs, measured: result.measured, gainDb: result.gainDb } };
  }

  async function renderForExport(options) {
    const settings = options.settings || {};
    const rendered = await renderProcessedAudio(options.buffer, options.effectState, settings, options.onProgress);
    return applyLoudnessTarget(rendered, settings.loudness, options.onProgress);
  }

  async function exportAudio(options) {
    const settings = options.settings || {};
    const format = String(settings.format || 'wav').toLowerCase();
    if (!['wav', 'mp3', 'flac', 'm4a'].includes(format)) throw new Error('Choose a supported export format.');
    const { buffer: rendered, info: loudness } = await renderForExport(options);
    let blob;
    if (format === 'wav') blob = encodeWav(rendered, settings.bitDepth, options.metadata);
    else if (format === 'mp3') blob = encodeMp3(rendered, Number(settings.bitrate), options.onProgress, options.metadata);
    else blob = await encodeMediabunny(rendered, format, Number(settings.bitrate), options.onProgress, options.metadata);
    report(options.onProgress, 1, 'Export complete.');
    return {
      blob,
      renderedBuffer: rendered,
      loudness,
      format,
      extension: extensionFor(format),
      mimeType: mimeFor(format),
    };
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

  async function exportVideo(options) {
    const media = ensureMediabunnyEncoder('m4a');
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
    try {
      await output.start();
      await audioSource.add(rendered);
      audioSource.close();
      for (let frame = 0; frame < frames; frame++) {
        const time = frame / fps;
        const bands = spectrumBands(mono, rendered.sampleRate, time * rendered.sampleRate, bandCount, core.fftInPlace, window);
        for (let b = 0; b < bandCount; b++) smooth[b] = bands[b] > smooth[b] ? bands[b] : smooth[b] * 0.82 + bands[b] * 0.18;
        drawVideoFrame(context, width, height, {
          bands: smooth, progress: time / duration, colors: options.colors || ['#8b5cf6', '#22d3ee'],
          title: options.title || 'Audio Editor', subtitle: options.subtitle || '', time,
        });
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
    readMetadata,
    exportVideo,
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

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AudioEditorCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PRESET_SCHEMA_VERSION = 1;
  const EPSILON = 1e-6;

  function clamp(value, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return min;
    return Math.min(max, Math.max(min, number));
  }

  function dbToGain(db) {
    return Math.pow(10, Number(db) / 20);
  }

  function gainToDb(gain) {
    const value = Math.max(Number(gain) || 0, 1e-8);
    return 20 * Math.log10(value);
  }

  function protectiveGainDb(currentGainDb, measuredPeakDb, targetPeakDb) {
    const current = clamp(currentGainDb, -12, 12);
    const peak = Number(measuredPeakDb);
    const target = clamp(targetPeakDb, -12, -0.1);
    if (!Number.isFinite(peak) || peak <= target) return current;
    return clamp(current + target - peak - 0.2, -12, 12);
  }

  function assertBufferData(buffer) {
    if (!buffer || !Number.isFinite(buffer.sampleRate) || buffer.sampleRate <= 0) {
      throw new Error('Invalid audio sample rate.');
    }
    if (!Array.isArray(buffer.channels) || buffer.channels.length === 0) {
      throw new Error('Audio must contain at least one channel.');
    }
    const length = buffer.channels[0] && buffer.channels[0].length;
    if (!Number.isInteger(length) || length <= 0) throw new Error('Audio buffer is empty.');
    buffer.channels.forEach((channel) => {
      if (!(channel instanceof Float32Array) || channel.length !== length) {
        throw new Error('Audio channels must be equally sized Float32Array instances.');
      }
    });
    return buffer;
  }

  function bufferLength(buffer) {
    return assertBufferData(buffer).channels[0].length;
  }

  function bufferDuration(buffer) {
    return bufferLength(buffer) / buffer.sampleRate;
  }

  function cloneBufferData(buffer) {
    assertBufferData(buffer);
    return {
      sampleRate: buffer.sampleRate,
      channels: buffer.channels.map((channel) => new Float32Array(channel)),
    };
  }

  function bufferByteLength(buffer) {
    assertBufferData(buffer);
    return buffer.channels.reduce((total, channel) => total + channel.byteLength, 0);
  }

  function normalizeSelection(selection, duration) {
    if (!selection || !Number.isFinite(selection.start) || !Number.isFinite(selection.end)) return null;
    const start = clamp(Math.min(selection.start, selection.end), 0, duration);
    const end = clamp(Math.max(selection.start, selection.end), 0, duration);
    if (end - start <= EPSILON) return null;
    return { start, end, duration: end - start };
  }

  function timeToX(time, duration, width) {
    if (!(duration > 0) || !(width > 0)) return 0;
    return clamp(time, 0, duration) / duration * width;
  }

  function xToTime(x, duration, width) {
    if (!(duration > 0) || !(width > 0)) return 0;
    return clamp(x, 0, width) / width * duration;
  }

  function selectionToFrames(buffer, selection) {
    const normalized = normalizeSelection(selection, bufferDuration(buffer));
    if (!normalized) throw new Error('Select a non-empty audio region first.');
    const length = bufferLength(buffer);
    const startFrame = clamp(Math.floor(normalized.start * buffer.sampleRate), 0, length - 1);
    const endFrame = clamp(Math.ceil(normalized.end * buffer.sampleRate), startFrame + 1, length);
    return { startFrame, endFrame, selection: normalized };
  }

  function copyRange(buffer, selection) {
    assertBufferData(buffer);
    const { startFrame, endFrame } = selectionToFrames(buffer, selection);
    return {
      sampleRate: buffer.sampleRate,
      channels: buffer.channels.map((channel) => channel.slice(startFrame, endFrame)),
    };
  }

  function trimBuffer(buffer, selection) {
    return copyRange(buffer, selection);
  }

  function deleteRange(buffer, selection) {
    assertBufferData(buffer);
    const { startFrame, endFrame } = selectionToFrames(buffer, selection);
    const sourceLength = bufferLength(buffer);
    const removed = endFrame - startFrame;
    const outputLength = sourceLength - removed;
    if (outputLength <= 0) throw new Error('This operation would create an empty audio file.');
    const channels = buffer.channels.map((channel) => {
      const output = new Float32Array(outputLength);
      output.set(channel.subarray(0, startFrame), 0);
      output.set(channel.subarray(endFrame), startFrame);
      return output;
    });
    return { sampleRate: buffer.sampleRate, channels };
  }

  // Several stretches at once, in one pass: [[start, end], ...] in seconds, in
  // order and apart from each other. `seams` are the frames where audio now
  // meets audio it was not next to.
  function deleteRanges(buffer, ranges) {
    assertBufferData(buffer);
    const length = bufferLength(buffer);
    const cuts = ranges.map(([start, end]) => [clamp(Math.round(start * buffer.sampleRate), 0, length), clamp(Math.round(end * buffer.sampleRate), 0, length)]).filter(([start, end]) => end > start);
    const left = length - cuts.reduce((total, [start, end]) => total + end - start, 0);
    if (left <= 0) throw new Error('This operation would create an empty audio file.');
    const seams = [];
    const channels = buffer.channels.map((channel, index) => {
      const output = new Float32Array(left); let from = 0; let at = 0;
      cuts.forEach(([start, end]) => { output.set(channel.subarray(from, start), at); at += start - from; from = end; if (!index) seams.push(at); });
      output.set(channel.subarray(from), at);
      return output;
    });
    return { buffer: { sampleRate: buffer.sampleRate, channels }, seams };
  }

  // A dip of a few milliseconds at each seam, so it does not click. Changes the
  // buffer it gets: only for audio that was just made.
  function softenSeams(buffer, seams, seconds = 0.004) {
    const width = Math.max(1, Math.round(buffer.sampleRate * seconds)); const length = bufferLength(buffer);
    buffer.channels.forEach((channel) => seams.forEach((seam) => {
      if (seam <= 0 || seam >= length) return;
      for (let i = 0; i < width; i++) { const share = Math.sin((i + 0.5) / width * Math.PI / 2); if (seam + i < length) channel[seam + i] *= share; if (seam - 1 - i >= 0) channel[seam - 1 - i] *= share; }
    }));
    return buffer;
  }

  function convertClipboardChannels(clipboard, targetChannelCount) {
    assertBufferData(clipboard);
    if (clipboard.channels.length === targetChannelCount) {
      return clipboard.channels.map((channel) => new Float32Array(channel));
    }
    if (targetChannelCount === 1) {
      const length = bufferLength(clipboard);
      const mono = new Float32Array(length);
      clipboard.channels.forEach((channel) => {
        for (let i = 0; i < length; i++) mono[i] += channel[i] / clipboard.channels.length;
      });
      return [mono];
    }
    if (clipboard.channels.length === 1) {
      return Array.from({ length: targetChannelCount }, () => new Float32Array(clipboard.channels[0]));
    }
    return Array.from({ length: targetChannelCount }, (_, index) => (
      new Float32Array(clipboard.channels[Math.min(index, clipboard.channels.length - 1)])
    ));
  }

  function resampleChannelLinear(channel, fromRate, toRate) {
    if (fromRate === toRate) return new Float32Array(channel);
    const outputLength = Math.max(1, Math.round(channel.length * toRate / fromRate));
    const output = new Float32Array(outputLength);
    const ratio = fromRate / toRate;
    for (let i = 0; i < outputLength; i++) {
      const position = i * ratio;
      const left = Math.min(channel.length - 1, Math.floor(position));
      const right = Math.min(channel.length - 1, left + 1);
      const fraction = position - left;
      output[i] = channel[left] + (channel[right] - channel[left]) * fraction;
    }
    return output;
  }

  function pasteBuffer(buffer, clipboard, time) {
    assertBufferData(buffer);
    assertBufferData(clipboard);
    const targetLength = bufferLength(buffer);
    const insertFrame = clamp(Math.round(clamp(time, 0, bufferDuration(buffer)) * buffer.sampleRate), 0, targetLength);
    const channelMatched = clipboard.channels.length === buffer.channels.length
      ? clipboard.channels
      : convertClipboardChannels(clipboard, buffer.channels.length);
    const converted = clipboard.sampleRate === buffer.sampleRate
      ? channelMatched
      : channelMatched.map((channel) => resampleChannelLinear(channel, clipboard.sampleRate, buffer.sampleRate));
    const insertedLength = converted[0].length;
    const channels = buffer.channels.map((channel, index) => {
      const output = new Float32Array(targetLength + insertedLength);
      output.set(channel.subarray(0, insertFrame), 0);
      output.set(converted[index], insertFrame);
      output.set(channel.subarray(insertFrame), insertFrame + insertedLength);
      return output;
    });
    return {
      buffer: { sampleRate: buffer.sampleRate, channels },
      insertedSelection: {
        start: insertFrame / buffer.sampleRate,
        end: (insertFrame + insertedLength) / buffer.sampleRate,
      },
    };
  }

  function reverseBuffer(buffer, selection) {
    assertBufferData(buffer);
    const output = cloneBufferData(buffer);
    let startFrame = 0;
    let endFrame = bufferLength(buffer);
    const normalized = normalizeSelection(selection, bufferDuration(buffer));
    if (normalized) ({ startFrame, endFrame } = selectionToFrames(buffer, normalized));
    output.channels.forEach((channel) => {
      let left = startFrame;
      let right = endFrame - 1;
      while (left < right) {
        const value = channel[left];
        channel[left++] = channel[right];
        channel[right--] = value;
      }
    });
    return output;
  }

  function fadeBuffer(buffer, selection, direction, fallbackSeconds) {
    assertBufferData(buffer);
    const output = cloneBufferData(buffer);
    const length = bufferLength(buffer);
    const normalized = normalizeSelection(selection, bufferDuration(buffer));
    let startFrame;
    let endFrame;
    if (normalized) {
      ({ startFrame, endFrame } = selectionToFrames(buffer, normalized));
    } else {
      const fadeFrames = Math.max(1, Math.min(length, Math.round((fallbackSeconds || 3) * buffer.sampleRate)));
      startFrame = direction === 'in' ? 0 : length - fadeFrames;
      endFrame = direction === 'in' ? fadeFrames : length;
    }
    const span = Math.max(1, endFrame - startFrame - 1);
    output.channels.forEach((channel) => {
      for (let frame = startFrame; frame < endFrame; frame++) {
        const phase = (frame - startFrame) / span;
        const gain = direction === 'in'
          ? Math.sin(phase * Math.PI / 2)
          : Math.cos(phase * Math.PI / 2);
        channel[frame] *= gain;
      }
    });
    return output;
  }

  function getPeak(buffer) {
    assertBufferData(buffer);
    let peak = 0;
    buffer.channels.forEach((channel) => {
      for (let i = 0; i < channel.length; i++) peak = Math.max(peak, Math.abs(channel[i]));
    });
    return peak;
  }

  function normalizeBuffer(buffer, targetDb) {
    assertBufferData(buffer);
    const peak = getPeak(buffer);
    if (peak <= EPSILON) return cloneBufferData(buffer);
    const target = dbToGain(Number.isFinite(targetDb) ? targetDb : -1);
    const multiplier = target / peak;
    const output = cloneBufferData(buffer);
    output.channels.forEach((channel) => {
      for (let i = 0; i < channel.length; i++) channel[i] *= multiplier;
    });
    return output;
  }

  function analyzeSilence(buffer, options) {
    assertBufferData(buffer);
    const thresholdDb = clamp(options && options.thresholdDb, -90, -6);
    const minimumDuration = clamp(options && options.minimumDuration, 0.05, 30);
    const threshold = dbToGain(thresholdDb);
    const sampleRate = buffer.sampleRate;
    const length = bufferLength(buffer);
    const windowFrames = Math.max(1, Math.round(sampleRate * 0.02));
    const minimumFrames = Math.round(minimumDuration * sampleRate);
    const intervals = [];
    let runStart = null;
    for (let start = 0; start < length; start += windowFrames) {
      const end = Math.min(length, start + windowFrames);
      let sumSquares = 0;
      let samples = 0;
      for (let channelIndex = 0; channelIndex < buffer.channels.length; channelIndex++) {
        const channel = buffer.channels[channelIndex];
        for (let frame = start; frame < end; frame++) {
          sumSquares += channel[frame] * channel[frame];
          samples++;
        }
      }
      const rms = Math.sqrt(sumSquares / Math.max(1, samples));
      const silent = rms <= threshold;
      if (silent && runStart === null) runStart = start;
      const atEnd = end === length;
      if (runStart !== null && (!silent || atEnd)) {
        const runEnd = silent && atEnd ? end : start;
        if (runEnd - runStart >= minimumFrames) {
          const safetyPadding = Math.min(Math.round(sampleRate * 0.015), Math.floor((runEnd - runStart) / 4));
          const start = runStart + safetyPadding;
          const end = runEnd - safetyPadding;
          if (end > start) intervals.push({ start, end });
        }
        runStart = null;
      }
    }

    const removedFrames = intervals.reduce((total, interval) => total + interval.end - interval.start, 0);
    return {
      thresholdDb,
      minimumDuration,
      intervals,
      removedFrames,
      removedSeconds: removedFrames / sampleRate,
    };
  }

  function removeSilence(buffer, options) {
    const analysis = analyzeSilence(buffer, options);
    if (!analysis.intervals.length) return { buffer: cloneBufferData(buffer), analysis };
    const sourceLength = bufferLength(buffer);
    const ranges = [];
    let cursor = 0;
    analysis.intervals.forEach((interval) => {
      if (interval.start > cursor) ranges.push({ start: cursor, end: interval.start });
      cursor = interval.end;
    });
    if (cursor < sourceLength) ranges.push({ start: cursor, end: sourceLength });
    if (!ranges.length) throw new Error('Silence removal would create an empty audio file.');

    const joins = [];
    for (let index = 1; index < ranges.length; index++) {
      joins.push(Math.min(
        Math.round(buffer.sampleRate * 0.005),
        Math.floor((ranges[index - 1].end - ranges[index - 1].start) / 2),
        Math.floor((ranges[index].end - ranges[index].start) / 2),
      ));
    }
    const outputLength = ranges.reduce((total, range) => total + range.end - range.start, 0)
      - joins.reduce((total, value) => total + value, 0);
    if (outputLength <= 0) throw new Error('Silence removal would create an empty audio file.');

    const channels = buffer.channels.map((channel) => {
      const output = new Float32Array(outputLength);
      let writePosition = 0;
      ranges.forEach((range, rangeIndex) => {
        const segment = channel.subarray(range.start, range.end);
        if (rangeIndex === 0) {
          output.set(segment, 0);
          writePosition = segment.length;
          return;
        }
        const fade = joins[rangeIndex - 1];
        for (let i = 0; i < fade; i++) {
          const phase = (i + 1) / (fade + 1) * Math.PI / 2;
          const outputIndex = writePosition - fade + i;
          output[outputIndex] = output[outputIndex] * Math.cos(phase) + segment[i] * Math.sin(phase);
        }
        output.set(segment.subarray(fade), writePosition);
        writePosition += segment.length - fade;
      });
      return output;
    });
    return { buffer: { sampleRate: buffer.sampleRate, channels }, analysis };
  }

  function formatFileSize(bytes) {
    const size = Math.max(0, Number(bytes) || 0);
    if (size < 1024 * 1024) return (size / 1024).toFixed(size < 10240 ? 1 : 0) + ' KB';
    return (size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
  }

  // Videos, and containers that may hold one. Some systems call audio files such
  // as .ogg a video, so the ending has the last word.
  function isVideoFile(file) {
    const name = String((file && file.name) || ''); const type = String((file && file.type) || '').toLowerCase();
    if (/\.(mp3|wav|wave|ogg|oga|opus|m4a|aac|flac)$/i.test(name) || type.startsWith('audio/')) return false;
    return type.startsWith('video/') || /\.(mp4|m4v|mov|qt|webm|mkv|ogv|3gp|3g2|ts|mts|m2ts|avi|wmv|flv)$/i.test(name);
  }

  function detectAudioFormat(file) {
    const name = file && file.name ? String(file.name) : '';
    const mime = file && file.type ? String(file.type).toLowerCase() : '';
    const extensionMatch = name.toLowerCase().match(/\.([a-z0-9]+)$/);
    const extension = extensionMatch ? extensionMatch[1] : '';
    const extensionMap = { mp3: 'MP3', wav: 'WAV', wave: 'WAV', flac: 'FLAC', m4a: 'M4A', aac: 'AAC', ogg: 'OGG', oga: 'OGG' };
    if (extensionMap[extension]) return extensionMap[extension];
    if (/flac/.test(mime)) return 'FLAC';
    if (/wav|wave/.test(mime)) return 'WAV';
    if (/mpeg|mp3/.test(mime)) return 'MP3';
    if (/aac/.test(mime)) return 'AAC';
    if (/m4a|mp4/.test(mime)) return 'M4A';
    if (/ogg/.test(mime)) return 'OGG';
    return 'AUDIO';
  }

  function sanitizeBaseName(value) {
    const cleaned = String(value || '')
      .replace(/\.(?:mp3|wav|wave|flac|m4a|mp4|aac|ogg|oga)$/i, '')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
      .replace(/\s+/g, ' ')
      .replace(/[. ]+$/g, '')
      .trim();
    return cleaned || 'audio-edited';
  }

  function buildExportFilename(value, extension) {
    const ext = String(extension || 'wav').toLowerCase().replace(/[^a-z0-9]/g, '') || 'wav';
    return sanitizeBaseName(value) + '.' + ext;
  }

  function defaultEditedFilename(originalName, extension) {
    return buildExportFilename(sanitizeBaseName(originalName) + '-edited', extension);
  }

  function validateExportSettings(settings) {
    const format = ['wav', 'mp3', 'flac', 'm4a'].includes(settings && settings.format) ? settings.format : 'wav';
    const sampleRate = [44100, 48000].includes(Number(settings && settings.sampleRate))
      ? Number(settings.sampleRate) : 44100;
    const channels = Number(settings && settings.channels) === 1 ? 1 : 2;
    const bitDepth = [16, 24].includes(Number(settings && settings.bitDepth)) ? Number(settings.bitDepth) : 16;
    const allowedBitrates = format === 'm4a' ? [128, 192, 256, 320] : [128, 192, 256, 320];
    const bitrate = allowedBitrates.includes(Number(settings && settings.bitrate)) ? Number(settings.bitrate) : 192;
    const loudness = [-9, -14, -16].includes(Number(settings && settings.loudness)) ? Number(settings.loudness) : 0;
    return { format, sampleRate, channels, bitDepth, bitrate, loudness };
  }

  function createPresetRecord(name, effects) {
    const label = String(name || '').trim();
    if (!label) throw new Error('Enter a preset name.');
    return {
      id: 'preset-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      name: label.slice(0, 48),
      presetSchemaVersion: PRESET_SCHEMA_VERSION,
      effects: JSON.parse(JSON.stringify(effects || {})),
    };
  }

  function parsePresetCollection(value) {
    if (!value) return [];
    let parsed;
    try { parsed = typeof value === 'string' ? JSON.parse(value) : value; } catch (error) { return []; }
    if (!parsed || parsed.presetSchemaVersion !== PRESET_SCHEMA_VERSION || !Array.isArray(parsed.presets)) return [];
    return parsed.presets.filter((preset) => (
      preset && typeof preset.id === 'string' && typeof preset.name === 'string'
      && preset.presetSchemaVersion === PRESET_SCHEMA_VERSION && preset.effects && typeof preset.effects === 'object'
    )).map((preset) => ({
      id: preset.id,
      name: preset.name.slice(0, 48),
      presetSchemaVersion: PRESET_SCHEMA_VERSION,
      effects: JSON.parse(JSON.stringify(preset.effects)),
    }));
  }

  function serializePresetCollection(presets) {
    return JSON.stringify({ presetSchemaVersion: PRESET_SCHEMA_VERSION, presets: parsePresetCollection({ presetSchemaVersion: PRESET_SCHEMA_VERSION, presets }) });
  }

  function snapshotValue(snapshot, cloneBuffer) {
    if (!snapshot || !snapshot.buffer) throw new Error('Invalid history snapshot.');
    return {
      buffer: cloneBuffer ? cloneBufferData(snapshot.buffer) : snapshot.buffer,
      selection: snapshot.selection ? { start: snapshot.selection.start, end: snapshot.selection.end } : null,
      playhead: Number(snapshot.playhead) || 0,
      label: String(snapshot.label || ''),
    };
  }

  // Undo history that stores only what an edit changed. A cut in a five-minute
  // song keeps the few seconds that were removed, not another copy of the song.
  // Undo and redo rebuild the rest from the audio that is loaded, so entries
  // must be taken back in order, which is how the stacks work.
  class AudioHistory {
    constructor(options) {
      const settings = options || {};
      this.maxEntries = clamp(settings.maxEntries || 12, 1, 50);
      this.maxBytes = clamp(settings.maxBytes || 256 * 1024 * 1024, 1024 * 1024, 1024 * 1024 * 1024);
      // The newest step may go over the budget, up to this size.
      this.maxSingleBytes = clamp(settings.maxSingleBytes || this.maxBytes, this.maxBytes, 2048 * 1024 * 1024);
      this.cloneBuffers = settings.cloneBuffers !== false;
      this.sizeOf = typeof settings.sizeOf === 'function' ? settings.sizeOf : bufferByteLength;
      this.clear();
    }

    // How to get back from `after` to `snapshot`: a patch when most of the
    // audio is the same at the start and end, otherwise the whole buffer.
    _entry(snapshot, after) {
      const value = snapshotValue(snapshot, false);
      const patch = after ? bufferPatch(value.buffer, after) : null;
      if (patch) return { selection: value.selection, playhead: value.playhead, label: value.label, tag: value.buffer.stemMix, transcript: value.buffer.transcript, patch, bytes: patch.bytes };
      const full = snapshotValue(snapshot, this.cloneBuffers);
      return { value: full, bytes: this.sizeOf(full.buffer) };
    }

    _restore(entry, current) {
      if (!entry.patch) return snapshotValue(entry.value, this.cloneBuffers);
      const buffer = applyBufferPatch(current, entry.patch);
      if (entry.tag) buffer.stemMix = entry.tag;
      if (entry.transcript) buffer.transcript = entry.transcript;
      return { buffer, selection: entry.selection, playhead: entry.playhead, label: entry.label };
    }

    _bytes(stack) { return stack.reduce((total, entry) => total + entry.bytes, 0); }
    get undoBytes() { return this._bytes(this.undoStack); }
    get redoBytes() { return this._bytes(this.redoStack); }

    _trim() {
      while (this.undoStack.length > this.maxEntries) this.undoStack.shift();
      while (this.undoStack.length + this.redoStack.length > 1 && this.undoBytes + this.redoBytes > this.maxBytes) {
        // Oldest undo first, then the furthest redo.
        if (this.undoStack.length > 1 || !this.redoStack.length) this.undoStack.shift(); else this.redoStack.shift();
      }
      if (this.undoStack.length === 1 && this.undoBytes > this.maxSingleBytes) this.undoStack = [];
    }

    push(snapshot, after) {
      this.undoStack.push(this._entry(snapshot, after));
      this.redoStack = [];
      this._trim();
    }

    undo(currentSnapshot) {
      if (!this.undoStack.length) return null;
      const entry = this.undoStack.pop();
      const restored = this._restore(entry, currentSnapshot.buffer);
      this.redoStack.push(this._entry(currentSnapshot, restored.buffer));
      this._trim();
      return restored;
    }

    redo(currentSnapshot) {
      if (!this.redoStack.length) return null;
      const entry = this.redoStack.pop();
      const restored = this._restore(entry, currentSnapshot.buffer);
      this.undoStack.push(this._entry(currentSnapshot, restored.buffer));
      this._trim();
      return restored;
    }

    // The audio was replaced in place, so redo steps no longer fit it.
    dropRedo() { this.redoStack = []; }

    clear() { this.undoStack = []; this.redoStack = []; }

    get canUndo() { return this.undoStack.length > 0; }
    get canRedo() { return this.redoStack.length > 0; }
  }

  function bufferPatch(before, after) {
    if (before.sampleRate !== after.sampleRate || before.channels.length !== after.channels.length) return null;
    const a = before.channels;
    const b = after.channels;
    const length = a[0].length;
    const shortest = Math.min(length, b[0].length);
    let prefix = shortest;
    for (let c = 0; c < a.length && prefix; c++) { const x = a[c]; const y = b[c]; let i = 0; while (i < prefix && x[i] === y[i]) i++; prefix = i; }
    let suffix = shortest - prefix;
    const shift = b[0].length - length;
    for (let c = 0; c < a.length && suffix; c++) { const x = a[c]; const y = b[c]; let i = 0; while (i < suffix && x[length - 1 - i] === y[length + shift - 1 - i]) i++; suffix = i; }
    const middle = length - prefix - suffix;
    if (middle > length * 0.6) return null;
    return { prefix, suffix, length, middle: a.map((channel) => channel.slice(prefix, prefix + middle)), bytes: middle * a.length * 4 };
  }

  function applyBufferPatch(current, patch) {
    const length = current.channels[0].length;
    return {
      sampleRate: current.sampleRate,
      channels: current.channels.map((channel, index) => {
        const output = new Float32Array(patch.length);
        output.set(channel.subarray(0, patch.prefix), 0);
        output.set(patch.middle[index], patch.prefix);
        if (patch.suffix) output.set(channel.subarray(length - patch.suffix), patch.length - patch.suffix);
        return output;
      }),
    };
  }

  // ------------------------------------------------------------------
  // Channel utilities
  // ------------------------------------------------------------------

  function matchBufferFormat(source, sampleRate, channelCount) {
    assertBufferData(source);
    const channels = source.channels.length === channelCount
      ? source.channels
      : convertClipboardChannels(source, channelCount);
    return source.sampleRate === sampleRate
      ? channels.map((channel) => new Float32Array(channel))
      : channels.map((channel) => resampleChannelLinear(channel, source.sampleRate, sampleRate));
  }

  function toMono(buffer) {
    assertBufferData(buffer);
    const length = bufferLength(buffer);
    const mono = new Float32Array(length);
    const scale = 1 / buffer.channels.length;
    buffer.channels.forEach((channel) => {
      for (let i = 0; i < length; i++) mono[i] += channel[i] * scale;
    });
    return { sampleRate: buffer.sampleRate, channels: [mono] };
  }

  function mixBuffer(buffer, other, time, gainDb) {
    assertBufferData(buffer);
    assertBufferData(other);
    const targetLength = bufferLength(buffer);
    const startFrame = clamp(Math.round(clamp(time, 0, bufferDuration(buffer)) * buffer.sampleRate), 0, targetLength);
    const converted = matchBufferFormat(other, buffer.sampleRate, buffer.channels.length);
    const otherLength = converted[0].length;
    const outputLength = Math.max(targetLength, startFrame + otherLength);
    const gain = dbToGain(Number.isFinite(Number(gainDb)) ? Number(gainDb) : 0);
    const channels = buffer.channels.map((channel, index) => {
      const output = new Float32Array(outputLength);
      output.set(channel, 0);
      const source = converted[index];
      for (let i = 0; i < otherLength; i++) output[startFrame + i] += source[i] * gain;
      return output;
    });
    return {
      buffer: { sampleRate: buffer.sampleRate, channels },
      mixedSelection: { start: startFrame / buffer.sampleRate, end: (startFrame + otherLength) / buffer.sampleRate },
    };
  }

  // ------------------------------------------------------------------
  // Lookahead peak limiter (offline). Gain is computed with lookahead,
  // ramps down before each peak, releases smoothly, and a final clamp
  // guarantees that no sample exceeds the ceiling.
  // ------------------------------------------------------------------

  function limitBuffer(buffer, options) {
    assertBufferData(buffer);
    const opts = options || {};
    const ceiling = dbToGain(clamp(opts.ceilingDb == null ? -1 : opts.ceilingDb, -24, 0));
    const sampleRate = buffer.sampleRate;
    const length = bufferLength(buffer);
    const lookahead = Math.max(1, Math.round(clamp(opts.lookaheadMs == null ? 5 : opts.lookaheadMs, 0.5, 50) / 1000 * sampleRate));
    const releaseSeconds = clamp(opts.releaseMs == null ? 120 : opts.releaseMs, 5, 2000) / 1000;
    const releaseCoef = 1 - Math.exp(-1 / (releaseSeconds * sampleRate));
    const channels = buffer.channels;

    const target = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      let peak = 0;
      for (let c = 0; c < channels.length; c++) {
        const value = Math.abs(channels[c][i]);
        if (value > peak) peak = value;
      }
      target[i] = peak > ceiling ? ceiling / peak : 1;
    }

    // forward-looking minimum over [i, i + lookahead]
    const windowMin = new Float32Array(length);
    const deque = new Int32Array(length);
    let head = 0;
    let tail = 0;
    let next = 0;
    for (let i = 0; i < length; i++) {
      const limit = Math.min(length - 1, i + lookahead);
      while (next <= limit) {
        while (tail > head && target[deque[tail - 1]] >= target[next]) tail--;
        deque[tail++] = next++;
      }
      while (deque[head] < i) head++;
      windowMin[i] = target[deque[head]];
    }

    // average the minimum over the preceding lookahead window: a smooth
    // attack ramp that still reaches the required gain at every peak
    const output = channels.map(() => new Float32Array(length));
    let running = 0;
    let envelope = 1;
    let reduced = 0;
    for (let i = 0; i < length; i++) {
      running += windowMin[i];
      if (i > lookahead) running -= windowMin[i - lookahead - 1];
      const count = Math.min(i + 1, lookahead + 1);
      const smoothed = Math.min(running / count, windowMin[i]);
      envelope = smoothed < envelope ? smoothed : envelope + (Math.min(1, smoothed) - envelope) * releaseCoef;
      if (envelope > smoothed) envelope = smoothed;
      if (envelope < 0.999) reduced++;
      for (let c = 0; c < channels.length; c++) {
        let value = channels[c][i] * envelope;
        if (value > ceiling) value = ceiling;
        else if (value < -ceiling) value = -ceiling;
        output[c][i] = value;
      }
    }
    return { sampleRate, channels: output, reducedFrames: reduced };
  }

  function applyGain(buffer, gainDb) {
    assertBufferData(buffer);
    const gain = dbToGain(gainDb);
    return {
      sampleRate: buffer.sampleRate,
      channels: buffer.channels.map((channel) => {
        const output = new Float32Array(channel.length);
        for (let i = 0; i < channel.length; i++) output[i] = channel[i] * gain;
        return output;
      }),
    };
  }

  // ------------------------------------------------------------------
  // Loudness (ITU-R BS.1770-4 / EBU R128 integrated loudness)
  // ------------------------------------------------------------------

  function biquadFilter(input, b0, b1, b2, a1, a2) {
    const output = new Float32Array(input.length);
    let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
    for (let i = 0; i < input.length; i++) {
      const x = input[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      output[i] = y;
    }
    return output;
  }

  function kWeightingCoefficients(sampleRate) {
    // pre-filter (high shelf)
    const f0 = 1681.974450955533;
    const G = 3.999843853973347;
    const Q = 0.7071752369554196;
    const K = Math.tan(Math.PI * f0 / sampleRate);
    const Vh = Math.pow(10, G / 20);
    const Vb = Math.pow(Vh, 0.4996667741545416);
    const a0 = 1 + K / Q + K * K;
    const shelf = {
      b0: (Vh + Vb * K / Q + K * K) / a0,
      b1: 2 * (K * K - Vh) / a0,
      b2: (Vh - Vb * K / Q + K * K) / a0,
      a1: 2 * (K * K - 1) / a0,
      a2: (1 - K / Q + K * K) / a0,
    };
    // RLB high-pass
    const f1 = 38.13547087602444;
    const Q1 = 0.5003270373238773;
    const K1 = Math.tan(Math.PI * f1 / sampleRate);
    const a01 = 1 + K1 / Q1 + K1 * K1;
    const highPass = {
      b0: 1, b1: -2, b2: 1,
      a1: 2 * (K1 * K1 - 1) / a01,
      a2: (1 - K1 / Q1 + K1 * K1) / a01,
    };
    return { shelf, highPass };
  }

  function measureLoudness(buffer) {
    assertBufferData(buffer);
    const sampleRate = buffer.sampleRate;
    const { shelf, highPass } = kWeightingCoefficients(sampleRate);
    const weighted = buffer.channels.slice(0, 2).map((channel) => {
      const stage = biquadFilter(channel, shelf.b0, shelf.b1, shelf.b2, shelf.a1, shelf.a2);
      return biquadFilter(stage, highPass.b0, highPass.b1, highPass.b2, highPass.a1, highPass.a2);
    });
    const blockSize = Math.round(0.4 * sampleRate);
    const hop = Math.round(0.1 * sampleRate);
    const length = weighted[0].length;
    const blocks = [];
    if (length < blockSize) {
      let sum = 0;
      weighted.forEach((channel) => { let s = 0; for (let i = 0; i < length; i++) s += channel[i] * channel[i]; sum += s / Math.max(1, length); });
      blocks.push(sum);
    } else {
      for (let start = 0; start + blockSize <= length; start += hop) {
        let sum = 0;
        weighted.forEach((channel) => {
          let s = 0;
          for (let i = start; i < start + blockSize; i++) s += channel[i] * channel[i];
          sum += s / blockSize;
        });
        blocks.push(sum);
      }
    }
    const toLufs = (power) => -0.691 + 10 * Math.log10(Math.max(power, 1e-12));
    const absolute = blocks.filter((power) => toLufs(power) > -70);
    if (!absolute.length) return { integrated: -Infinity, peakDb: gainToDb(getPeak(buffer)) };
    const meanAbsolute = absolute.reduce((a, b) => a + b, 0) / absolute.length;
    const relativeGate = toLufs(meanAbsolute) - 10;
    const relative = absolute.filter((power) => toLufs(power) > relativeGate);
    const meanRelative = relative.reduce((a, b) => a + b, 0) / Math.max(1, relative.length);
    return { integrated: toLufs(meanRelative), peakDb: gainToDb(getPeak(buffer)) };
  }

  function loudnessNormalize(buffer, targetLufs, ceilingDb) {
    const measured = measureLoudness(buffer);
    if (!Number.isFinite(measured.integrated)) {
      return { buffer: limitBuffer(buffer, { ceilingDb }), gainDb: 0, measured: measured.integrated };
    }
    const gainDb = clamp(targetLufs - measured.integrated, -30, 30);
    const limited = limitBuffer(applyGain(buffer, gainDb), { ceilingDb });
    return { buffer: limited, gainDb, measured: measured.integrated };
  }

  // ------------------------------------------------------------------
  // FFT, tempo and key detection
  // ------------------------------------------------------------------

  function fftInPlace(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const angle = -2 * Math.PI / size;
      const wr = Math.cos(angle);
      const wi = Math.sin(angle);
      for (let start = 0; start < n; start += size) {
        let cr = 1; let ci = 0;
        for (let k = 0; k < half; k++) {
          const a = start + k;
          const b = a + half;
          const tr = re[b] * cr - im[b] * ci;
          const ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
          const ncr = cr * wr - ci * wi;
          ci = cr * wi + ci * wr;
          cr = ncr;
        }
      }
    }
  }

  function magnitudeSpectrum(samples, offset, size, window) {
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      const value = samples[offset + i] || 0;
      re[i] = value * (window ? window[i] : 1);
    }
    fftInPlace(re, im);
    const magnitudes = new Float32Array(size / 2);
    for (let i = 0; i < size / 2; i++) magnitudes[i] = Math.hypot(re[i], im[i]);
    return magnitudes;
  }

  function hannWindow(size) {
    const window = new Float32Array(size);
    for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1));
    return window;
  }

  function analysisExcerpt(buffer, targetRate, maxSeconds) {
    assertBufferData(buffer);
    const factor = Math.max(1, Math.floor(buffer.sampleRate / targetRate));
    const rate = buffer.sampleRate / factor;
    const length = bufferLength(buffer);
    const maxFrames = Math.round(maxSeconds * buffer.sampleRate);
    const start = length > maxFrames ? Math.floor((length - maxFrames) / 2) : 0;
    const end = Math.min(length, start + maxFrames);
    const outLength = Math.floor((end - start) / factor);
    const output = new Float32Array(outLength);
    const scale = 1 / (factor * buffer.channels.length);
    for (let i = 0; i < outLength; i++) {
      let sum = 0;
      const base = start + i * factor;
      for (let c = 0; c < buffer.channels.length; c++) {
        const channel = buffer.channels[c];
        for (let k = 0; k < factor; k++) sum += channel[base + k];
      }
      output[i] = sum * scale;
    }
    return { samples: output, sampleRate: rate };
  }

  // Both accept a buffer, or an excerpt made by analysisExcerpt() elsewhere.
  function detectTempo(buffer) {
    const { samples, sampleRate } = buffer.samples ? buffer : analysisExcerpt(buffer, 11025, 60);
    const frameSize = 1024;
    const hop = 128;
    const frameRate = sampleRate / hop;
    if (samples.length < frameSize * 8) return null;
    const window = hannWindow(frameSize);
    const frames = Math.floor((samples.length - frameSize) / hop);
    const flux = new Float32Array(frames);
    let previous = null;
    for (let f = 0; f < frames; f++) {
      const spectrum = magnitudeSpectrum(samples, f * hop, frameSize, window);
      for (let i = 0; i < spectrum.length; i++) spectrum[i] = Math.log1p(100 * spectrum[i]);
      if (previous) {
        let sum = 0;
        for (let i = 1; i < spectrum.length; i++) {
          const diff = spectrum[i] - previous[i];
          if (diff > 0) sum += diff;
        }
        flux[f] = sum;
      }
      previous = spectrum;
    }
    // remove the local mean so steady energy does not dominate
    const envelope = new Float32Array(frames);
    const radius = Math.round(frameRate * 0.2);
    let running = 0;
    for (let i = 0; i < frames; i++) {
      running += flux[i];
      if (i > 2 * radius) running -= flux[i - 2 * radius - 1];
      const centre = i - radius;
      if (centre >= 0) envelope[centre] = Math.max(0, flux[centre] - running / Math.min(i + 1, 2 * radius + 1));
    }
    const minLag = Math.floor(frameRate * 60 / 200);
    const maxLag = Math.ceil(frameRate * 60 / 60);
    let bestLag = 0;
    let bestScore = 0;
    const scores = new Float32Array(maxLag + 2);
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = lag; i < frames; i++) sum += envelope[i] * envelope[i - lag];
      const bpm = 60 * frameRate / lag;
      const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
      scores[lag] = sum;
      if (sum * prior > bestScore) { bestScore = sum * prior; bestLag = lag; }
    }
    if (!bestLag || bestScore <= 0) return null;
    let lag = bestLag;
    if (bestLag > minLag && bestLag < maxLag) {
      const a = scores[bestLag - 1]; const b = scores[bestLag]; const c = scores[bestLag + 1];
      const denominator = a - 2 * b + c;
      if (denominator !== 0) lag = bestLag + clamp(0.5 * (a - c) / denominator, -0.5, 0.5);
    }
    const bpm = 60 * frameRate / lag;
    return Math.round(bpm * 10) / 10;
  }

  const PITCH_CLASSES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

  function correlation(a, b) {
    const n = a.length;
    const meanA = a.reduce((s, v) => s + v, 0) / n;
    const meanB = b.reduce((s, v) => s + v, 0) / n;
    let num = 0; let da = 0; let db = 0;
    for (let i = 0; i < n; i++) {
      num += (a[i] - meanA) * (b[i] - meanB);
      da += (a[i] - meanA) * (a[i] - meanA);
      db += (b[i] - meanB) * (b[i] - meanB);
    }
    return da && db ? num / Math.sqrt(da * db) : 0;
  }

  function detectKey(buffer) {
    const { samples, sampleRate } = buffer.samples ? buffer : analysisExcerpt(buffer, 11025, 90);
    const size = 8192;
    if (samples.length < size) return null;
    const window = hannWindow(size);
    const chroma = new Float64Array(12);
    const hop = size / 2;
    const minBin = Math.ceil(55 * size / sampleRate);
    const maxBin = Math.min(size / 2 - 1, Math.floor(2000 * size / sampleRate));
    const binClass = new Int8Array(size / 2).fill(-1);
    for (let bin = minBin; bin <= maxBin; bin++) {
      const frequency = bin * sampleRate / size;
      const midi = 69 + 12 * Math.log2(frequency / 440);
      binClass[bin] = ((Math.round(midi) % 12) + 12) % 12;
    }
    for (let offset = 0; offset + size <= samples.length; offset += hop) {
      const spectrum = magnitudeSpectrum(samples, offset, size, window);
      for (let bin = minBin; bin <= maxBin; bin++) chroma[binClass[bin]] += spectrum[bin] * spectrum[bin];
    }
    const total = chroma.reduce((s, v) => s + v, 0);
    if (!(total > 1e-9)) return null;
    let best = { score: -Infinity };
    for (let tonic = 0; tonic < 12; tonic++) {
      const rotated = Array.from({ length: 12 }, (_, i) => chroma[(i + tonic) % 12]);
      const major = correlation(rotated, MAJOR_PROFILE);
      const minor = correlation(rotated, MINOR_PROFILE);
      if (major > best.score) best = { score: major, tonic, mode: 'major' };
      if (minor > best.score) best = { score: minor, tonic, mode: 'minor' };
    }
    return { tonic: PITCH_CLASSES[best.tonic], mode: best.mode, name: `${PITCH_CLASSES[best.tonic]} ${best.mode}`, confidence: Math.round(best.score * 100) / 100 };
  }

  // ------------------------------------------------------------------
  // Shareable preset links
  // ------------------------------------------------------------------

  const PRESET_LINK_VERSION = 1;
  const EQ_TYPES = ['bell', 'lowshelf', 'highshelf', 'lowcut', 'highcut'];

  function sanitizeEffectValues(effects) {
    const output = {};
    if (!effects || typeof effects !== 'object') return output;
    Object.keys(effects).slice(0, 64).forEach((key) => {
      if (!/^[a-zA-Z][a-zA-Z0-9]{0,31}$/.test(key)) return;
      const value = effects[key];
      if (typeof value === 'number' && Number.isFinite(value)) output[key] = value;
      else if (typeof value === 'boolean') output[key] = value;
      else if (key === 'advancedEq' && Array.isArray(value)) {
        output.advancedEq = value.slice(0, 5).map((band, index) => ({
          id: `eq-${index + 1}`,
          enabled: Boolean(band && band.enabled),
          type: band && EQ_TYPES.includes(band.type) ? band.type : 'bell',
          frequency: clamp(band && band.frequency, 20, 20000),
          gain: clamp(band && band.gain, -18, 18),
          q: clamp(band && band.q, 0.1, 18),
        }));
      }
    });
    return output;
  }

  function base64UrlEncode(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlDecode(value) {
    const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  function encodePresetLink(name, effects) {
    const payload = { v: PRESET_LINK_VERSION, n: String(name || 'Shared preset').trim().slice(0, 48) || 'Shared preset', e: sanitizeEffectValues(effects) };
    return base64UrlEncode(JSON.stringify(payload));
  }

  function decodePresetLink(value) {
    if (!value || typeof value !== 'string' || value.length > 6000 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
    try {
      const payload = JSON.parse(base64UrlDecode(value));
      if (!payload || payload.v !== PRESET_LINK_VERSION || typeof payload.e !== 'object') return null;
      const name = String(payload.n || 'Shared preset').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 48) || 'Shared preset';
      return { name, effects: sanitizeEffectValues(payload.e) };
    } catch (error) {
      return null;
    }
  }

  // A file with presets and, from the studio, effect chains, to keep or to take
  // to another device. What comes in is cleaned like a shared link.
  function serializePresetFile(presets, chains) {
    return JSON.stringify({ app: 'audio-editor-presets', version: PRESET_SCHEMA_VERSION, presets: (presets || []).map(({ name, effects }) => ({ name, effects: sanitizeEffectValues(effects) })), chains: chains || [] }, null, 2);
  }
  // Returns { presets, chains }, or null when it is not one of these files.
  function parsePresetFile(text) {
    let data; try { data = JSON.parse(text); } catch (error) { return null; }
    if (!data || data.app !== 'audio-editor-presets' || data.version !== PRESET_SCHEMA_VERSION) return null;
    const label = (value) => String(typeof value === 'string' ? value : '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 48);
    const list = (value) => (Array.isArray(value) ? value : []).filter((item) => item && typeof item === 'object' && label(item.name)).slice(0, 500);
    const fxOf = (value) => (Array.isArray(value) ? value : []).filter((fx) => fx && /^[a-z]{1,24}$/i.test(fx.type) && fx.params && typeof fx.params === 'object').slice(0, 32).map((fx) => ({ type: fx.type, enabled: fx.enabled !== false, params: fx.params }));
    return {
      presets: list(data.presets).filter((item) => item.effects && typeof item.effects === 'object').map((item) => createPresetRecord(label(item.name), sanitizeEffectValues(item.effects))),
      chains: list(data.chains).map((item) => ({ name: label(item.name), fx: fxOf(item.fx) })).filter((item) => item.fx.length),
    };
  }
  // Adds to a list without repeating what is there and without two equal names.
  function mergeNamed(own, added, content) {
    const all = own.slice(); let count = 0;
    added.forEach((item) => {
      if (all.some((other) => other.name === item.name && JSON.stringify(content(other)) === JSON.stringify(content(item)))) return;
      let { name } = item; for (let n = 2; all.some((other) => other.name === name); n++) { const end = ` (${n})`; name = item.name.slice(0, 48 - end.length) + end; }
      all.push({ ...item, name }); count += 1;
    });
    return { all, count };
  }

  // ------------------------------------------------------------------
  // Metadata tags (title, artist, album, cover…) for exported files
  // ------------------------------------------------------------------

  const METADATA_TEXT_FIELDS = ['title', 'artist', 'album', 'albumArtist', 'genre', 'comment'];
  const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

  function normalizeMetadata(input) {
    const source = input && typeof input === 'object' ? input : {};
    const output = {};
    METADATA_TEXT_FIELDS.forEach((key) => {
      const limit = key === 'comment' ? 1000 : 200;
      const value = String(source[key] == null ? '' : source[key]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, limit);
      if (value) output[key] = value;
    });
    const year = String(source.year == null ? '' : source.year).trim();
    if (/^\d{4}$/.test(year)) output.year = year;
    const track = Number.parseInt(source.trackNumber, 10);
    if (Number.isInteger(track) && track > 0 && track < 1000) output.trackNumber = track;
    const cover = source.cover;
    if (cover && cover.data instanceof Uint8Array && cover.data.length && cover.data.length <= 5 * 1024 * 1024 && COVER_TYPES.includes(cover.mimeType)) {
      output.cover = { data: cover.data, mimeType: cover.mimeType };
    }
    return output;
  }

  function hasMetadata(metadata) {
    return Object.keys(normalizeMetadata(metadata)).length > 0;
  }

  function concatBytes(parts) {
    const length = parts.reduce((total, part) => total + part.length, 0);
    const output = new Uint8Array(length);
    let offset = 0;
    parts.forEach((part) => { output.set(part, offset); offset += part.length; });
    return output;
  }

  function utf16WithBom(text) {
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes[0] = 0xff; bytes[1] = 0xfe;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      bytes[2 + i * 2] = code & 0xff;
      bytes[3 + i * 2] = code >> 8;
    }
    return bytes;
  }

  function latin1(text) {
    return Uint8Array.from(String(text), (char) => char.charCodeAt(0) & 0xff);
  }

  function id3Frame(id, body) {
    const header = new Uint8Array(10);
    for (let i = 0; i < 4; i++) header[i] = id.charCodeAt(i);
    const size = body.length;
    header[4] = (size >>> 24) & 0xff; header[5] = (size >>> 16) & 0xff; header[6] = (size >>> 8) & 0xff; header[7] = size & 0xff;
    return concatBytes([header, body]);
  }

  function id3TextFrame(id, text) {
    return id3Frame(id, concatBytes([Uint8Array.of(1), utf16WithBom(text)]));
  }

  // ID3v2.3 with UTF-16 text, so accents and other scripts survive.
  function buildId3v2Tag(input) {
    const meta = normalizeMetadata(input);
    const frames = [];
    if (meta.title) frames.push(id3TextFrame('TIT2', meta.title));
    if (meta.artist) frames.push(id3TextFrame('TPE1', meta.artist));
    if (meta.album) frames.push(id3TextFrame('TALB', meta.album));
    if (meta.albumArtist) frames.push(id3TextFrame('TPE2', meta.albumArtist));
    if (meta.year) frames.push(id3TextFrame('TYER', meta.year));
    if (meta.genre) frames.push(id3TextFrame('TCON', meta.genre));
    if (meta.trackNumber) frames.push(id3TextFrame('TRCK', String(meta.trackNumber)));
    if (meta.comment) frames.push(id3Frame('COMM', concatBytes([Uint8Array.of(1), latin1('eng'), utf16WithBom(''), Uint8Array.of(0, 0), utf16WithBom(meta.comment)])));
    if (meta.cover) frames.push(id3Frame('APIC', concatBytes([Uint8Array.of(0), latin1(meta.cover.mimeType), Uint8Array.of(0, 3, 0), meta.cover.data])));
    if (!frames.length) return new Uint8Array(0);
    const body = concatBytes(frames);
    const size = body.length;
    const header = Uint8Array.of(0x49, 0x44, 0x33, 3, 0, 0, (size >>> 21) & 0x7f, (size >>> 14) & 0x7f, (size >>> 7) & 0x7f, size & 0x7f);
    return concatBytes([header, body]);
  }

  function riffChunk(id, body) {
    const header = new Uint8Array(8);
    for (let i = 0; i < 4; i++) header[i] = id.charCodeAt(i);
    new DataView(header.buffer).setUint32(4, body.length, true);
    return concatBytes(body.length % 2 ? [header, body, new Uint8Array(1)] : [header, body]);
  }

  function buildWavInfoChunk(input) {
    const meta = normalizeMetadata(input);
    const encoder = new TextEncoder();
    const entries = [['INAM', meta.title], ['IART', meta.artist], ['IPRD', meta.album], ['ICRD', meta.year], ['IGNR', meta.genre], ['ITRK', meta.trackNumber && String(meta.trackNumber)], ['ICMT', meta.comment]]
      .filter(([, value]) => value);
    if (!entries.length) return new Uint8Array(0);
    const subchunks = entries.map(([id, value]) => riffChunk(id, concatBytes([encoder.encode(value), Uint8Array.of(0)])));
    return riffChunk('LIST', concatBytes([latin1('INFO'), ...subchunks]));
  }

  // Appends a LIST/INFO chunk and an "id3 " chunk (which also carries the
  // cover) to a WAV file and updates the RIFF size.
  function wavMetadataChunks(input) {
    if (!hasMetadata(input)) return [];
    const id3 = buildId3v2Tag(input);
    return [buildWavInfoChunk(input), id3.length ? riffChunk('id3 ', id3) : new Uint8Array(0)];
  }

  function addWavMetadata(wavBytes, input) {
    const bytes = wavBytes instanceof Uint8Array ? wavBytes : new Uint8Array(wavBytes);
    if (!hasMetadata(input)) return bytes;
    const output = concatBytes([bytes, ...wavMetadataChunks(input)]);
    new DataView(output.buffer).setUint32(4, output.length - 8, true);
    return output;
  }

  // Shape expected by Mediabunny's Output.setMetadataTags (FLAC, M4A, MP4).
  function toMediabunnyTags(input) {
    const meta = normalizeMetadata(input);
    const tags = {};
    METADATA_TEXT_FIELDS.forEach((key) => { if (meta[key]) tags[key] = meta[key]; });
    if (meta.year) tags.date = new Date(Date.UTC(Number(meta.year), 0, 1));
    if (meta.trackNumber) tags.trackNumber = meta.trackNumber;
    if (meta.cover) tags.images = [{ data: meta.cover.data, mimeType: meta.cover.mimeType, kind: 'coverFront' }];
    return tags;
  }

  // Normalises tags read by Mediabunny's Input.getMetadataTags.
  function fromMediabunnyTags(tags) {
    if (!tags || typeof tags !== 'object') return {};
    const date = tags.date instanceof Date && !Number.isNaN(tags.date.getTime()) ? String(tags.date.getUTCFullYear()) : '';
    const image = Array.isArray(tags.images) ? (tags.images.find((item) => item && item.kind === 'coverFront') || tags.images[0]) : null;
    return normalizeMetadata({
      title: tags.title, artist: tags.artist, album: tags.album, albumArtist: tags.albumArtist,
      genre: tags.genre, comment: tags.comment || tags.description, year: date, trackNumber: tags.trackNumber,
      cover: image && image.data ? { data: image.data, mimeType: image.mimeType } : null,
    });
  }

  return {
    PRESET_SCHEMA_VERSION,
    AudioHistory,
    addWavMetadata,
    analysisExcerpt,
    analyzeSilence,
    applyBufferPatch,
    bufferPatch,
    buildId3v2Tag,
    buildWavInfoChunk,
    fromMediabunnyTags,
    hasMetadata,
    normalizeMetadata,
    toMediabunnyTags,
    wavMetadataChunks,
    applyGain,
    decodePresetLink,
    detectKey,
    detectTempo,
    encodePresetLink,
    fftInPlace,
    limitBuffer,
    loudnessNormalize,
    measureLoudness,
    mixBuffer,
    sanitizeEffectValues,
    toMono,
    assertBufferData,
    bufferByteLength,
    bufferDuration,
    bufferLength,
    buildExportFilename,
    clamp,
    cloneBufferData,
    copyRange,
    createPresetRecord,
    dbToGain,
    defaultEditedFilename,
    deleteRange,
    deleteRanges,
    softenSeams,
    detectAudioFormat,
    fadeBuffer,
    formatFileSize,
    gainToDb,
    getPeak,
    isVideoFile,
    normalizeBuffer,
    normalizeSelection,
    parsePresetCollection,
    pasteBuffer,
    protectiveGainDb,
    removeSilence,
    reverseBuffer,
    sanitizeBaseName,
    selectionToFrames,
    serializePresetCollection,
    serializePresetFile,
    parsePresetFile,
    mergeNamed,
    timeToX,
    trimBuffer,
    validateExportSettings,
    xToTime,
  };
});


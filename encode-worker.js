'use strict';

// Encodes exports and analyses audio away from the page. The page sends the
// audio one block at a time and waits for 'ready' before the next, so there is
// never a second full copy of the song unless loudness matching needs it.
importScripts('audio-editor-core.js?v=20261230-4', 'export-engine.js?v=20261230-21');

const Core = self.AudioEditorCore;
const Export = self.AudioEditorExport;
let job = null;

function peakOf(blocks, peak) {
  blocks.forEach((block) => { for (let i = 0; i < block.length; i++) { const value = Math.abs(block[i]); if (value > peak) peak = value; } });
  return peak;
}

function start(options) {
  if (options.format === 'mp3') importScripts(options.lameUrl);
  job = { options, peak: 0, position: 0, stream: null, whole: null };
  if (options.loudness) job.whole = Array.from({ length: options.channels }, () => new Float32Array(options.frames));
  else job.stream = Export.createStream(options);
  self.postMessage({ type: 'ready' });
}

function block(blocks) {
  if (job.whole) blocks.forEach((data, channel) => job.whole[channel].set(data, job.position));
  else { job.peak = peakOf(blocks, job.peak); job.stream.push(blocks); }
  job.position += blocks[0].length;
  self.postMessage({ type: 'ready' });
}

function end() {
  const { options } = job;
  let info = null;
  if (job.whole) {
    const source = { sampleRate: options.sampleRate, channels: job.whole };
    const result = Core.loudnessNormalize(source, options.loudness, -1);
    job.whole = null;
    source.channels = null;
    info = { target: options.loudness, measured: result.measured, gainDb: result.gainDb };
    const channels = result.buffer.channels;
    job.peak = peakOf(channels, 0);
    if (options.format === 'raw') {
      self.postMessage({ type: 'done', channels, sampleRate: options.sampleRate, info, peak: job.peak }, channels.map((channel) => channel.buffer));
      return;
    }
    job.stream = Export.createStream(options);
    const size = 1152 * 256;
    for (let from = 0; from < channels[0].length; from += size) {
      job.stream.push(channels.map((channel) => channel.subarray(from, from + size)));
      self.postMessage({ type: 'progress', value: 0.6 + 0.37 * from / channels[0].length, message: options.label });
    }
  }
  self.postMessage({ type: 'done', blob: job.stream.finish(), info, peak: job.peak });
}

self.onmessage = ({ data }) => {
  try {
    if (data.type === 'start') start(data.options);
    else if (data.type === 'block') block(data.blocks);
    else if (data.type === 'end') end();
    else if (data.type === 'analyse') {
      self.postMessage({ type: 'analysis', id: data.id, tempo: Core.detectTempo(data.tempo), key: Core.detectKey(data.key) });
    }
  } catch (error) {
    self.postMessage({ type: 'error', id: data.id, message: error && error.message ? error.message : 'The encoder stopped.' });
  }
};

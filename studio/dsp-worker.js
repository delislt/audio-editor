'use strict';

// Work that would freeze the page: pitch and time changes, resampling for
// export, silence search, tempo and key. One job at a time, in order.
importScripts('../audio-editor-core.js?v=20261230-4', 'dsp.js?v=20261230-37');

const { StudioDsp: Dsp, AudioEditorCore: Core } = self;
const buffers = (channels) => channels.map((channel) => channel.buffer);

const JOBS = {
  process({ channels, options }, progress) { const result = Dsp.process(channels, options, progress); return [{ channels: result }, buffers(result)]; },
  resample({ channels, ratio, length }) { const result = channels.map((channel) => Dsp.resample(channel, ratio, length)); return [{ channels: result }, buffers(result)]; },
  spectrum({ pieces, per, sampleRate }) { const result = Dsp.spectrum(pieces, per, sampleRate); return [result, [result.buffer]]; },
  silence({ channels, sampleRate, options }) { const { intervals } = Core.analyzeSilence({ sampleRate, channels }, options); return [{ intervals }]; },
  music({ excerpt }) { return [{ tempo: Core.detectTempo(excerpt), key: Core.detectKey(excerpt) }]; },
};

self.onmessage = ({ data }) => {
  try {
    const [result, transfer] = JOBS[data.type](data, (value) => self.postMessage({ id: data.id, progress: value }));
    self.postMessage({ id: data.id, result }, transfer || []);
  } catch (error) {
    self.postMessage({ id: data.id, error: error instanceof RangeError ? 'This device ran out of memory for this step.' : error.message });
  }
};

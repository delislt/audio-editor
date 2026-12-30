'use strict';

// Changes the sample rate away from the page, for the AI tools. The browser's
// own way joins samples with straight lines, which dulls the highs and leaves
// mirror sounds that a model would take for real ones.
importScripts('ai-dsp.js?v=4');
self.onmessage = ({ data: { channels, ratio, length } }) => {
  const result = channels.map((channel) => self.AudioEditorDsp.resample(channel, ratio, length));
  self.postMessage(result, result.map((channel) => channel.buffer));
};

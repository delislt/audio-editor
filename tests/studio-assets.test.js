'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const M = require('../studio/model.js');
const Dsp = require('../studio/dsp.js');

const S = M.RATE;
// The bank with a worker that finishes only when told to.
function studio() {
  const jobs = [];
  class Worker { constructor() { this.ended = false; } postMessage(message) { jobs.push({ message, worker: this, finish: () => this.onmessage({ data: { id: message.id, result: { channels: message.channels } } }) }); } terminate() { this.ended = true; } }
  const window = { StudioModel: M, StudioDsp: Dsp };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'studio', 'assets.js'), 'utf8'), { window, document: { currentScript: { src: 'https://site.test/studio/assets.js' } }, Worker, URL, setTimeout: (run, ms) => { const timer = setTimeout(run, ms); timer.unref(); return timer; }, clearTimeout, Map, Promise, Error });
  const buffer = (length) => ({ length, sampleRate: S, numberOfChannels: 1, duration: length / S, data: new Float32Array(length), getChannelData() { return this.data; }, copyToChannel(data) { this.data = data; } });
  const bank = new window.StudioAssets.AssetBank({ context: () => ({ createBuffer: (channels, length) => buffer(length) }), limit: () => 1e9, onChange() {} });
  bank.add('song', buffer(S * 4));
  const clip = M.createClip({ id: 'song', name: 'song', frames: S * 4, channels: 1 }, 0);
  return { bank, clip, jobs };
}
const rest = () => new Promise((resolve) => setTimeout(resolve, 5));

test('moving the pitch slider works out only the last value, never a queue', async () => {
  const { bank, clip, jobs } = studio();
  for (const pitch of [1, 2, 3, 4, 5]) { clip.pitch = pitch; bank.tune(clip).catch(() => {}); await rest(); }
  const alive = jobs.filter((job) => !job.worker.ended);
  assert.deepEqual(alive.map((job) => job.message.options.semitones), [5]);
  assert.equal(bank.playable(clip), null);
  const done = bank.tune(clip); alive[0].finish(); await done;
  assert.ok(bank.playable(clip));
});

test('a clip that is still being worked out sounds through the nearest version', async () => {
  const { bank, clip, jobs } = studio();
  clip.pitch = 3; clip.fineTune = 50;
  assert.equal(bank.nearly(clip).missing, 3.5);
  Object.assign(clip, { pitch: 0, fineTune: 0, reverse: true });
  assert.equal(bank.nearly(clip), null, 'a reversed clip has nothing close yet');
  const done = bank.tune(clip); await rest(); jobs[0].finish(); await done;
  clip.pitch = -2;
  assert.equal(bank.nearly(clip).missing, -2);
});

test('a stretched clip sounds at once: the file at the new pace, with its pitch put back', async () => {
  const { bank, clip, jobs } = studio();
  M.setTiming(clip, { stretch: 2 });
  const live = bank.nearly(clip); assert.equal(live.rate, 0.5); assert.equal(live.missing, 12, 'half the pace is an octave down');
  M.setTiming(clip, { speed: 2 }); assert.equal(bank.nearly(clip).rate, 1); assert.equal(bank.nearly(clip).missing, 12, 'speed moves the pitch on purpose');
  M.setTiming(clip, { speed: 1 }); clip.reverse = true; const done = bank.tune(clip); await rest(); jobs[0].finish(); await done;
  M.setTiming(clip, { stretch: 1 }); assert.equal(bank.nearly(clip).rate, 2); assert.equal(bank.nearly(clip).missing, -12);
});

test('an export never waits for work that playback may drop', async () => {
  const { bank, clip, jobs } = studio();
  clip.pitch = 2; bank.tune(clip).catch(() => {}); await rest();
  const ready = bank.prepare(clip); await rest();
  clip.pitch = 4; bank.tune(clip).catch(() => {}); await rest();
  jobs[1].finish();
  await ready;
});

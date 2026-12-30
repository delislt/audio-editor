'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Dsp = require('../studio/dsp.js');
const Zip = require('../studio/zip.js');

const RATE = 48000;
const sine = (hz, seconds, level = 0.5) => Float32Array.from({ length: Math.round(RATE * seconds) }, (_, i) => level * Math.sin(2 * Math.PI * hz * i / RATE));
// Strength of one frequency, from the middle of the signal.
function level(signal, hz, rate = RATE) {
  const from = Math.floor(signal.length * 0.2); const to = Math.floor(signal.length * 0.8);
  let re = 0; let im = 0; let sum = 0;
  for (let i = from; i < to; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i - from) / (to - from)); re += w * signal[i] * Math.cos(2 * Math.PI * hz * i / rate); im += w * signal[i] * Math.sin(2 * Math.PI * hz * i / rate); sum += w; }
  return 2 * Math.hypot(re, im) / sum;
}

test('peaks hold the extremes at every level', () => {
  const signal = sine(100, 3);
  signal[70000] = 0.99; signal[90001] = -0.98;
  const levels = Dsp.peaks([signal]);
  assert.equal(levels.length, 4);
  levels.forEach((data) => { assert.ok(Math.max(...data) >= 125); assert.ok(Math.min(...data) <= -124); });
  assert.equal(levels[0].length / 2, Math.ceil(signal.length / 256));
});

test('resampling keeps level and pitch, and does not fold high notes back', () => {
  const to44 = Dsp.resample(sine(1000, 1), 44100 / 48000);
  assert.equal(to44.length, 44100);
  assert.ok(Math.abs(level(to44, 1000, 44100) - 0.5) < 0.001);
  assert.ok(level(Dsp.resample(sine(10000, 1), 44100 / 48000), 10000, 44100) > 0.49);
  // 23 kHz does not exist at 32 kHz: it must vanish, not come back as 9 kHz.
  assert.ok(level(Dsp.resample(sine(23000, 1), 32000 / 48000), 9000, 32000) < 0.001);
  assert.equal(Dsp.resample(sine(100, 0.1), 1, 100).length, 100);
});

test('stretching changes the length and not the pitch', () => {
  [0.5, 0.8, 1.25, 2].forEach((factor) => {
    const [out] = Dsp.stretch([sine(440, 2)], factor, RATE);
    assert.equal(out.length, Math.round(2 * RATE * factor));
    assert.ok(level(out, 440) > 0.45, `${factor}: ${level(out, 440)}`);
    assert.ok(Dsp.peakOf([out]) < 0.62);
  });
});

test('a stretched click lands where it should', () => {
  const input = new Float32Array(2 * RATE); input[RATE] = 1;
  const [out] = Dsp.stretch([input], 1.5, RATE);
  let best = 0; out.forEach((value, i) => { if (Math.abs(value) > Math.abs(out[best])) best = i; });
  assert.ok(Math.abs(best - 1.5 * RATE) < RATE * 0.03, `${best / RATE}`);
});

test('pitch moves the note and keeps the length; both channels stay equal', () => {
  const tone = sine(440, 1.5);
  const [left, right] = Dsp.process([tone, tone.slice()], { semitones: 12, stretch: 1, sampleRate: RATE });
  assert.equal(left.length, tone.length);
  assert.ok(level(left, 880) > 0.45);
  assert.ok(level(left, 440) < 0.02);
  assert.deepEqual(left, right);
  const [back] = Dsp.process([tone], { reverse: true, sampleRate: RATE });
  assert.equal(back[0], tone[tone.length - 1]);
  assert.equal(tone[1], sine(440, 1.5)[1], 'the source is untouched');
});

test('ZIP files open again, byte by byte, and damaged ones are refused', async () => {
  const bytes = new Uint8Array(100000).map((_, i) => i * 7);
  const zip = await Zip.create([{ name: 'project.json', blob: new Blob(['{"a":1}']) }, { name: 'audio/canção.wav', blob: new Blob([bytes]) }]);
  const files = await Zip.open(zip);
  assert.deepEqual([...files.keys()], ['project.json', 'audio/canção.wav']);
  assert.equal(await files.get('project.json').text(), '{"a":1}');
  assert.deepEqual(new Uint8Array(await files.get('audio/canção.wav').arrayBuffer()), bytes);
  assert.equal(await Zip.crcOf(new Blob(['123456789'])), 0xcbf43926);
  await assert.rejects(Zip.open(new Blob(['not a zip'])), /damaged/);
  await assert.rejects(Zip.open(zip.slice(0, 5000)), /damaged/);
});

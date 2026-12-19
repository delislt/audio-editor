'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../audio-editor-core.js');

function sine(frequency, seconds, amplitude, sampleRate = 44100, channels = 2) {
  const length = Math.round(seconds * sampleRate);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++) data[i] = amplitude * Math.sin(2 * Math.PI * frequency * i / sampleRate);
  return { sampleRate, channels: Array.from({ length: channels }, () => new Float32Array(data)) };
}

test('limiter keeps every sample under the ceiling without touching quiet audio', () => {
  const loud = sine(60, 1, 3.5, 44100);
  const limited = core.limitBuffer(loud, { ceilingDb: -1 });
  const ceiling = core.dbToGain(-1);
  assert.ok(core.getPeak(limited) <= ceiling + 1e-6);
  assert.ok(core.getPeak(limited) > ceiling * 0.95, 'limiter should use the available headroom');
  const quiet = sine(440, 0.5, 0.25, 44100);
  const untouched = core.limitBuffer(quiet, { ceilingDb: -1 });
  assert.equal(untouched.reducedFrames, 0);
  assert.ok(Math.abs(untouched.channels[0][1234] - quiet.channels[0][1234]) < 1e-6);
  assert.ok(Math.abs(loud.channels[0][100] - 3.5 * Math.sin(2 * Math.PI * 60 * 100 / 44100)) < 1e-6, 'input is not mutated');
});

test('limiter gain moves smoothly instead of hard clipping a bass wave', () => {
  const loud = sine(50, 1, 4, 44100, 1);
  const limited = core.limitBuffer(loud, { ceilingDb: -1, releaseMs: 200 });
  const ratio = limited.channels[0].map((value, i) => (Math.abs(loud.channels[0][i]) > 0.5 ? value / loud.channels[0][i] : NaN)).filter(Number.isFinite);
  let maxStep = 0;
  for (let i = 1; i < ratio.length; i++) maxStep = Math.max(maxStep, Math.abs(ratio[i] - ratio[i - 1]));
  assert.ok(maxStep < 0.02, `gain changes too abruptly (${maxStep})`);
});

test('integrated loudness follows BS.1770 for a stereo 1 kHz tone', () => {
  const tone = sine(997, 5, 0.1, 48000);
  const { integrated } = core.measureLoudness(tone);
  assert.ok(Math.abs(integrated - -20) < 0.3, `expected about -20 LUFS, got ${integrated}`);
  const normalized = core.loudnessNormalize(sine(997, 5, 0.03, 48000), -14, -1);
  const after = core.measureLoudness(normalized.buffer).integrated;
  assert.ok(Math.abs(after - -14) < 0.5, `expected about -14 LUFS, got ${after}`);
  assert.ok(core.getPeak(normalized.buffer) <= core.dbToGain(-1) + 1e-6);
});

test('mono conversion averages channels and mixing overlays at a time offset', () => {
  const stereo = { sampleRate: 4, channels: [Float32Array.from([1, 1, 1, 1]), Float32Array.from([0, 0, 1, -1])] };
  assert.deepEqual(Array.from(core.toMono(stereo).channels[0]), [0.5, 0.5, 1, 0]);
  const base = { sampleRate: 4, channels: [new Float32Array(4), new Float32Array(4)] };
  const other = { sampleRate: 4, channels: [Float32Array.from([1, 1, 1])] };
  const mixed = core.mixBuffer(base, other, 0.5, 0);
  assert.deepEqual(Array.from(mixed.buffer.channels[1]), [0, 0, 1, 1, 1]);
  assert.deepEqual(mixed.mixedSelection, { start: 0.5, end: 1.25 });
  assert.deepEqual(Array.from(base.channels[0]), [0, 0, 0, 0]);
});

test('tempo detection finds the beat of a click track', () => {
  [90, 128].forEach((bpm) => {
    const sampleRate = 22050;
    const seconds = 20;
    const data = new Float32Array(sampleRate * seconds);
    const interval = sampleRate * 60 / bpm;
    for (let beat = 0; beat * interval < data.length; beat++) {
      const start = Math.round(beat * interval);
      for (let i = 0; i < 400 && start + i < data.length; i++) data[start + i] = Math.sin(i * 0.9) * Math.exp(-i / 80);
    }
    const detected = core.detectTempo({ sampleRate, channels: [data] });
    assert.ok(Math.abs(detected - bpm) < 1.5, `expected ${bpm} BPM, got ${detected}`);
  });
});

test('key detection recognises a major and a minor progression', () => {
  const sampleRate = 22050;
  const note = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
  function progression(chords) {
    const chordSeconds = 1.5;
    const data = new Float32Array(Math.round(sampleRate * chordSeconds * chords.length * 2));
    for (let rep = 0; rep < 2; rep++) {
      chords.forEach((chord, index) => {
        const offset = Math.round(sampleRate * chordSeconds * (rep * chords.length + index));
        for (let i = 0; i < sampleRate * chordSeconds; i++) {
          let value = 0;
          chord.forEach((midi, voice) => { value += (voice === 0 ? 0.3 : 0.2) * Math.sin(2 * Math.PI * note(midi) * i / sampleRate); });
          data[offset + i] = value;
        }
      });
    }
    return { sampleRate, channels: [data] };
  }
  const cMajor = core.detectKey(progression([[48, 60, 64, 67], [53, 65, 69, 72], [55, 67, 71, 74], [48, 60, 64, 67]]));
  assert.equal(cMajor.name, 'C major');
  const aMinor = core.detectKey(progression([[45, 57, 60, 64], [50, 62, 65, 69], [52, 64, 67, 71], [45, 57, 60, 64]]));
  assert.equal(aMinor.name, 'A minor');
});

test('preset links round-trip and reject unsafe or malformed data', () => {
  const effects = { speed: 0.8, reverb: 40, eightD: true, label: '<img src=x>', advancedEq: [{ enabled: true, type: 'evil', frequency: 99999, gain: 3, q: 1 }] };
  const link = core.encodePresetLink('Night <drive>', effects);
  assert.match(link, /^[A-Za-z0-9_-]+$/);
  const decoded = core.decodePresetLink(link);
  assert.equal(decoded.name, 'Night <drive>');
  assert.equal(decoded.effects.speed, 0.8);
  assert.equal(decoded.effects.eightD, true);
  assert.equal(decoded.effects.label, undefined);
  assert.deepEqual(decoded.effects.advancedEq[0], { id: 'eq-1', enabled: true, type: 'bell', frequency: 20000, gain: 3, q: 1 });
  assert.equal(core.decodePresetLink('not a link!'), null);
  assert.equal(core.decodePresetLink('eyJ2Ijo5fQ'), null);
});

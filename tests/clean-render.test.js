'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Clean = require('../clean-render.js');
const Engine = require('../audio-engine.js');

const RATE = 48000;
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const effects = (changes) => ({ speed: 1, pitch: 0, fineTune: 0, gainDb: 0, bass: 0, mid: 0, treble: 0, reverb: 0, reverbDecay: 0, echo: 0, pan: 0, advancedEq: [], vocalBoost: 0, stereoWidth: 100, distortionDrive: 0, distortionMix: 0, limiterEnabled: false, limiterThreshold: -1, ...changes });

async function play(state, make, seconds, options) {
  const frames = Math.round(seconds * RATE); const context = new Clean.Context(2, frames, RATE);
  const buffer = context.createBuffer(2, frames, RATE); [0, 1].forEach((c) => { const data = buffer.getChannelData(c); for (let i = 0; i < frames; i++) data[i] = make(i, c); });
  if (options && options.cleanLimiter) context.addProcessors(read('limiter-worklet.js'));
  const graph = Engine.createPlainEffectGraph(context, effects(state), options);
  const source = context.createBufferSource(); source.buffer = buffer; source.connect(graph.input); graph.output.connect(context.destination); source.start(0);
  return context.startRendering();
}
const bass = (i) => 0.5 * Math.sin(2 * Math.PI * 45 * i / RATE);
// What is left of a pure bass note above it, against the note, in dB.
function hiss(buffer) {
  const d = buffer.getChannelData(0); let noise = 0; let total = 0;
  for (let i = Math.round(d.length * 0.4); i < d.length - 4; i++) { const h = d[i - 2] - 4 * d[i - 1] + 6 * d[i] - 4 * d[i + 1] + d[i + 2]; noise += h * h / 70; total += d[i] * d[i]; }
  assert.ok(total > 1, 'there must be sound'); return 10 * Math.log10(noise / total + 1e-20);
}

test('a bass note comes out of every kind of effect without hiss', async () => {
  for (const state of [{}, { bass: 9 }, { reverb: 30 }, { reverb: 30, reverbDecay: 2 }, { echo: 40 }, { stereoWidth: 140 }, { limiterEnabled: true }, { reverb: 30, bass: 6, limiterEnabled: true }]) {
    const level = hiss(await play(state, bass, 3)); assert.ok(level < -95, `${JSON.stringify(state)}: ${level.toFixed(1)} dB`);
  }
  assert.ok(hiss(await play({ bass: 9, limiterEnabled: true }, bass, 3, { cleanLimiter: true })) < -80);
});

test('the reverb is an exact convolution, at the level browsers use', async () => {
  const frames = RATE / 2; const length = 9000; const context = new Clean.Context(2, frames, RATE);
  let seed = 7; const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0xffffffff * 2 - 1; };
  const room = context.createBuffer(2, length, RATE); [0, 1].forEach((c) => { const d = room.getChannelData(c); for (let i = 0; i < length; i++) d[i] = random() * (1 - i / length); });
  const input = context.createBuffer(2, 600, RATE); [0, 1].forEach((c) => { const d = input.getChannelData(c); for (let i = 0; i < 600; i++) d[i] = random(); });
  const source = context.createBufferSource(); source.buffer = input; const convolver = context.createConvolver(); convolver.buffer = room;
  source.connect(convolver); convolver.connect(context.destination); source.start(0);
  const result = await context.startRendering();
  let power = 0; [0, 1].forEach((c) => room.getChannelData(c).forEach((v) => { power += v * v; })); const scale = 0.00125 / Math.sqrt(power / (2 * length)) * 44100 / RATE;
  [0, 1].forEach((c) => {
    const x = input.getChannelData(c); const h = room.getChannelData(c); const y = result.getChannelData(c);
    for (const at of [0, 1, 127, 128, 700, 4095, 4096, 4097, 5000, 8191, 8192, 9300, 9598]) { let sum = 0; for (let i = 0; i < 600; i++) if (at - i >= 0 && at - i < length) sum += x[i] * h[at - i]; assert.ok(Math.abs(y[at] - sum * scale) < 1e-6, `channel ${c} sample ${at}: ${y[at]} and ${sum * scale}`); }
  });
});

test('an untouched song passes sample by sample, and the limiter keeps peaks down', async () => {
  const start = Clean.Context.prototype; assert.equal(typeof start.startRendering, 'function');
  const context = new Clean.Context(2, 1000, RATE); const buffer = context.createBuffer(2, 700, RATE); const data = buffer.getChannelData(1); for (let i = 0; i < 700; i++) data[i] = Math.sin(i);
  const source = context.createBufferSource(); source.buffer = buffer; source.connect(context.destination); source.start(100 / RATE, 50 / RATE, 300 / RATE);
  const out = (await context.startRendering()).getChannelData(1);
  assert.equal(out[99], 0); assert.equal(out[100], data[50]); assert.equal(out[399], data[349]); assert.equal(out[400], 0);
  const loud = await play({ gainDb: 12, limiterEnabled: true, limiterThreshold: -1 }, bass, 1, { cleanLimiter: true });
  assert.ok(loud.getChannelData(0).every((value) => Math.abs(value) <= 0.8913));
});

test('automation lines follow Web Audio', async () => {
  const context = new Clean.Context(1, RATE, RATE); const buffer = context.createBuffer(1, RATE, RATE); buffer.getChannelData(0).fill(1);
  const source = context.createBufferSource(); source.buffer = buffer; const gain = context.createGain(); source.connect(gain); gain.connect(context.destination); source.start(0);
  gain.gain.setValueAtTime(0, 0); gain.gain.linearRampToValueAtTime(1, 0.25); gain.gain.exponentialRampToValueAtTime(0.01, 0.5); gain.gain.setTargetAtTime(1, 0.6, 0.1); gain.gain.setValueCurveAtTime(new Float32Array([0, 1, 0]), 0.8, 0.1);
  const out = (await context.startRendering()).getChannelData(0); const near = (seconds, value) => assert.ok(Math.abs(out[Math.round(seconds * RATE)] - value) < 1e-3, `${seconds}: ${out[Math.round(seconds * RATE)]}`);
  near(0.125, 0.5); near(0.25, 1); near(0.375, 0.1); near(0.55, 0.01); near(0.7, 1 - 0.99 * Math.exp(-1)); near(0.825, 0.5); near(0.85, 1); near(0.95, 0);
});

test('Safari always uses it, and both renderers know about it', () => {
  assert.match(read('clean-render.js'), /\^Apple/);
  assert.match(read('export-engine.js'), /AudioEditorCleanRender\.needed\(\)/);
  assert.match(read('studio/engine.js'), /Clean\.needed\(\)/);
  assert.match(read('painel/index.html'), /clean-render\.js\?v=/);
  // Both chains must keep the same filters and dynamics.
  const code = read('audio-engine.js'); const plain = code.slice(code.indexOf('function createPlainEffectGraph'), code.indexOf('Seconds the graph is late')); const tone = code.slice(code.indexOf('function createToneEffectGraph'), code.indexOf('function createPlainEffectGraph'));
  for (const value of ['200', '1000', '3500', '3200', '0.85', '0.012', '0.16', '0.18', '0.72', '0.55', 'eqHeadroomDb']) { assert.ok(plain.includes(value), `plain: ${value}`); assert.ok(tone.includes(value), `tone: ${value}`); }
});

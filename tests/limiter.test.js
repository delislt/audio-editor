'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const engine = require('../audio-engine.js');

function loadProcessor(sampleRate) {
  let Processor = null;
  const sandbox = {
    sampleRate,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage() {} }; } },
    registerProcessor: (name, cls) => { if (name === 'editor-limiter') Processor = cls; },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'limiter-worklet.js'), 'utf8'), sandbox);
  return Processor;
}

function run(processor, left, right, ceiling, enabled = 1) {
  const outL = new Float32Array(left.length);
  const outR = new Float32Array(left.length);
  for (let start = 0; start < left.length; start += 128) {
    const input = [left.subarray(start, start + 128), right.subarray(start, start + 128)];
    const output = [new Float32Array(input[0].length), new Float32Array(input[0].length)];
    processor.process([input], [output], { ceiling: [ceiling], enabled: [enabled] });
    outL.set(output[0], start);
    outR.set(output[1], start);
  }
  return [outL, outR];
}

test('clean bass worklet keeps loud bass under the ceiling with a smooth gain', () => {
  const Processor = loadProcessor(48000);
  assert.ok(Processor, 'processor was not registered');
  const length = 48000;
  const left = new Float32Array(length);
  for (let i = 0; i < length; i++) left[i] = 3 * Math.sin(2 * Math.PI * 55 * i / 48000);
  const ceiling = Math.pow(10, -1 / 20);
  const [outL] = run(new Processor(), left, left, ceiling);
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(outL[i]));
  assert.ok(peak <= ceiling + 1e-6, `peak ${peak} exceeds the ceiling`);
  assert.ok(peak > ceiling * 0.9, 'limiter should use the available level');
  // gain (output / delayed input) changes slowly: no hard clipping of the waveform
  const delay = Math.round(48000 * 0.005);
  let maxStep = 0; let previous = null;
  for (let i = 4800 + delay; i < length; i++) {
    const source = left[i - delay];
    if (Math.abs(source) < 1) continue;
    const gain = outL[i] / source;
    if (previous !== null) maxStep = Math.max(maxStep, Math.abs(gain - previous));
    previous = gain;
  }
  assert.ok(maxStep < 0.02, `gain moves too abruptly (${maxStep})`);
});

test('clean bass worklet passes quiet audio unchanged apart from the 5 ms lookahead', () => {
  const Processor = loadProcessor(44100);
  const length = 4410;
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) { left[i] = 0.3 * Math.sin(i / 7); right[i] = 0.2 * Math.cos(i / 5); }
  const [outL, outR] = run(new Processor(), left, right, 0.89);
  const delay = Math.round(44100 * 0.005);
  for (let i = delay; i < length; i += 97) {
    assert.ok(Math.abs(outL[i] - left[i - delay]) < 1e-6);
    assert.ok(Math.abs(outR[i] - right[i - delay]) < 1e-6);
  }
});

test('clean bass headroom follows the largest EQ boost and is capped', () => {
  assert.equal(engine.eqHeadroomDb({}), -0);
  assert.equal(engine.eqHeadroomDb({ bass: 12 }), -6);
  assert.equal(engine.eqHeadroomDb({ bass: 6, advancedEq: [{ enabled: true, type: 'bell', frequency: 60, gain: 6 }] }), -6);
  assert.equal(engine.eqHeadroomDb({ treble: 4, mid: -3 }), -2);
  assert.equal(engine.eqHeadroomDb({ bass: 24, advancedEq: [{ enabled: true, type: 'lowshelf', frequency: 100, gain: 18 }] }), -12);
  assert.equal(engine.eqHeadroomDb({ advancedEq: [{ enabled: true, type: 'highcut', frequency: 500, gain: 18 }] }), -0);
});

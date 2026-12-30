'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const AI = require('../ai-tools.js');
const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

const source = { sampleRate: 44100, channels: [Float32Array.from([0.5, -0.25, 1, 0.125]), Float32Array.from([0.1, 0.2, -0.3, 0.4])] };
const part = (gain) => source.channels.map((channel) => AI.pack(channel.map((value) => value * gain)));
const stems = { vocals: part(0.5), drums: part(0.25), bass: part(0.125) };

test('every part at 100% gives the original back exactly', () => {
  const mixed = AI.mixStems(source, stems, AI.MIXES.all);
  assert.deepEqual(mixed.channels.map((c) => Array.from(c)), source.channels.map((c) => Array.from(c)));
});

test('muting, isolating and the leftover part add up', () => {
  const near = (gains, expected) => AI.mixStems(source, stems, gains).channels.forEach((channel, c) => channel.forEach((value, i) => assert.ok(Math.abs(value - source.channels[c][i] * expected) < 2e-4)));
  near(AI.MIXES.karaoke, 0.5);
  near(AI.MIXES.acapella, 0.5);
  near(AI.MIXES.drumless, 0.75);
  near({ vocals: 0, drums: 0, bass: 0, other: 1 }, 0.125);
  near({ vocals: 0, drums: 0, bass: 0, other: 0 }, 0);
});

test('solo wins over mute, and packing keeps peaks above full scale', () => {
  const rows = AI.freshRows();
  rows.vocals.muted = true;
  assert.equal(AI.effectiveGains(rows).vocals, 0);
  rows.vocals.solo = true;
  rows.vocals.level = 1.2;
  assert.deepEqual(AI.effectiveGains(rows), { vocals: 1.2, drums: 0, bass: 0, other: 0 });
  assert.equal(AI.pack(Float32Array.from([1.5]))[0], 24576);
});

test('the worker pins and verifies the model and never uploads', () => {
  const worker = read('ai-worker.js');
  assert.match(worker, /resolve\/[0-9a-f]{40}\//);
  assert.match(worker, /MODEL_SHA256 = '[0-9a-f]{64}'/);
  assert.match(worker, /onnxruntime-web@\d+\.\d+\.\d+/);
  assert.equal((worker.match(/fetch\(/g) || []).length, 1);
  assert.doesNotMatch(worker, /method:|XMLHttpRequest|sendBeacon|WebSocket/);
  [...worker.matchAll(/import\('\.\/([^']+)'\)/g)].forEach((match) => assert.ok(fs.existsSync(path.join(root, match[1]))));
});

test('the panel has a row for every part', () => {
  const html = read('painel/index.html');
  AI.PARTS.forEach((name) => assert.ok(html.includes(`data-stem="${name}"`)));
  Object.keys(AI.MIXES).forEach((name) => assert.ok(html.includes(`data-stem-mix="${name}"`)));
  assert.ok(html.indexOf('ai-tools.js') < html.indexOf('../script.js'));
});

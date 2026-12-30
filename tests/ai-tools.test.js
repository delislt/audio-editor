'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const AI = require('../ai-tools.js');
const Models = require('../ai-models.js');
const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');

const source = { sampleRate: 44100, channels: [Float32Array.from([0.5, -0.25, 1, 0.125]), Float32Array.from([0.1, 0.2, -0.3, 0.4])] };
const part = (gain) => source.channels.map((channel) => AI.pack(channel.map((value) => value * gain)));
const four = ['vocals', 'drums', 'bass', 'other'];
const stems = { vocals: part(0.5), drums: part(0.25), bass: part(0.125) };
const gainsOf = (mix, parts) => Object.fromEntries(parts.map((name) => [name, AI.MIXES[mix](name)]));

test('every part at 100% gives the original back exactly', () => {
  [[stems, four], [{ vocals: part(0.4) }, ['vocals', 'other']], [{ ...stems, guitar: part(0.1), piano: part(0.05) }, AI.PARTS]].forEach(([parts, names]) => {
    const mixed = AI.mixStems(source, parts, gainsOf('all', names));
    assert.deepEqual(mixed.channels.map((c) => Array.from(c)), source.channels.map((c) => Array.from(c)));
  });
});

test('muting, isolating and the leftover part add up', () => {
  const near = (gains, expected, parts = stems) => AI.mixStems(source, parts, gains).channels.forEach((channel, c) => channel.forEach((value, i) => assert.ok(Math.abs(value - source.channels[c][i] * expected) < 2e-4)));
  near(gainsOf('karaoke', four), 0.5);
  near(gainsOf('acapella', four), 0.5);
  near(gainsOf('drumless', four), 0.75);
  near({ vocals: 0, drums: 0, bass: 0, other: 1 }, 0.125);
  near({ vocals: 0, drums: 0, bass: 0, other: 0 }, 0);
  near(gainsOf('karaoke', ['vocals', 'other']), 0.6, { vocals: part(0.4) });
});

test('solo wins over mute, and packing keeps peaks above full scale', () => {
  const rows = AI.freshRows();
  rows.vocals.muted = true;
  assert.equal(AI.effectiveGains(rows, four).vocals, 0);
  rows.vocals.solo = true;
  rows.vocals.level = 1.2;
  assert.deepEqual(AI.effectiveGains(rows, four), { vocals: 1.2, drums: 0, bass: 0, other: 0 });
  assert.equal(AI.pack(Float32Array.from([1.5]))[0], 24576);
  assert.equal(AI.unpack(AI.pack(Float32Array.from([0.5])))[0], 0.5);
});

test('every model is pinned, hashed and fully described', () => {
  const list = Object.values(Models.MODELS);
  Models.LEVELS.forEach((level) => assert.ok(list.some((model) => model.task === 'split' && model.level === level), level));
  list.forEach((model) => {
    ['name', 'author', 'licence', 'ram', 'vram', 'quality', 'speed', 'hardware', 'strengths', 'limits'].forEach((key) => assert.ok(model[key], `${model.id} has no ${key}`));
    assert.ok(['unused', 'optional', 'required'].includes(model.gpu));
    model.files.forEach((file) => {
      assert.match(file.sha256, /^[0-9a-f]{64}$/);
      assert.match(file.url, /\/resolve\/[0-9a-f]{40}\/|@\d+\.\d+\.\d+\//, 'pinned to a revision');
    });
  });
});

test('the recommendation follows the device', () => {
  const phone = { mobile: true, tier: 'low', gpu: { name: 'x' } };
  const laptop = { mobile: false, tier: 'medium', gpu: null };
  const desktop = { mobile: false, tier: 'high', gpu: { name: 'x' } };
  const noGpu = { ...desktop, gpu: null };
  assert.equal(Models.recommend('split', noGpu).id, 'htdemucs', 'a strong processor is enough for the balanced model');
  assert.equal(Models.recommend('split', { ...desktop, crashed: true }).id, 'spleeter');
  assert.deepEqual([phone, laptop, desktop].map((d) => Models.recommend('split', d).id), ['spleeter', 'spleeter', 'htdemucs']);
  assert.deepEqual([phone, desktop].map((d) => Models.recommend('denoise', d).id), ['rnnoise', 'deepfilter']);
  const { spleeter, htdemucs, htdemucs6, roformer } = Models.MODELS;
  assert.equal(Models.fit(roformer, laptop), 'blocked');
  assert.equal(Models.fit(htdemucs, phone), 'heavy');
  assert.equal(Models.fit(htdemucs6, desktop), 'ok');
  assert.equal(Models.fit(roformer, desktop), 'ok');
  [htdemucs6, roformer].forEach((model) => assert.ok(Models.needsWarning(model, desktop), 'heavy models always warn'));
  assert.ok(Models.needsWarning(htdemucs, phone));
  assert.ok(!Models.needsWarning(htdemucs, desktop) && !Models.needsWarning(spleeter, phone));
  assert.deepEqual([roformer, htdemucs6, htdemucs, spleeter].map((m) => (Models.lighter(m) || {}).id), ['htdemucs6', 'htdemucs', 'spleeter', undefined]);
  assert.match(AI.WARNING, /severe performance degradation, freezing, browser crashes, or system instability/);
});

test('the worker checks what it downloads and never uploads', () => {
  const worker = read('ai-worker.js');
  assert.match(worker, /digest\(bytes\) !== file\.sha256/);
  assert.match(worker, /onnxruntime-web@\d+\.\d+\.\d+/);
  // Models, and what comes with the site.
  [...worker.matchAll(/fetch\(([^,)]+)/g)].forEach((match) => assert.match(match[1], /^(?:file\.url|'vendor\/[^']+')$/));
  assert.doesNotMatch(worker, /method:|XMLHttpRequest|sendBeacon|WebSocket/);
  [...worker.matchAll(/import\('\.\/([^']+)'\)/g)].forEach((match) => assert.ok(fs.existsSync(path.join(root, match[1]))));
});

test('every model says who made it, its licence and what it was tested with', () => {
  const { MODELS, TASKS } = require('../ai-models.js');
  Object.values(MODELS).forEach((model) => {
    assert.ok(TASKS[model.task], model.id); ['author', 'licence', 'hardware', 'limits', 'quality', 'ram'].forEach((key) => assert.ok(model[key], `${model.id}: ${key}`));
    const files = [...model.files, ...Object.values(model.voices || {}).map((voice) => voice.file || voice)].filter((file) => file && file.url);
    files.forEach((file) => { assert.match(file.sha256, /^[0-9a-f]{64}$/, file.url); assert.ok(file.bytes > 0); assert.doesNotMatch(file.url, /\/(?:main|master|latest)\//, 'pinned to a revision'); assert.match(file.url, /^https:\/\//); });
  });
});

test('the panel has a row for every part', () => {
  const html = read('painel/index.html');
  AI.PARTS.forEach((name) => assert.ok(html.includes(`data-stem="${name}"`)));
  Object.keys(AI.MIXES).forEach((name) => assert.ok(html.includes(`data-stem-mix="${name}"`)));
  assert.ok(html.indexOf('ai-models.js') < html.indexOf('ai-tools.js') && html.indexOf('ai-tools.js') < html.indexOf('../script.js'));
});

test('without the backing vocals, or without the lead, the rest stays', () => {
  const parts = { lead: part(0.3), backing: part(0.2) };
  const near = (gains, expected) => AI.mixStems(source, parts, gains).channels.forEach((channel, c) => channel.forEach((value, i) => assert.ok(Math.abs(value - source.channels[c][i] * expected) < 2e-4)));
  const song = ['lead', 'backing', 'other'];
  near(gainsOf('leadonly', song), 0.8); near(gainsOf('backed', song), 0.7); near(gainsOf('karaoke', song), 0.5); near(gainsOf('acapella', song), 0.5);
  // Only vocals: no 'other', and still exact with everything at 100%.
  const only = { lead: part(0.8), backing: part(0.2) };
  assert.deepEqual(AI.mixStems(source, only, { lead: 1, backing: 1 }).channels.map((c) => Array.from(c)), source.channels.map((c) => Array.from(c)));
  AI.mixStems(source, only, { lead: 1, backing: 0 }).channels.forEach((channel, c) => channel.forEach((value, i) => assert.ok(Math.abs(value - source.channels[c][i] * 0.8) < 2e-4)));
});

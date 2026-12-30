'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Core = require('../audio-editor-core.js');
const Export = require('../export-engine.js');
const Device = require('../device.js');

const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const MB = 1024 * 1024;
const noise = (length, seed) => { let x = seed; return Float32Array.from({ length }, () => { x = (x * 16807) % 2147483647; return x / 1073741824 - 1; }); };
const song = (length) => ({ sampleRate: 44100, channels: [noise(length, 7), noise(length, 11)] });

test('undo keeps only what changed and still restores every sample', () => {
  const history = new Core.AudioHistory({ maxBytes: 8 * MB });
  const steps = [song(100000)];
  const edits = [
    (b) => Core.deleteRange(b, { start: 0.5, end: 0.8 }),
    (b) => Core.fadeBuffer(b, { start: 0, end: 0.2 }, 'in'),
    (b) => Core.reverseBuffer(b, { start: 1, end: 1.2 }),
    (b) => Core.pasteBuffer(b, song(5000), 0.4).buffer,
    (b) => Core.trimBuffer(b, { start: 0.2, end: 60 }),
  ];
  let current = steps[0];
  for (const edit of edits) {
    const next = edit(current);
    history.push({ buffer: current, selection: null, playhead: 0, label: '' }, next);
    steps.push(next);
    current = next;
  }
  assert.ok(history.undoBytes < steps[0].channels[0].length * 8, 'several small edits cost less than one full copy');
  const same = (a, b) => { assert.equal(a.channels.length, b.channels.length); a.channels.forEach((channel, i) => assert.deepEqual(channel, b.channels[i])); };
  const snapshot = (buffer) => ({ buffer, selection: null, playhead: 0, label: '' });
  for (let i = steps.length - 2; i >= 0; i--) { current = history.undo(snapshot(current)).buffer; same(current, steps[i]); }
  assert.equal(history.canUndo, false);
  for (let i = 1; i < steps.length; i++) { current = history.redo(snapshot(current)).buffer; same(current, steps[i]); }
});

test('undo and redo together stay inside one memory budget', () => {
  const history = new Core.AudioHistory({ maxBytes: 2 * MB, maxSingleBytes: 4 * MB });
  let current = song(100000);
  const snapshot = (buffer) => ({ buffer, selection: null, playhead: 0, label: '' });
  for (let i = 0; i < 6; i++) { const next = { sampleRate: 44100, channels: [noise(100000, 20 + i), noise(100000, 40 + i)] }; history.push(snapshot(current), next); current = next; }
  assert.ok(history.undoBytes + history.redoBytes <= 2 * MB);
  assert.ok(history.canUndo);
  while (history.canUndo) current = history.undo(snapshot(current)).buffer;
  assert.ok(history.undoBytes + history.redoBytes <= 2 * MB);
});

test('phones and weak computers get Performance Mode, strong ones do not', () => {
  const tier = (n) => Device.detect(n);
  const iphone = tier({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari', hardwareConcurrency: 6 });
  assert.deepEqual([iphone.mobile, iphone.ios, iphone.tier], [true, true, 'low']);
  assert.equal(tier({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 }).ios, true, 'iPad pretends to be a Mac');
  assert.equal(tier({ userAgent: 'Linux; Android 14 Mobile', deviceMemory: 8, hardwareConcurrency: 8 }).tier, 'low');
  assert.equal(tier({ userAgent: 'Windows NT 10.0', deviceMemory: 4, hardwareConcurrency: 4 }).tier, 'low');
  assert.equal(tier({ userAgent: 'Windows NT 10.0', deviceMemory: 8, hardwareConcurrency: 4 }).tier, 'medium');
  assert.equal(tier({ userAgent: 'Windows NT 10.0', deviceMemory: 8, hardwareConcurrency: 12 }).tier, 'high');
  // Ryzen 5700X and RX 6600, as different browsers describe them
  const rx = 'AMD Radeon RX 6600';
  const windows = { userAgent: 'Windows NT 10.0' };
  assert.equal(Device.detect({ ...windows, deviceMemory: 8, hardwareConcurrency: 16 }, '').tier, 'high');
  assert.equal(Device.detect({ ...windows, hardwareConcurrency: 16 }, '').tier, 'high', 'Firefox hides the memory');
  assert.equal(Device.detect({ ...windows, deviceMemory: 2, hardwareConcurrency: 2, brave: {} }, '').tier, 'medium', 'Brave invents numbers');
  assert.equal(Device.detect({ ...windows, deviceMemory: 4, hardwareConcurrency: 2 }, rx).tier, 'high', 'the card outweighs low numbers');
  assert.equal(Device.detect({ ...windows, hardwareConcurrency: 4 }, 'Radeon R9 200 Series').tier, 'high');
  assert.equal(Device.detect({ ...windows, deviceMemory: 8, hardwareConcurrency: 4 }, 'Intel UHD Graphics 620').tier, 'medium');
  assert.equal(Device.detect({ userAgent: 'Linux; Android 14 Mobile', deviceMemory: 8, hardwareConcurrency: 8 }, 'Adreno 740').tier, 'low');
  assert.equal(Device.cleanGpuName('ANGLE (AMD, AMD Radeon RX 6600 (0x000073FF) Direct3D11 vs_5_0 ps_5_0, D3D11)'), rx);
  assert.equal(Device.cleanGpuName('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'), 'Apple M2');
  assert.ok(Device.budgetsFor(iphone, true).history < Device.budgetsFor({ tier: 'high' }, false).history);
});

test('WAV written in blocks is the same file as WAV written at once', async () => {
  const buffer = song(50000);
  const write = async (size) => {
    const stream = Export.createStream({ format: 'wav', sampleRate: 44100, channels: 2, frames: 50000, bitDepth: 16 });
    for (let from = 0; from < 50000; from += size) stream.push(buffer.channels.map((channel) => channel.subarray(from, from + size)));
    return Buffer.from(await stream.finish().arrayBuffer());
  };
  const whole = await write(50000);
  assert.ok(whole.equals(await write(1234)));
  assert.equal(whole.readUInt32LE(4), whole.length - 8);
});

test('heavy libraries are not part of the first load', () => {
  const html = read('painel/index.html');
  ['mediabunny', 'lame', 'flac-decoder', 'lucide', 'onnxruntime'].forEach((name) => assert.doesNotMatch(html, new RegExp(`src="[^"]*${name}`), name));
  assert.doesNotMatch(html, /<script(?! defer)[^>]+src="(?!\.\.\/(?:theme|device|i18n)\.js)/, 'only the theme, device and language scripts may block the page');
});

test('icons.js holds every icon the editor uses', () => {
  const icons = read('icons.js');
  const names = new Set([...`${read('painel/index.html')}${read('script.js')}${read('ai-tools.js')}`.matchAll(/(?:data-lucide="|\bicon: ')([a-z0-9-]+)["']/g)].map((match) => match[1]));
  assert.ok(names.size > 40);
  names.forEach((name) => assert.ok(new RegExp(`['"]?${name}['"]?:`).test(icons), `${name} is missing; add it to icons.js`));
});

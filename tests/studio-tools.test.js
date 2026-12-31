'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Dsp = require('../studio/dsp.js');
const M = require('../studio/model.js');

const RATE = 48000;
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const rms = (data, from = 0, to = data.length) => { let sum = 0; for (let i = from; i < to; i++) sum += data[i] * data[i]; return 20 * Math.log10(Math.sqrt(sum / (to - from)) + 1e-12); };
const tones = (seconds) => Float32Array.from({ length: seconds * RATE }, (_, i) => 0.2 * Math.sin(2 * Math.PI * 220 * i / RATE) + 0.1 * Math.sin(2 * Math.PI * 1370 * i / RATE) + 0.05 * Math.sin(2 * Math.PI * 5210 * i / RATE));

test('noise reduction lowers the noise by what was asked and keeps the music', () => {
  const chance = seeded(7); const clean = tones(3); clean.fill(0, 0, RATE); const noise = Float32Array.from(clean, () => (chance() * 2 - 1) * 0.01); const mixed = clean.map((value, i) => value + noise[i]);
  const profile = Dsp.noiseProfile([mixed.slice(0, RATE / 2)]);
  const [result] = Dsp.denoise([mixed], profile, { reduction: 12, sensitivity: 6, smoothing: 3, sampleRate: RATE });
  assert.equal(result.length, mixed.length);
  const lowered = rms(mixed, 5000, 40000) - rms(result, 5000, 40000); assert.ok(Math.abs(lowered - 12) < 1, `lowered ${lowered}`);
  const error = result.map((value, i) => value - clean[i]); assert.ok(rms(error, RATE * 1.5, RATE * 2.5) < rms(noise, RATE * 1.5, RATE * 2.5) - 4, `error ${rms(error, RATE * 1.5, RATE * 2.5)}`);
});

test('noise reduction with nothing to remove returns the same sound', () => {
  const music = tones(1); const [left, right] = Dsp.denoise([music, music.map((value) => -value / 2)], new Float32Array(1025), { reduction: 20, sensitivity: 0, smoothing: 0, sampleRate: RATE });
  for (let i = 0; i < music.length; i += 97) { assert.ok(Math.abs(left[i] - music[i]) < 1e-5); assert.ok(Math.abs(right[i] + music[i] / 2) < 1e-5); }
});

test('the quietest part skips digital silence', () => {
  const chance = seeded(3); const data = Float32Array.from({ length: RATE * 4 }, (_, i) => (i < RATE ? 0 : (chance() - 0.5) * (i > RATE * 2 && i < RATE * 3 ? 0.001 : 0.3))); const [from, to] = Dsp.quietPart([data], RATE, 0.5);
  assert.ok(from >= RATE * 2 - 1300 && to <= RATE * 3 + 1300); assert.equal(Dsp.quietPart([new Float32Array(RATE)], RATE, 0.5), null);
});

test('clicks are found and redrawn, clean sound stays untouched', () => {
  const chance = seeded(11); const clean = tones(2).map((value) => value + (chance() - 0.5) * 0.002); const dirty = clean.slice(); const places = [];
  for (let n = 0; n < 20; n++) { const at = 4000 + n * 4500 + Math.round(chance() * 900); places.push(at); for (let i = 0; i < 1 + n % 12; i++) dirty[at + i] += (i % 2 ? -1 : 1) * (0.3 + chance() * 0.3); }
  const options = { sensitivity: 50, width: 1.5, sampleRate: RATE }; const { channels: [fixed], count } = Dsp.declick([dirty], options);
  assert.ok(count >= 20 && count <= 23, `count ${count}`); places.forEach((at) => { let worst = 0; for (let i = at - 5; i < at + 20; i++) worst = Math.max(worst, Math.abs(fixed[i] - clean[i])); assert.ok(worst < 0.03, `${at}: ${worst}`); });
  assert.equal(Dsp.declick([clean], options).count, 0);
});

test('auto duck hears the voice and draws the volume', () => {
  const data = new Float32Array(RATE * 6); [[1, 2], [2.3, 3], [5, 5.5]].forEach(([a, b]) => { for (let i = Math.round(a * RATE); i < b * RATE; i++) data[i] = 0.2 * Math.sin(i / 20); });
  const parts = Dsp.loudParts([data], RATE, { threshold: -36, pause: 0.6 }); assert.equal(parts.length, 2); assert.ok(Math.abs(parts[0][0] - 1) < 0.05 && Math.abs(parts[0][1] - 3) < 0.05);
  const points = M.duckPoints([[1000, 3000], [5000, 6000]], { amount: -12, down: 200, up: 300 }); assert.deepEqual(points.map(({ t, v }) => [t, v]), [[800, 0], [1000, -12], [3000, -12], [3300, 0], [4800, 0], [5000, -12], [6000, -12], [6300, 0]]);
  assert.equal(M.duckPoints([[1000, 3000], [3200, 6000]], { amount: -12, down: 200, up: 300 }).length, 4, 'a gap too short to come back stays down');
  assert.deepEqual(M.duckPoints([[0, 500]], { amount: -6, down: 200, up: 300 }).map(({ t }) => t), [0, 500, 800]);
});

test('generated sounds have the length, level and pitch that were asked', () => {
  const crossings = (data) => { let n = 0; for (let i = 1; i < data.length; i++) if (data[i - 1] < 0 && data[i] >= 0) n += 1; return n; }; const peak = (data) => 20 * Math.log10(data.reduce((most, value) => Math.max(most, Math.abs(value)), 0));
  ['sine', 'triangle', 'square', 'saw'].forEach((wave) => { const [data] = Dsp.generate({ kind: 'tone', wave, frequency: 440, seconds: 1, sampleRate: RATE, level: -12 }); assert.equal(data.length, RATE); assert.ok(Math.abs(crossings(data) - 440) <= 1, wave); assert.ok(Math.abs(peak(data) + 12) < 0.4, `${wave} ${peak(data)}`); assert.ok(Math.abs(data[0]) < 0.01); });
  ['white', 'pink', 'brown'].forEach((color) => { const [left, right] = Dsp.generate({ kind: 'noise', color, seconds: 1, sampleRate: RATE, level: -6 }, seeded(5)); assert.ok(Math.abs(Math.max(peak(left), peak(right)) + 6) < 0.3); assert.notDeepEqual(left.slice(0, 50), right.slice(0, 50)); });
  const [clicks] = Dsp.generate({ kind: 'click', bpm: 120, beats: 4, seconds: 4, sampleRate: RATE, level: -6 }); const starts = []; for (let i = 0; i < clicks.length; i++) if (Math.abs(clicks[i]) > 0.02 && (!starts.length || i - starts[starts.length - 1] > 12000)) starts.push(i); assert.equal(starts.length, 8); starts.forEach((at, n) => assert.ok(Math.abs(at - n * 24000) < 40)); assert.ok(peak(clicks) <= -5.9 && peak(clicks) > -8);
});

test('inserting silence splits clips and moves what comes after', () => {
  const project = M.createProject(); project.tracks = []; const track = M.createTrack(project, 'audio'); const other = M.createTrack(project, 'audio'); project.tracks.push(track, other); const asset = { id: 'a', name: 'a', frames: RATE * 4, sampleRate: RATE, channels: 1 }; project.assets.a = asset;
  track.clips.push(M.createClip(asset, 0)); other.clips.push(M.createClip(asset, RATE * 3)); project.markers = [{ id: 'm', t: RATE * 3, name: 'x' }, { id: 'r', t: RATE, end: RATE * 3, name: 'y' }];
  M.insertTime(project, [track.id, other.id], RATE * 2, RATE); assert.deepEqual(track.clips.map((clip) => clip.start), [0, RATE * 3]); assert.equal(other.clips[0].start, RATE * 4); assert.equal(project.markers[0].t, RATE * 4); assert.deepEqual([project.markers[1].t, project.markers[1].end], [RATE, RATE * 4]);
  M.insertTime(project, [track.id], 0, RATE); assert.equal(other.clips[0].start, RATE * 4); assert.equal(project.markers[0].t, RATE * 4);
});

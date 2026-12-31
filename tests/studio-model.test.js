'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../studio/model.js');

const S = M.RATE;
// Two tracks: A (0-4 s) and B (6-8 s) on the first, C (1-3 s) on the second.
function session() {
  const project = M.createProject('Test');
  const asset = { id: 'song', name: 'song.wav', frames: 10 * S, channels: 2 };
  project.assets.song = asset;
  const one = M.createTrack(project, 'audio'); project.tracks.push(one);
  const two = M.createTrack(project, 'audio'); project.tracks.push(two);
  const clip = (track, id, start, offset, length) => track.clips.push(M.createClip(asset, start * S, { id, offset: offset * S, length: length * S }));
  clip(one, 'a', 0, 0, 4); clip(one, 'b', 6, 5, 2); clip(two, 'c', 1, 2, 2);
  return project;
}
const at = (project, id) => M.find(project, id).clip;
// Which source frame sounds at a timeline frame of a track (one clip at a time).
function sounding(track, t) {
  const clip = track.clips.find((item) => t >= item.start && t < M.clipEnd(item));
  if (!clip) return null;
  const into = (t - clip.start) * M.clipRate(clip);
  return clip.reverse ? clip.offset + M.sourceLength(clip) - into : clip.offset + into;
}

test('split keeps every sample in place, also reversed and stretched', () => {
  [{}, { reverse: true }, { speed: 0.8 }, { stretch: 1.5, reverse: true }].forEach((extra) => {
    const project = session();
    const [track] = project.tracks;
    Object.assign(at(project, 'a'), extra, { fadeIn: 1000, fadeOut: 2000 });
    const probe = [10, S, 1.4999 * S, 1.5 * S, 3 * S].map((t) => [t, sounding(track, t)]);
    const [right] = M.split(project, 1.5 * S, ['a']);
    probe.forEach(([t, frame]) => assert.ok(Math.abs(sounding(track, t) - frame) < 1e-6, `${JSON.stringify(extra)} at ${t}`));
    assert.equal(at(project, 'a').length + at(project, right).length, 4 * S);
    assert.equal(at(project, 'a').fadeIn, 1000);
    assert.equal(at(project, 'a').fadeOut, 0);
    assert.equal(at(project, right).fadeOut, 2000);
  });
});

test('trimming moves the edge, not the audio, and stops at the end of the file', () => {
  [false, true].forEach((reverse) => {
    const project = session();
    const clip = at(project, 'b');
    clip.reverse = reverse;
    const track = project.tracks[0];
    const before = sounding(track, 7 * S);
    M.trim(project, clip, 'start', 6.5 * S);
    M.trim(project, clip, 'end', 7.5 * S);
    assert.deepEqual([clip.start, clip.length], [6.5 * S, S]);
    assert.ok(Math.abs(sounding(track, 7 * S) - before) < 1e-6);
    M.trim(project, clip, 'end', 100 * S);
    M.trim(project, clip, 'start', 0);
    assert.ok(clip.offset >= 0 && clip.offset + M.sourceLength(clip) <= 10 * S + 1e-6);
    assert.ok(Math.abs(sounding(track, 7 * S) - before) < 1e-6);
  });
});

test('moving keeps clips together, inside the project and off locked tracks', () => {
  const project = session();
  assert.equal(M.move(project, ['a', 'b'], -5 * S, 0), 0);
  M.move(project, ['b', 'c'], 2 * S, 0);
  assert.equal(at(project, 'b').start, 8 * S);
  assert.equal(at(project, 'c').start, 3 * S);
  M.move(project, ['a'], 0, 1);
  assert.equal(M.find(project, 'a').track, project.tracks[1]);
  project.tracks[0].locked = true;
  M.move(project, ['a'], S, -1);
  assert.equal(M.find(project, 'a').track, project.tracks[1]);
  assert.equal(at(project, 'a').start, S);
  at(project, 'a').locked = true;
  assert.equal(M.move(project, ['a'], S, 0), 0);
});

test('ripple delete closes the gap and nothing else', () => {
  const project = session();
  project.tracks[0].automation.volume = { on: true, points: [{ t: S, v: -3 }, { t: 7 * S, v: 0 }] };
  M.remove(project, ['a'], true);
  assert.equal(at(project, 'b').start, 2 * S);
  assert.equal(at(project, 'c').start, S);
  assert.deepEqual(project.tracks[0].automation.volume.points, [{ t: 3 * S, v: 0 }]);
  const plain = session();
  M.remove(plain, ['a'], false);
  assert.equal(at(plain, 'b').start, 6 * S);
});

test('removing a span splits, removes and optionally ripples', () => {
  const project = session();
  const ids = project.tracks.map((track) => track.id);
  M.removeRange(project, ids, 2 * S, 3 * S, true);
  assert.deepEqual(project.tracks[0].clips.map((clip) => [clip.start / S, clip.length / S, clip.offset / S]), [[0, 2, 0], [2, 1, 3], [5, 2, 5]]);
  assert.deepEqual(project.tracks[1].clips.map((clip) => [clip.start / S, clip.length / S]), [[1, 1]]);
});

test('copy, paste and duplicate make independent clips of the same file', () => {
  const project = session();
  const range = M.copyRange(project, project.tracks.map((track) => track.id), 1.5 * S, 2.5 * S);
  assert.deepEqual(range.items.map(({ row, clip }) => [row, clip.start, clip.length / S, clip.offset / S]), [[0, 0, 1, 1.5], [1, 0, 1, 2.5]]);
  assert.equal(project.tracks[0].clips.length, 2, 'copying does not cut');
  const ids = M.paste(project, range, 20 * S, project.tracks[1].id);
  assert.equal(project.tracks.length, 3, 'a missing track was created');
  assert.deepEqual(ids.map((id) => at(project, id).start / S), [20, 20]);
  const [copy] = M.duplicate(project, ['a']);
  assert.equal(at(project, copy).start, 4 * S);
  at(project, copy).gain = -6;
  assert.equal(at(project, 'a').gain, 0);
  assert.equal(Object.keys(project.assets).length, 1);
});

test('speed and stretch keep the same audio in the clip', () => {
  const clip = at(session(), 'a');
  clip.fadeIn = S;
  M.setTiming(clip, { speed: 0.5 });
  assert.equal(clip.length, 8 * S);
  assert.equal(clip.fadeIn, 2 * S);
  M.setTiming(clip, { stretch: 0.5 });
  assert.equal(clip.length, 4 * S);
  assert.equal(M.sourceLength(clip), 4 * S);
  const project = session();
  M.scaleSpeed(project, [project.tracks[0].id], 2);
  assert.deepEqual(project.tracks[0].clips.map((item) => [item.start / S, item.length / S, item.speed]), [[0, 2, 2], [3, 1, 2]]);
});

test('crossfades are equal power, and reach for hidden audio when clips only touch', () => {
  const project = session();
  M.split(project, 2 * S, ['a']);
  const [left, right] = project.tracks[0].clips;
  assert.equal(M.crossfade(project, [left.id, right.id], 0.2 * S), 1);
  assert.equal(M.clipEnd(left) - right.start, 0.2 * S);
  for (let t = right.start; t < M.clipEnd(left); t += 480) {
    const a = M.clipFadeAt(left, t - left.start); const b = M.clipFadeAt(right, t - right.start);
    assert.ok(Math.abs(a * a + b * b - 1) < 1e-9);
  }
});

test('automation is a straight line between points and holds at the ends', () => {
  const lane = { on: true, points: [] };
  M.setPoint(lane, 2 * S, -12); M.setPoint(lane, S, 0); M.setPoint(lane, S, -6);
  assert.deepEqual(lane.points, [{ t: S, v: -6 }, { t: 2 * S, v: -12 }]);
  assert.deepEqual([0, 1.5 * S, 5 * S].map((t) => M.automationAt(lane.points, t)), [-6, -9, -12]);
  assert.equal(M.automationAt([], 0), null);
});

test('snapping picks the closest line for any edge that moves', () => {
  assert.deepEqual(M.snap([100, 1000], { reach: 20, points: [990, 500], grid: 0 }), { shift: -10, line: 990 });
  assert.deepEqual(M.snap([48010], { reach: 20, points: [], grid: 48000 }), { shift: -10, line: 48000 });
  assert.deepEqual(M.snap([300], { reach: 20, points: [500], grid: 0 }), { shift: 0, line: null });
});

test('time and bars read and write the same', () => {
  const project = session();
  assert.equal(M.formatTime(62.5 * S), '1:02.500');
  assert.equal(M.parseTime('1:02.5'), 62.5 * S);
  assert.equal(M.parseTime('0:01:02,500'), 62.5 * S);
  assert.equal(M.parseTime('abc'), null);
  assert.equal(M.formatBars(project, 2.5 * S), '2.2.00');
});

test('solo and mute follow buses', () => {
  const project = session();
  const bus = M.createTrack(project, 'bus'); project.tracks.push(bus);
  const [one, two] = project.tracks;
  one.output = bus.id;
  one.solo = true;
  assert.deepEqual(M.audible(project), { [one.id]: true, [two.id]: false, [bus.id]: true });
  one.solo = false; bus.solo = true;
  assert.deepEqual(M.audible(project), { [one.id]: true, [two.id]: false, [bus.id]: true });
  M.deleteTrack(project, bus.id);
  assert.equal(one.output, 'master');
});

test('undo and redo bring the project back, and slider drags are one step', () => {
  let project = session();
  const history = new M.History();
  const start = JSON.stringify(project);
  history.push(project, 'Move'); M.move(project, ['a'], S, 0);
  const moved = JSON.stringify(project);
  for (let i = 0; i < 20; i++) { history.push(project, 'Gain', 'gain:a'); at(project, 'a').gain = -i; }
  assert.equal(history.past.length, 2);
  let step = history.undo(project); project = step.project;
  assert.equal(step.label, 'Gain');
  assert.equal(JSON.stringify(project), moved);
  project = history.undo(project).project;
  assert.equal(JSON.stringify(project), start);
  assert.equal(history.undo(project), null);
  project = history.redo(project).project;
  assert.equal(JSON.stringify(project), moved);
  assert.ok(history.assets().has('song'));
  const small = new M.History(3000);
  for (let i = 0; i < 50; i++) small.push(project, `Step ${i}`);
  assert.ok(small.past.length < 5);
});

test('a saved project opens the same, and a damaged one cannot break the editor', () => {
  const project = session();
  project.tracks[0].fx.push({ id: 'f1', type: 'gain', enabled: false, params: { gain: 3 } });
  project.markers.push({ id: 'm1', t: S, name: 'Drop' });
  const text = JSON.stringify(project);
  assert.deepEqual(M.normalize(JSON.parse(text)), project);
  assert.throws(() => M.normalize({}), /not an Audio Editor project/);
  assert.throws(() => M.normalize({ ...project, version: 99 }), /newer version/);
  const bad = JSON.parse(text);
  bad.tracks[0].clips[0].offset = -5; bad.tracks[0].clips[0].length = 1e12; bad.tracks[0].clips[1].assetId = 'gone';
  bad.tracks[1].output = 'nowhere'; bad.tracks[1].id = '"><img>'; bad.tracks[1].volume = 'loud'; bad.bpm = 1e9;
  const fixed = M.normalize(bad);
  const [clip] = fixed.tracks[0].clips;
  assert.equal(fixed.tracks[0].clips.length, 1);
  assert.ok(clip.offset === 0 && clip.length === 10 * S);
  assert.equal(fixed.tracks[1].output, 'master');
  assert.match(fixed.tracks[1].id, /^t\w+$/);
  assert.equal(fixed.tracks[1].volume, -60);
  assert.equal(fixed.bpm, 400);
});

// ---------------- Stereo ----------------
function stereo() {
  const project = M.createProject('stereo'); const asset = project.assets.a = { id: 'a', name: 'Song', frames: 480000, channels: 2 };
  const track = M.createTrack(project, 'audio', 'Song'); project.tracks.push(track);
  track.clips.push(M.createClip(asset, 0, { length: 240000 }), M.createClip(asset, 240000, { offset: 240000, length: 240000 }));
  return { project, track, ids: track.clips.map((clip) => clip.id) };
}
const L = Float32Array.from([0.5, -0.25, 0.125]); const R = Float32Array.from([0.25, 0.5, -0.5]);
const heard = (clip) => M.heard(clip, [L, R]).map((channel) => [...channel]);

test('stereo: each mode plays what it says, and the usual one stores nothing', () => {
  const { track: { clips: [clip] } } = stereo();
  assert.deepEqual(M.matrix(clip), [[1, 0], [0, 1]]);
  M.setMode(clip, 'swap'); assert.deepEqual(heard(clip), [[...R], [...L]]);
  M.setMode(clip, 'mono'); assert.deepEqual(heard(clip)[0], [...L].map((value, i) => (value + R[i]) / 2)); assert.deepEqual(heard(clip)[0], heard(clip)[1]);
  M.setMode(clip, 'left'); assert.deepEqual(heard(clip), [[...L], [...L]]);
  M.setMode(clip, 'onlyRight'); assert.deepEqual(heard(clip)[1], [...R]); assert.ok(heard(clip)[0].every((value) => value === 0));
  Object.keys(M.MODES).forEach((mode) => assert.equal(M.modeOf(M.setMode(clip, mode)), mode));
  M.setMode(clip, 'stereo'); assert.equal(clip.sides, null);
  M.setSides(clip, (sides) => { sides[1].flip = true; sides[1].gain = 6; }); assert.ok(heard(clip)[1][0] < -0.49 && heard(clip)[0][0] === 0.5);
  M.swapSides(clip); M.swapSides(clip); assert.equal(M.sidesOf(clip)[1].gain, 6);
});

test('stereo: two tracks add up to the clip they came from, and join back into it', () => {
  const { project, ids } = stereo(); project.tracks[0].clips.forEach((clip) => { clip.gain = -3; }); const before = JSON.stringify(project.tracks[0].clips);
  assert.equal(M.splitSides(project, ids, false).length, 4); assert.deepEqual(project.tracks.map((track) => track.name), ['Song L', 'Song R']);
  const [a, b] = project.tracks.map((track) => heard(track.clips[0])); assert.deepEqual(a.map((side, c) => side.map((value, i) => value + b[c][i])), [[...L], [...R]]);
  const all = project.tracks.flatMap((track) => track.clips.map((clip) => clip.id));
  project.tracks[1].volume = -6; assert.equal(M.joinSides(project, project.tracks[0].id, project.tracks[1].id, all), false, 'another fader is another sound'); project.tracks[1].volume = 0;
  assert.equal(M.joinSides(project, project.tracks[0].id, project.tracks[1].id, all), true);
  assert.equal(project.tracks.length, 1); assert.equal(project.tracks[0].name, 'Song'); assert.equal(JSON.stringify(project.tracks[0].clips), before);
});

test('stereo: some clips split alone, as mono, and locked ones stay', () => {
  const { project, track, ids } = stereo(); track.clips[1].locked = true;
  M.splitSides(project, ids, true);
  assert.deepEqual(project.tracks.map((item) => item.clips.length), [2, 1]); assert.equal(track.name, 'Song');
  assert.equal(M.modeOf(track.clips[0]), 'left'); assert.equal(M.modeOf(project.tracks[1].clips[0]), 'right'); assert.equal(track.clips[1].sides, null);
});

test('stereo: one channel can be silent for part of the time', () => {
  const { project, track } = stereo();
  M.muteSide(project, [], 1, { from: 100000, to: 300000, tracks: [track.id] });
  assert.deepEqual(track.clips.map((clip) => [clip.start, M.sidesOf(clip)[1].off]), [[0, false], [100000, true], [240000, true], [300000, false]]);
  assert.ok(track.clips.every((clip) => !M.sidesOf(clip)[0].off));
});

test('stereo: sides are saved, and nonsense from a file is dropped', () => {
  const { project, track } = stereo(); M.setSides(track.clips[0], (sides) => { sides[0].gain = -4; }); track.clips[1].sides = [{ from: 'X' }, null];
  const opened = M.normalize(M.copy(project)).tracks[0].clips; assert.deepEqual(opened[0].sides, track.clips[0].sides); assert.equal(opened[1].sides, null);
});

// ---------------- The volume line of a clip ----------------
const lined = () => { const made = stereo(); const [clip] = made.track.clips; [[48000, 0], [96000, -20], [192000, -10]].forEach(([t, v]) => M.bend(clip, t, v)); return { ...made, clip }; };
const levels = (project, times) => times.map((t) => { const clip = project.tracks[0].clips.find((item) => item.start <= t && M.clipEnd(item) > t); return Math.round(M.envelopeAt(clip, t - clip.start) * 1000) / 1000; });

test('volume line: straight in dB, flat before and after, and none is 0 dB', () => {
  const { clip, track } = lined();
  assert.deepEqual([0, 48000, 72000, 96000, 144000, 200000].map((t) => M.envelopeAt(clip, t)), [0, 0, -10, -20, -15, -10]);
  assert.equal(M.envelopeAt(track.clips[1], 100), 0);
  M.bend(clip, 1e9, 99); assert.deepEqual(clip.envelope[clip.envelope.length - 1], { t: clip.length, v: 12 });
});

test('volume line: splitting, trimming, moving and undoing a trim keep the level of every moment', () => {
  const { project, clip } = lined(); const times = [10000, 60000, 80000, 100000, 150000, 230000]; const before = levels(project, times);
  M.split(project, 70000, [clip.id]); M.split(project, 120000, [project.tracks[0].clips[1].id]); assert.deepEqual(levels(project, times), before);
  const [, middle] = project.tracks[0].clips; M.trim(project, middle, 'start', 90000); assert.equal(levels(project, [100000])[0], before[3]);
  M.trim(project, middle, 'start', 70000); assert.deepEqual(levels(project, times), before);
});

test('volume line: it stretches with the speed', () => {
  const { clip } = lined(); M.setTiming(clip, { speed: 2 });
  assert.deepEqual([24000, 48000, 72000].map((t) => M.envelopeAt(clip, t)), [0, -20, -15]);
});

test('volume line: one part moves alone', () => {
  const { track: { clips: [clip] } } = stereo();
  M.bendPart(clip, 50000, 100000).forEach((point) => { point.v = -12; });
  assert.deepEqual([0, 50000, 60000, 90000, 100000, 200000].map((t) => M.envelopeAt(clip, t)), [0, 0, -12, -12, 0, 0]);
  clip.envelope.slice().forEach((point) => M.unbend(clip, point)); assert.equal(clip.envelope, null);
});

test('volume line: saved, sorted and cleaned when a project opens', () => {
  const { project, clip } = lined(); clip.envelope.push({ t: 10, v: -99 }, { t: 'x', v: 1 }, null);
  const [opened, other] = M.normalize(M.copy(project)).tracks[0].clips;
  assert.deepEqual(opened.envelope[0], { t: 10, v: -60 }); assert.equal(opened.envelope.length, 4); assert.equal(other.envelope, null);
});

test('regions: named, sorted, scaled out of a cut and gone when nothing is left', () => {
  const { project, track } = stereo(); M.addRegion(project, 200000, 100000, 'Refrão'); M.addRegion(project, 1000, 5000); project.markers.push({ id: 'm1', t: 300000, name: 'x' }); M.sortMarkers(project);
  assert.deepEqual(project.markers.map((item) => [item.t, item.end, item.name]), [[1000, 5000, '2'], [100000, 200000, 'Refrão'], [300000, undefined, 'x']]);
  assert.equal(M.addRegion(project, 1000, 5000), project.markers[0], 'the same time twice is one region');
  const opened = M.normalize(M.copy(project)); assert.deepEqual(opened.markers.map((item) => item.end), [5000, 200000, undefined]);
  M.removeRange(project, [track.id], 0, 150000, true);
  assert.deepEqual(project.markers.map((item) => [item.t, item.end]), [[0, 50000], [150000, undefined]]);
  assert.deepEqual(M.regionsOf(project).map((item) => item.name), ['Refrão']);
});

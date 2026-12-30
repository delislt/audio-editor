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

'use strict';

// The Studio project: tracks, clips, edits and undo. Pure data, no browser.
// Every position and length is a whole number of frames at RATE, whatever the
// sample rate of the files or the device, so edits are exact and a project
// opens the same everywhere. Clips point to files ("assets") and never copy
// audio: splitting, moving or duplicating a clip costs a few bytes.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.StudioModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const RATE = 48000;
  const VERSION = 1;
  const MIN_CLIP = 480; // 10 ms
  const COLORS = ['#8b5cf6', '#22d3ee', '#f43f5e', '#f59e0b', '#10b981', '#6366f1', '#ec4899', '#84cc16'];

  let counter = 0;
  const uid = (prefix) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const clamp = (value, min, max) => { const n = Number(value); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; };
  const frames = (seconds) => Math.round(seconds * RATE);
  const seconds = (value) => value / RATE;
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const dbToGain = (db) => (db <= -60 ? 0 : Math.pow(10, db / 20));

  // What new tracks are called; the studio changes them with the language.
  const NAMES = { audio: 'Track', bus: 'Bus' };

  function createProject(name) {
    return {
      format: 'audio-editor-project', version: VERSION, id: uid('p'), name: name || 'Untitled project', createdAt: Date.now(), updatedAt: Date.now(),
      rate: RATE, bpm: 120, beatsPerBar: 4, speed: 1, tracks: [], assets: {}, markers: [],
      loop: { on: false, start: 0, end: 0 },
      master: { id: 'master', volume: 0, fx: [], limiter: { enabled: false, ceiling: -1 }, automation: {} },
      metadata: {},
    };
  }

  function createTrack(project, type, name) {
    const bus = type === 'bus';
    const same = project.tracks.filter((track) => track.type === (bus ? 'bus' : 'audio')).length + 1;
    return {
      id: uid('t'), type: bus ? 'bus' : 'audio', name: name || `${bus ? NAMES.bus : NAMES.audio} ${same}`, color: COLORS[project.tracks.length % COLORS.length],
      volume: 0, gain: 0, pan: 0, speed: 1, mute: false, solo: false, arm: false, locked: false, collapsed: false, height: 92, spectral: false,
      output: 'master', sends: [], group: '', fx: [], automation: {}, clips: [], frozen: null,
    };
  }

  function createClip(asset, start, options) {
    return Object.assign({
      id: uid('c'), assetId: asset.id, name: asset.name, start: Math.max(0, Math.round(start)), offset: 0, length: asset.frames,
      gain: 0, fadeIn: 0, fadeOut: 0, fadeInCurve: 'smooth', fadeOutCurve: 'smooth',
      speed: 1, pitch: 0, fineTune: 0, stretch: 1, reverse: false, color: '', locked: false, muted: false, fx: [], sides: null, envelope: null,
    }, options || {});
  }

  // ---------------- The two sides of a clip ----------------
  // What the left and the right side play: a channel of the file ('L', 'R'),
  // both mixed ('M') or nothing (''), each with its own volume, mute and phase.
  // Null, the usual case, is the file as it is.
  const SIDE = { gain: 0, off: false, flip: false };
  const MODES = { stereo: 'LR', swap: 'RL', left: 'LL', right: 'RR', mono: 'MM', onlyLeft: 'L-', onlyRight: '-R' };
  const sidesOf = (clip) => (clip.sides || ['L', 'R'].map((from) => ({ from, ...SIDE })));
  const modeOf = (clip) => { const now = sidesOf(clip).map((side) => side.from || '-').join(''); return Object.keys(MODES).find((mode) => MODES[mode] === now) || 'custom'; };
  // Changes the sides and forgets them when nothing is left to say.
  function setSides(clip, change) {
    const sides = copy(sidesOf(clip)); const next = change(sides) || sides;
    clip.sides = next.every((side, i) => side.from === 'LR'[i] && !side.gain && !side.off && !side.flip) ? null : next;
    return clip;
  }
  const setMode = (clip, mode) => setSides(clip, (sides) => { [...MODES[mode]].forEach((from, i) => { sides[i].from = from === '-' ? '' : from; }); });
  const swapSides = (clip) => setSides(clip, ([left, right]) => [right, left]);
  // How much of each channel reaches each side: [[L to L, R to L], [L to R, R to R]].
  function matrix(clip) {
    return sidesOf(clip).map(({ from, gain, off, flip }) => { const level = off ? 0 : dbToGain(gain) * (flip ? -1 : 1); return from === 'M' ? [level / 2, level / 2] : [from === 'L' ? level : 0, from === 'R' ? level : 0]; });
  }
  // The channels as this clip plays them, without its gain, fades and effects.
  function heard(clip, channels) {
    if (!clip.sides) return channels;
    const left = channels[0]; const right = channels[1] || left;
    return matrix(clip).map(([a, b]) => left.map((value, i) => value * a + right[i] * b));
  }

  // Puts the two sides of clips on two tracks. With `mono` each one plays in the
  // middle; without it they stay where they were, so the sum is the same sound.
  function splitSides(project, ids, mono) {
    const made = [];
    project.tracks.slice().filter((track) => track.type === 'audio' && !track.locked && !track.frozen).forEach((track) => {
      const places = track.clips.map((clip, i) => (ids.includes(clip.id) && !clip.locked ? i : -1)).filter((i) => i >= 0); if (!places.length) return;
      const whole = places.length === track.clips.length; const { name } = track;
      const other = duplicateTrack(project, track.id); const twins = places.map((i) => other.clips[i]); other.clips = twins;
      const none = { from: '', ...SIDE }; const own = places.map((i) => track.clips[i]);
      own.forEach((clip) => setSides(clip, ([left]) => [left, mono ? { ...left } : { ...none }]));
      twins.forEach((clip) => setSides(clip, ([, right]) => [mono ? { ...right } : { ...none }, right]));
      if (whole) track.name = `${name} L`; other.name = `${name} R`;
      made.push(...own.map((clip) => clip.id), ...twins.map((clip) => clip.id));
    });
    return made;
  }

  // The other way round, without making new audio: when every clip of the first
  // track is the left side of a clip of the second. False when it is not so.
  function joinSides(project, firstId, secondId, ids) {
    const first = trackOf(project, firstId); const second = trackOf(project, secondId);
    const strip = (track) => JSON.stringify([track.volume, track.gain, track.pan, track.mute, track.output, track.sends, track.fx.map(({ type, enabled, params }) => [type, enabled, params]), Object.values(track.automation)]);
    const sound = (clip) => JSON.stringify([clip.assetId, clip.start, clip.offset, clip.length, clip.gain, clip.fadeIn, clip.fadeOut, clip.fadeInCurve, clip.fadeOutCurve, clip.speed, clip.pitch, clip.fineTune, clip.stretch, clip.reverse, clip.muted, clip.envelope, clip.fx.map(({ type, enabled, params }) => [type, enabled, params])]);
    const a = first.clips.filter((clip) => ids.includes(clip.id)); const b = second.clips.filter((clip) => ids.includes(clip.id));
    if (!a.length || a.length !== b.length || strip(first) !== strip(second) || a.some((clip, i) => sound(clip) !== sound(b[i]) || sidesOf(clip)[1].from || sidesOf(b[i])[0].from)) return false;
    a.forEach((clip, i) => setSides(clip, ([left]) => [left, copy(sidesOf(b[i])[1])]));
    second.clips = second.clips.filter((clip) => !b.includes(clip));
    if (!second.clips.length) deleteTrack(project, secondId);
    if (/ L$/.test(first.name) && second.name === first.name.replace(/L$/, 'R')) first.name = first.name.slice(0, -2);
    return true;
  }

  // Silences one side of the clips, or only of the part between two frames.
  function muteSide(project, ids, side, range) {
    let chosen = ids;
    if (range) {
      const all = () => project.tracks.filter((track) => range.tracks.includes(track.id) && !track.locked && !track.frozen).flatMap((track) => track.clips.filter((clip) => !clip.locked && clip.start < range.to && clipEnd(clip) > range.from));
      [range.from, range.to].forEach((at) => { const under = all().map((clip) => clip.id); if (under.length) split(project, at, under); });
      chosen = all().filter((clip) => clip.start >= range.from - 1 && clipEnd(clip) <= range.to + 1).map((clip) => clip.id);
    }
    const clips = pick(project, chosen).map(({ clip }) => clip); const off = clips.some((clip) => !sidesOf(clip)[side].off);
    clips.forEach((clip) => setSides(clip, (sides) => { sides[side].off = off; }));
    return chosen;
  }

  // ---------------- The volume line of a clip ----------------
  // Points in dB, in frames from the start of the clip. They stay with the sound
  // under them, so some may lie before or after what the clip shows now.
  const envelopeAt = (clip, t) => (clip.envelope && clip.envelope.length ? automationAt(clip.envelope, t) : 0);
  const shiftEnvelope = (clip, by) => { if (clip.envelope) clip.envelope.forEach((point) => { point.t += by; }); };
  function bend(clip, t, v) {
    const lane = { points: clip.envelope || [] }; const point = setPoint(lane, clamp(t, 0, clip.length), clamp(v, -60, 12)); clip.envelope = lane.points; return point;
  }
  function unbend(clip, point) { clip.envelope = (clip.envelope || []).filter((other) => other !== point); if (!clip.envelope.length) clip.envelope = null; }
  // Points that let one part move by itself: a short slope at each end.
  function bendPart(clip, from, to) {
    const a = Math.round(clamp(from, 0, clip.length)); const b = Math.round(clamp(to, 0, clip.length)); if (b - a < 100) return [];
    const slope = Math.min(RATE / 50, Math.floor((b - a) / 4)); const levels = [a, a + slope, b - slope, b].map((t) => [t, envelopeAt(clip, t)]);
    clip.envelope = (clip.envelope || []).filter((point) => point.t <= a || point.t >= b || (point.t > a + slope && point.t < b - slope));
    levels.forEach(([t, v], i) => { if ((i === 0 && a === 0) || (i === 3 && b === clip.length)) return; bend(clip, t, v); });
    return clip.envelope.filter((point) => point.t >= a + slope && point.t <= b - slope);
  }

  // ---------------- Clip geometry ----------------
  // Source frames used per frame of timeline. `speed` works like a tape (it
  // changes the pitch too); `stretch` makes the clip longer and keeps the pitch.
  const clipRate = (clip) => clip.speed / clip.stretch;
  const clipEnd = (clip) => clip.start + clip.length;
  const sourceLength = (clip) => clip.length * clipRate(clip);
  const trackOf = (project, id) => project.tracks.find((track) => track.id === id) || null;
  const assetOf = (project, clip) => project.assets[clip.assetId] || { frames: clip.offset + sourceLength(clip) };

  function find(project, clipId) {
    for (const track of project.tracks) {
      const index = track.clips.findIndex((clip) => clip.id === clipId);
      if (index >= 0) return { track, clip: track.clips[index], index };
    }
    return null;
  }

  function eachClip(project, visit) { project.tracks.forEach((track) => track.clips.forEach((clip) => visit(clip, track))); }
  const sortClips = (track) => { track.clips.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1)); };
  const editable = (found) => Boolean(found && !found.track.locked && !found.clip.locked && !found.track.frozen);
  const pick = (project, ids) => ids.map((id) => find(project, id)).filter(editable);

  function projectEnd(project) {
    let end = 0;
    eachClip(project, (clip) => { end = Math.max(end, clipEnd(clip)); });
    return end;
  }

  function limitFades(clip) {
    clip.fadeIn = Math.round(clamp(clip.fadeIn, 0, clip.length));
    clip.fadeOut = Math.round(clamp(clip.fadeOut, 0, clip.length - clip.fadeIn));
  }

  // Moves one edge of a clip. The audio under it does not move.
  function trim(project, clip, edge, to) {
    const rate = clipRate(clip);
    const total = assetOf(project, clip).frames;
    const end = clipEnd(clip);
    // Source audio still hidden before and after what the clip shows.
    const before = clip.offset;
    const after = Math.max(0, total - clip.offset - sourceLength(clip));
    if (edge === 'start') {
      const hidden = clip.reverse ? after : before;
      const start = Math.round(clamp(to, Math.max(0, clip.start - Math.floor(hidden / rate)), end - MIN_CLIP));
      const delta = start - clip.start;
      if (!clip.reverse) clip.offset = Math.max(0, clip.offset + delta * rate);
      shiftEnvelope(clip, -delta);
      clip.start = start;
      clip.length = end - start;
    } else {
      const hidden = clip.reverse ? before : after;
      const next = Math.round(clamp(to, clip.start + MIN_CLIP, end + Math.floor(hidden / rate)));
      if (clip.reverse) clip.offset = Math.max(0, clip.offset - (next - end) * rate);
      clip.length = next - clip.start;
    }
    limitFades(clip);
    return clip;
  }

  // Splits one clip and returns the right half, or null when `at` misses it.
  function splitOne(track, clip, at) {
    if (at <= clip.start + 1 || at >= clipEnd(clip) - 1) return null;
    const left = at - clip.start;
    const rate = clipRate(clip);
    const right = copy(clip);
    right.id = uid('c');
    right.fx.forEach((fx) => { fx.id = uid('f'); });
    right.start = at;
    shiftEnvelope(right, -left);
    right.length = clip.length - left;
    right.fadeIn = 0;
    if (clip.reverse) clip.offset += right.length * rate; else right.offset += left * rate;
    clip.length = left;
    clip.fadeOut = 0;
    limitFades(clip);
    limitFades(right);
    track.clips.push(right);
    sortClips(track);
    return right;
  }

  // Splits the given clips at a frame, or every unlocked clip under it.
  function split(project, at, ids) {
    const targets = ids && ids.length ? pick(project, ids) : project.tracks.filter((track) => !track.locked && !track.frozen).flatMap((track) => track.clips.filter((clip) => !clip.locked).map((clip) => ({ track, clip })));
    return targets.map(({ track, clip }) => splitOne(track, clip, Math.round(at))).filter(Boolean).map((clip) => clip.id);
  }

  // Moves clips together. `rows` moves them up or down between audio tracks.
  function move(project, ids, delta, rows) {
    const found = pick(project, ids);
    if (!found.length) return 0;
    const first = Math.min(...found.map(({ clip }) => clip.start));
    const shift = Math.max(-first, Math.round(delta)) + 0; // never -0
    const lanes = project.tracks.filter((track) => track.type === 'audio');
    let step = Math.trunc(rows || 0);
    if (step) {
      const places = found.map(({ track }) => lanes.indexOf(track));
      step = clamp(step, -Math.min(...places), lanes.length - 1 - Math.max(...places));
      if (found.some(({ track }) => { const target = lanes[lanes.indexOf(track) + step]; return !target || target.locked || target.frozen; })) step = 0;
    }
    found.forEach(({ track, clip }) => {
      clip.start += shift;
      if (!step) return;
      const target = lanes[lanes.indexOf(track) + step];
      track.clips.splice(track.clips.indexOf(clip), 1);
      target.clips.push(clip);
    });
    project.tracks.forEach(sortClips);
    return shift;
  }

  function cloneClip(clip, start) {
    const next = copy(clip);
    next.id = uid('c');
    next.fx.forEach((fx) => { fx.id = uid('f'); });
    if (start !== undefined) next.start = Math.max(0, Math.round(start));
    return next;
  }

  // Copies clips right after the group they form.
  function duplicate(project, ids, delta) {
    const found = ids.map((id) => find(project, id)).filter((item) => item && !item.track.locked && !item.track.frozen);
    if (!found.length) return [];
    const from = Math.min(...found.map(({ clip }) => clip.start));
    const to = Math.max(...found.map(({ clip }) => clipEnd(clip)));
    const shift = delta === undefined ? to - from : delta;
    return found.map(({ track, clip }) => { const next = cloneClip(clip, clip.start + shift); next.locked = false; track.clips.push(next); sortClips(track); return next.id; });
  }

  // Later clips, markers and automation of a track move left by `gap`.
  function closeGap(track, at, gap) {
    track.clips.forEach((clip) => { if (clip.start >= at && !clip.locked) clip.start = Math.max(0, clip.start - gap); });
    Object.values(track.automation).forEach((lane) => {
      lane.points = lane.points.filter((point) => point.t < at - gap || point.t >= at).map((point) => (point.t >= at ? { ...point, t: point.t - gap } : point));
    });
  }

  function remove(project, ids, ripple) {
    const found = pick(project, ids);
    // From the end, so earlier positions stay right while gaps close.
    found.sort((a, b) => b.clip.start - a.clip.start).forEach(({ track, clip }) => {
      track.clips.splice(track.clips.indexOf(clip), 1);
      if (!ripple) return;
      // The gap ends where another clip still covers it.
      const covered = track.clips.filter((other) => other.start < clipEnd(clip) && clipEnd(other) > clip.start);
      const from = Math.max(clip.start, ...covered.filter((other) => other.start <= clip.start).map(clipEnd));
      const to = Math.min(clipEnd(clip), ...covered.filter((other) => other.start > clip.start).map((other) => other.start));
      if (to > from) closeGap(track, clipEnd(clip), to - from);
    });
    return found.length;
  }

  // Cuts a span of time out of tracks. With ripple the rest moves left.
  function removeRange(project, trackIds, from, to, ripple) {
    const start = Math.round(Math.min(from, to));
    const end = Math.round(Math.max(from, to));
    if (end - start < 1) return 0;
    let changed = 0;
    project.tracks.filter((track) => trackIds.includes(track.id) && !track.locked && !track.frozen).forEach((track) => {
      track.clips.slice().filter((clip) => !clip.locked).forEach((clip) => { if (clip.start < start && clipEnd(clip) > start) splitOne(track, clip, start); });
      track.clips.slice().filter((clip) => !clip.locked).forEach((clip) => { if (clip.start < end && clipEnd(clip) > end) splitOne(track, clip, end); });
      const before = track.clips.length;
      track.clips = track.clips.filter((clip) => clip.locked || clip.start < start || clipEnd(clip) > end);
      changed += before - track.clips.length;
      if (ripple) { closeGap(track, end, end - start); changed += 1; }
    });
    if (ripple && project.tracks.filter((track) => track.type === 'audio').every((track) => trackIds.includes(track.id))) {
      // A region shrinks by what left it, and goes when nothing is left.
      const after = (t) => (t <= start ? t : t >= end ? t - (end - start) : start);
      project.markers = project.markers.filter((marker) => (marker.end ? after(marker.end) > after(marker.t) : marker.t < start || marker.t >= end)).map((marker) => ({ ...marker, t: after(marker.t), ...(marker.end ? { end: after(marker.end) } : {}) }));
    }
    return changed;
  }

  // What a span of time holds, as loose clips that can be pasted.
  function copyRange(project, trackIds, from, to) {
    const items = [];
    const lanes = project.tracks.filter((track) => trackIds.includes(track.id));
    lanes.forEach((track, row) => track.clips.forEach((clip) => {
      if (clip.start >= to || clipEnd(clip) <= from) return;
      const piece = { clips: [copy(clip)] };
      let target = piece.clips[0];
      if (target.start < from) target = splitOne(piece, target, from) || target;
      if (clipEnd(target) > to) splitOne(piece, target, to);
      items.push({ row, clip: { ...target, start: target.start - from } });
    }));
    return items.length ? { items, length: to - from } : null;
  }

  function copyClips(project, ids) {
    const found = ids.map((id) => find(project, id)).filter(Boolean);
    if (!found.length) return null;
    const from = Math.min(...found.map(({ clip }) => clip.start));
    const lanes = project.tracks.filter((track) => track.type === 'audio');
    const top = Math.min(...found.map(({ track }) => lanes.indexOf(track)));
    return {
      items: found.map(({ track, clip }) => ({ row: lanes.indexOf(track) - top, clip: { ...copy(clip), start: clip.start - from } })),
      length: Math.max(...found.map(({ clip }) => clipEnd(clip))) - from,
    };
  }

  // Pastes at a frame, from the given track down. Missing tracks are created.
  function paste(project, clipboard, at, trackId, ripple) {
    if (!clipboard) return [];
    const lanes = () => project.tracks.filter((track) => track.type === 'audio' && !track.locked && !track.frozen);
    const first = Math.max(0, lanes().findIndex((track) => track.id === trackId));
    const rows = Math.max(...clipboard.items.map(({ row }) => row)) + 1;
    while (lanes().length < first + rows) project.tracks.push(createTrack(project, 'audio'));
    const targets = lanes();
    const start = Math.round(at);
    if (ripple) {
      targets.slice(first, first + rows).forEach((track) => {
        track.clips.slice().forEach((clip) => { if (clip.start < start && clipEnd(clip) > start) splitOne(track, clip, start); });
        track.clips.forEach((clip) => { if (clip.start >= start && !clip.locked) clip.start += clipboard.length; });
      });
    }
    return clipboard.items.map(({ row, clip }) => {
      const next = cloneClip(clip, clip.start + start);
      next.locked = false;
      const track = targets[first + row];
      track.clips.push(next);
      sortClips(track);
      return next.id;
    });
  }

  // Opens an empty stretch: what comes after `at` moves right by `length`.
  function insertTime(project, trackIds, at, length) {
    const start = Math.round(at); const size = Math.round(length); if (size < 1) return 0; let moved = 0; const push = (point) => (point.t >= start ? { ...point, t: point.t + size } : point);
    project.tracks.filter((track) => trackIds.includes(track.id) && !track.locked && !track.frozen).forEach((track) => {
      track.clips.slice().forEach((clip) => { if (!clip.locked && clip.start < start && clipEnd(clip) > start) splitOne(track, clip, start); });
      track.clips.forEach((clip) => { if (clip.start >= start && !clip.locked) { clip.start += size; moved += 1; } }); Object.values(track.automation).forEach((lane) => { lane.points = lane.points.map(push); });
    });
    if (project.tracks.filter((track) => track.type === 'audio').every((track) => trackIds.includes(track.id))) project.markers = project.markers.map((marker) => ({ ...push(marker), ...(marker.end ? { end: marker.end > start ? marker.end + size : marker.end } : {}) }));
    return moved;
  }

  // Volume points that lower a track by `amount` dB during some stretches.
  // `parts` are in frames; `down` and `up` are how long each slope takes.
  function duckPoints(parts, { amount, down, up }) {
    const joined = []; parts.forEach(([from, to]) => { const last = joined[joined.length - 1]; if (last && from - last[1] <= down + up) last[1] = Math.max(last[1], to); else joined.push([from, to]); });
    return joined.flatMap(([from, to]) => { const early = Math.max(0, from - down); return [...(from > 0 ? [{ t: early, v: 0 }] : []), { t: Math.max(from > 0 ? early + 1 : 0, from), v: amount }, { t: to, v: amount }, { t: to + up, v: 0 }]; }).map(({ t, v }) => ({ t: Math.round(t), v }));
  }

  // Changes how a clip plays and keeps the same audio in it.
  function setTiming(clip, changes) {
    const used = sourceLength(clip);
    const before = clip.length;
    if (changes.speed !== undefined) clip.speed = clamp(changes.speed, 0.25, 4);
    if (changes.stretch !== undefined) clip.stretch = clamp(changes.stretch, 0.25, 4);
    clip.length = Math.max(MIN_CLIP, Math.round(used / clipRate(clip)));
    const ratio = clip.length / before;
    clip.fadeIn *= ratio; clip.fadeOut *= ratio;
    if (clip.envelope) clip.envelope.forEach((point) => { point.t *= ratio; });
    limitFades(clip);
    return clip;
  }

  // Tape speed for whole tracks: clips change speed and everything around them
  // keeps its place in the music.
  function scaleSpeed(project, trackIds, factor) {
    project.tracks.filter((track) => trackIds.includes(track.id) && !track.locked).forEach((track) => {
      track.clips.forEach((clip) => { const start = clip.start; setTiming(clip, { speed: clip.speed * factor }); clip.start = Math.round(start / factor); });
      Object.values(track.automation).forEach((lane) => lane.points.forEach((point) => { point.t = Math.round(point.t / factor); }));
      sortClips(track);
    });
  }

  // Fades neighbours into each other where they overlap. Clips that only touch
  // are extended first when there is hidden audio to use.
  function crossfade(project, ids, wanted) {
    let count = 0;
    project.tracks.forEach((track) => {
      if (track.locked || track.frozen) return;
      const chosen = track.clips.filter((clip) => ids.includes(clip.id) && !clip.locked);
      for (let i = 1; i < chosen.length; i++) {
        const a = chosen[i - 1];
        const b = chosen[i];
        if (clipEnd(a) - b.start < 2 && b.start - clipEnd(a) < 2 && wanted) {
          trim(project, a, 'end', clipEnd(a) + Math.round(wanted / 2));
          trim(project, b, 'start', b.start - Math.round(wanted / 2));
        }
        const overlap = Math.min(clipEnd(a) - b.start, a.length - a.fadeIn, b.length - b.fadeOut);
        if (overlap < 2) continue;
        a.fadeOut = overlap; b.fadeIn = overlap; a.fadeOutCurve = 'smooth'; b.fadeInCurve = 'smooth';
        count += 1;
      }
    });
    return count;
  }

  // ---------------- Fades and automation ----------------
  // `x` runs from silence (0) to full level (1).
  const FADES = {
    linear: (x) => x,
    smooth: (x) => Math.sin(x * Math.PI / 2), // equal power: right for crossfades
    slow: (x) => x * x,
    fast: (x) => Math.sqrt(x),
  };
  const fadeGain = (curve, x) => (FADES[curve] || FADES.smooth)(clamp(x, 0, 1));

  function clipFadeAt(clip, at) {
    let gain = 1;
    if (clip.fadeIn > 0 && at < clip.fadeIn) gain *= fadeGain(clip.fadeInCurve, at / clip.fadeIn);
    if (clip.fadeOut > 0 && at > clip.length - clip.fadeOut) gain *= fadeGain(clip.fadeOutCurve, (clip.length - at) / clip.fadeOut);
    return gain;
  }

  function automationAt(points, t) {
    if (!points || !points.length) return null;
    if (t <= points[0].t) return points[0].v;
    const last = points[points.length - 1];
    if (t >= last.t) return last.v;
    let low = 0;
    let high = points.length - 1;
    while (high - low > 1) { const middle = (low + high) >> 1; if (points[middle].t <= t) low = middle; else high = middle; }
    const a = points[low];
    const b = points[high];
    return b.t === a.t ? b.v : a.v + (b.v - a.v) * (t - a.t) / (b.t - a.t);
  }

  function setPoint(lane, t, v, replace) {
    const at = Math.max(0, Math.round(t));
    if (replace) lane.points = lane.points.filter((point) => point !== replace);
    lane.points = lane.points.filter((point) => point.t !== at);
    const point = { t: at, v };
    lane.points.push(point);
    lane.points.sort((a, b) => a.t - b.t);
    return point;
  }

  // ---------------- Markers and regions ----------------
  // A region is a marker with an end.
  const sortMarkers = (project) => { project.markers.sort((a, b) => a.t - b.t || (a.end || 0) - (b.end || 0)); };
  const regionsOf = (project) => project.markers.filter((marker) => marker.end);
  function addRegion(project, from, to, name) {
    const region = { id: uid('m'), t: Math.max(0, Math.round(Math.min(from, to))), end: Math.round(Math.max(from, to)), name: String(name || regionsOf(project).length + 1).slice(0, 60) }; if (region.end - region.t < 2) return null;
    const same = !name && project.markers.find((marker) => marker.t === region.t && marker.end === region.end); if (same) return same;
    project.markers.push(region); sortMarkers(project); return region;
  }

  // ---------------- Snapping and the ruler ----------------
  const beatFrames = (project) => RATE * 60 / project.bpm;

  // The ruler step for a zoom level: at least `gap` pixels between lines.
  function gridStep(project, framesPerPixel, gap, musical) {
    const least = framesPerPixel * gap;
    if (musical) {
      const beat = beatFrames(project);
      const bar = beat * project.beatsPerBar;
      return [beat / 8, beat / 4, beat / 2, beat, bar, bar * 2, bar * 4, bar * 8, bar * 16, bar * 32, bar * 64, bar * 128].find((step) => step >= least) || bar * 256;
    }
    return [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800].map((value) => value * RATE).find((step) => step >= least) || 3600 * RATE;
  }

  // The closest candidate within reach, or null.
  function nearest(value, candidates, reach) {
    let best = null;
    let distance = reach;
    candidates.forEach((candidate) => { const d = Math.abs(candidate - value); if (d <= distance) { distance = d; best = candidate; } });
    return best;
  }

  // Snaps any of `edges` (positions that move together). Returns the shift to
  // add and the line it stuck to.
  function snap(edges, options) {
    let best = { shift: 0, line: null };
    let distance = options.reach + 1e-6;
    edges.forEach((edge) => {
      const candidates = options.points.slice();
      if (options.grid) candidates.push(Math.round(edge / options.grid) * options.grid);
      const hit = nearest(edge, candidates, options.reach);
      if (hit !== null && Math.abs(hit - edge) < distance) { distance = Math.abs(hit - edge); best = { shift: hit - edge, line: hit }; }
    });
    return best;
  }

  function snapPoints(project, options) {
    const points = [];
    if (options.clips) eachClip(project, (clip) => { if (!(options.skip || []).includes(clip.id)) points.push(clip.start, clipEnd(clip)); });
    if (options.playhead !== undefined) points.push(options.playhead);
    if (options.markers) project.markers.forEach((marker) => { points.push(marker.t); if (marker.end) points.push(marker.end); });
    if (options.clips) points.push(0);
    return points;
  }

  function formatTime(value, precise) {
    const total = Math.max(0, value / RATE);
    const ms = Math.round(total * 1000);
    const minutes = Math.floor(ms / 60000);
    const rest = Math.floor((ms % 60000) / 1000);
    const text = `${minutes}:${String(rest).padStart(2, '0')}`;
    return precise === false ? text : `${text}.${String(ms % 1000).padStart(3, '0')}`;
  }

  function formatBars(project, value, short) {
    const beat = beatFrames(project);
    const total = Math.max(0, value / beat + 1e-6);
    const beats = Math.floor(total);
    const bar = Math.floor(beats / project.beatsPerBar) + 1;
    const text = `${bar}.${beats % project.beatsPerBar + 1}`;
    return short ? text : `${text}.${String(Math.floor((total - beats) * 100)).padStart(2, '0')}`;
  }

  // "1:02.5", "62.5" or "0:01:02.500" to frames; null when it is not a time.
  function parseTime(text) {
    const clean = String(text).trim().replace(',', '.');
    if (!/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(clean)) return null;
    return frames(clean.split(':').reduce((total, part) => total * 60 + Number(part), 0));
  }

  // ---------------- What plays ----------------
  // Mute and solo, following the routing: soloing a bus keeps what feeds it,
  // soloing a track keeps the buses it goes through.
  function audible(project) {
    const result = {};
    const any = project.tracks.some((track) => track.solo);
    project.tracks.forEach((track) => {
      let on = !track.mute;
      if (on && any && !track.solo) {
        on = track.type === 'bus'
          ? project.tracks.some((other) => other.solo && (other.output === track.id || other.sends.some((send) => send.to === track.id)))
          : project.tracks.some((other) => other.type === 'bus' && other.solo && (track.output === other.id || track.sends.some((send) => send.to === other.id)));
      }
      result[track.id] = on;
    });
    return result;
  }

  // Tracks in the same group change together.
  function groupOf(project, track) { return track.group ? project.tracks.filter((other) => other.group === track.group) : [track]; }

  function deleteTrack(project, id) {
    project.tracks = project.tracks.filter((track) => track.id !== id);
    project.tracks.forEach((track) => { if (track.output === id) track.output = 'master'; track.sends = track.sends.filter((send) => send.to !== id); });
  }

  function duplicateTrack(project, id) {
    const source = trackOf(project, id);
    const next = copy(source);
    next.id = uid('t');
    const names = {};
    next.fx.forEach((fx) => { const old = fx.id; fx.id = uid('f'); names[old] = fx.id; });
    next.automation = Object.fromEntries(Object.entries(next.automation).map(([key, lane]) => [key.replace(/^fx:([^:]+):/, (_, fx) => `fx:${names[fx] || fx}:`), lane]));
    next.clips = next.clips.map((clip) => cloneClip(clip));
    next.solo = false; next.arm = false;
    project.tracks.splice(project.tracks.indexOf(source) + 1, 0, next);
    return next;
  }

  const usedAssets = (project) => {
    const used = new Set();
    project.tracks.forEach((track) => { track.clips.forEach((clip) => used.add(clip.assetId)); if (track.frozen) used.add(track.frozen.assetId); });
    return used;
  };

  // ---------------- Undo ----------------
  // Each step is the project as text. There is no audio in it, so a step is a
  // few kilobytes; the oldest go first when the total passes the budget.
  class History {
    constructor(limit) { this.limit = limit || 24 * 1024 * 1024; this.past = []; this.future = []; this.key = ''; this.at = 0; }

    // Call before a change. Changes with the same key in quick succession, such
    // as dragging a slider, are one step.
    push(project, label, key) {
      const now = Date.now();
      if (key && key === this.key && now - this.at < 1200 && this.past.length) { this.at = now; return; }
      this.key = key || ''; this.at = now;
      this.past.push({ label, text: JSON.stringify(project) });
      this.future = [];
      let size = this.past.reduce((total, step) => total + step.text.length, 0);
      while (this.past.length > 1 && (size > this.limit || this.past.length > 300)) size -= this.past.shift().text.length;
    }

    // Drops the last step: the change it was made for did not happen.
    cancel() { this.past.pop(); this.key = ''; }

    step(from, to, project) {
      const step = from.pop();
      if (!step) return null;
      this.key = '';
      to.push({ label: step.label, text: JSON.stringify(project) });
      return { label: step.label, project: JSON.parse(step.text) };
    }

    undo(project) { return this.step(this.past, this.future, project); }
    redo(project) { return this.step(this.future, this.past, project); }
    clear() { this.past = []; this.future = []; this.key = ''; }

    // Assets that undo or redo could bring back.
    assets() {
      const used = new Set();
      [...this.past, ...this.future].forEach(({ text }) => { for (const match of text.matchAll(/"assetId":"([^"]+)"/g)) used.add(match[1]); });
      return used;
    }
  }

  // ---------------- Opening a project ----------------
  // Files come from outside, so everything is checked and missing fields get
  // their default. Throws when it is not a project.
  function normalize(input) {
    if (!input || input.format !== 'audio-editor-project' || !Array.isArray(input.tracks)) throw new Error('This file is not an Audio Editor project.');
    if (Number(input.version) > VERSION) throw new Error('This project was made with a newer version of Audio Editor. Reload the page and try again.');
    const base = createProject();
    const project = Object.assign(base, { id: String(input.id || base.id), name: String(input.name || base.name).slice(0, 120), createdAt: Number(input.createdAt) || Date.now(), updatedAt: Number(input.updatedAt) || Date.now() });
    project.bpm = clamp(input.bpm || 120, 20, 400);
    project.beatsPerBar = Math.round(clamp(input.beatsPerBar || 4, 1, 16));
    project.speed = clamp(input.speed || 1, 0.05, 16);
    const ids = new Set();
    const id = (value, prefix) => { const next = typeof value === 'string' && /^[\w-]{1,64}$/.test(value) && !ids.has(value) ? value : uid(prefix); ids.add(next); return next; };
    Object.values(input.assets || {}).forEach((asset) => {
      if (!asset || !/^[\w-]{1,64}$/.test(asset.id) || !(asset.frames > 0)) return;
      project.assets[asset.id] = { ...asset, name: String(asset.name || 'Audio').slice(0, 200), frames: Math.round(asset.frames), channels: Math.round(clamp(asset.channels || 2, 1, 32)) };
      const spoken = asset.transcript && Array.isArray(asset.transcript.words) ? asset.transcript.words.filter((word) => word && typeof word.t === 'string' && word.t && word.a >= 0 && word.b > word.a).map((word) => ({ t: word.t.slice(0, 200), a: word.a, b: word.b, ...(word.n ? { n: 1 } : {}) })) : [];
      if (spoken.length) project.assets[asset.id].transcript = { language: /^[a-z]{2,3}$/.test(asset.transcript.language || '') ? asset.transcript.language : 'en', words: spoken }; else delete project.assets[asset.id].transcript;
    });
    const chain = (list) => (Array.isArray(list) ? list : []).filter((fx) => fx && typeof fx.type === 'string').map((fx) => ({ id: id(fx.id, 'f'), type: fx.type, enabled: fx.enabled !== false, params: fx.params && typeof fx.params === 'object' ? copy(fx.params) : {} }));
    const lanes = (value) => Object.fromEntries(Object.entries(value || {}).filter(([, lane]) => lane && Array.isArray(lane.points)).map(([key, lane]) => [key, { on: lane.on !== false, points: lane.points.filter((point) => point && Number.isFinite(point.t) && Number.isFinite(point.v)).map(({ t, v }) => ({ t: Math.max(0, Math.round(t)), v })).sort((a, b) => a.t - b.t) }]));
    const envelope = (value) => { const points = (Array.isArray(value) ? value : []).filter((point) => point && Number.isFinite(point.t) && Number.isFinite(point.v)).slice(0, 5000).map(({ t, v }) => ({ t, v: clamp(v, -60, 12) })).sort((a, b) => a.t - b.t); return points.length ? points : null; };
    const sides = (value) => (Array.isArray(value) && value.length === 2 && value.every((side) => side && ['L', 'R', 'M', ''].includes(side.from)) ? value.map((side) => ({ from: side.from, gain: clamp(side.gain || 0, -60, 24), off: Boolean(side.off), flip: Boolean(side.flip) })) : null);
    const color = (value) => (/^#[0-9a-f]{6}$/i.test(value || '') ? value : '');
    input.tracks.filter(Boolean).forEach((source) => {
      const track = createTrack(project, source.type, String(source.name || '').slice(0, 80));
      Object.assign(track, {
        id: id(source.id, 't'), color: color(source.color) || track.color,
        volume: clamp(source.volume || 0, -60, 12), gain: clamp(source.gain || 0, -24, 24), pan: clamp(source.pan || 0, -100, 100), speed: clamp(source.speed || 1, 0.05, 16),
        mute: Boolean(source.mute), solo: Boolean(source.solo), arm: false, locked: Boolean(source.locked), collapsed: Boolean(source.collapsed), spectral: Boolean(source.spectral),
        height: clamp(source.height || 92, 40, 320), group: String(source.group || '').slice(0, 2), output: String(source.output || 'master'),
        sends: (source.sends || []).filter((send) => send && send.to).map((send) => ({ to: String(send.to), level: clamp(send.level || 0, -60, 12) })),
        fx: chain(source.fx), automation: lanes(source.automation),
        frozen: source.frozen && project.assets[source.frozen.assetId] ? { assetId: source.frozen.assetId } : null,
      });
      (source.clips || []).forEach((raw) => {
        const asset = raw && project.assets[raw.assetId];
        if (!asset || !Number.isFinite(raw.start) || !(raw.length > 0)) return;
        const clip = createClip(asset, raw.start, {
          id: id(raw.id, 'c'), name: String(raw.name || asset.name).slice(0, 200), offset: clamp(raw.offset || 0, 0, asset.frames - 1),
          gain: clamp(raw.gain || 0, -60, 24), speed: clamp(raw.speed || 1, 0.25, 4), stretch: clamp(raw.stretch || 1, 0.25, 4), pitch: clamp(raw.pitch || 0, -24, 24), fineTune: clamp(raw.fineTune || 0, -100, 100),
          reverse: Boolean(raw.reverse), color: color(raw.color), locked: Boolean(raw.locked), muted: Boolean(raw.muted), fx: chain(raw.fx), sides: sides(raw.sides), envelope: envelope(raw.envelope),
          fadeIn: Number(raw.fadeIn) || 0, fadeOut: Number(raw.fadeOut) || 0, fadeInCurve: FADES[raw.fadeInCurve] ? raw.fadeInCurve : 'smooth', fadeOutCurve: FADES[raw.fadeOutCurve] ? raw.fadeOutCurve : 'smooth',
        });
        clip.length = Math.max(1, Math.min(Math.round(raw.length), Math.ceil((asset.frames - clip.offset) / clipRate(clip))));
        limitFades(clip);
        track.clips.push(clip);
      });
      sortClips(track);
      project.tracks.push(track);
    });
    const buses = new Set(project.tracks.filter((track) => track.type === 'bus').map((track) => track.id));
    project.tracks.forEach((track) => {
      if (track.type === 'bus') { track.clips = []; track.sends = []; track.output = 'master'; }
      if (!buses.has(track.output)) track.output = 'master';
      track.sends = track.sends.filter((send) => buses.has(send.to));
    });
    const master = input.master || {};
    Object.assign(project.master, { volume: clamp(master.volume || 0, -60, 12), fx: chain(master.fx), automation: lanes(master.automation), limiter: { enabled: Boolean(master.limiter && master.limiter.enabled), ceiling: clamp(master.limiter ? master.limiter.ceiling : -1, -12, 0) } });
    project.markers = (input.markers || []).filter((marker) => marker && Number.isFinite(marker.t)).map((marker) => ({ id: id(marker.id, 'm'), t: Math.max(0, Math.round(marker.t)), ...(marker.end > marker.t + 1 ? { end: Math.round(marker.end) } : {}), name: String(marker.name || '').slice(0, 60) })).sort((a, b) => a.t - b.t);
    const loop = input.loop || {};
    if (loop.end > loop.start) project.loop = { on: Boolean(loop.on), start: Math.max(0, Math.round(loop.start)), end: Math.round(loop.end) };
    project.metadata = input.metadata && typeof input.metadata === 'object' ? input.metadata : {};
    return project;
  }

  return {
    RATE, VERSION, MIN_CLIP, COLORS, FADES, NAMES, uid, clamp, copy, frames, seconds, dbToGain,
    createProject, createTrack, createClip, cloneClip, clipRate, clipEnd, sourceLength, trackOf, find, eachClip, sortClips, projectEnd, limitFades,
    trim, split, splitOne, move, duplicate, remove, removeRange, copyRange, copyClips, paste, setTiming, scaleSpeed, crossfade,
    fadeGain, clipFadeAt, automationAt, setPoint, beatFrames, gridStep, snap, snapPoints, nearest, formatTime, formatBars, parseTime,
    audible, groupOf, deleteTrack, duplicateTrack, usedAssets, History, normalize,
    MODES, sidesOf, modeOf, setSides, setMode, swapSides, matrix, heard, splitSides, joinSides, muteSide,
    envelopeAt, bend, unbend, bendPart, sortMarkers, regionsOf, addRegion, insertTime, duckPoints,
  };
});

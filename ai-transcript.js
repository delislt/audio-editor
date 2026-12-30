'use strict';

// A transcript as plain data and everything done to it: correcting, cutting,
// lines for captions, and the text files. A word is { t, a, b, n }: its text with
// the space before it, where it starts and ends in seconds, and n when it begins
// a sentence. No browser APIs, so the tests run it in Node.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorTranscript = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const round = (value) => Math.round(value * 1000) / 1000;
  const NO_SPACES = ['zh', 'ja', 'th', 'lo', 'my'];

  // From what the AI answers; `offset` moves it to where the audio began.
  function fromSegments(segments, offset = 0) {
    const words = [];
    segments.forEach((segment) => segment.forEach((word, i) => { const next = { t: word.text, a: round(word.start + offset), b: round(Math.max(word.start + 0.02, word.end) + offset) }; if (i === 0) next.n = 1; words.push(next); }));
    if (words.length) words[0].n = 1;
    return words;
  }

  // Files come from outside: keep only what makes sense.
  function clean(input) {
    if (!input || !Array.isArray(input.words)) return null;
    const words = input.words.filter((word) => word && typeof word.t === 'string' && word.t.trim() && Number.isFinite(word.a) && Number.isFinite(word.b) && word.b > word.a && word.a >= 0).slice(0, 200000).map((word) => (word.n ? { t: word.t.slice(0, 200), a: word.a, b: word.b, n: 1 } : { t: word.t.slice(0, 200), a: word.a, b: word.b }));
    words.sort((x, y) => x.a - y.a);
    return words.length ? { language: /^[a-z]{2,3}$/.test(input.language || '') ? input.language : 'en', words } : null;
  }

  // [from, to) index pairs, one for each sentence.
  function lines(words) {
    const out = [];
    words.forEach((word, i) => { if (!i || word.n) out.push([i, i + 1]); else out[out.length - 1][1] = i + 1; });
    return out;
  }
  const textOf = (words) => words.map((word) => word.t).join('').replace(/\s+/g, ' ').trim();

  // ---------------- Correcting ----------------
  // Puts `text` in place of words[from..to). Words that stay the same keep their
  // times; new ones share the time of what they replace.
  function retype(words, from, to, text, language) {
    const old = words.slice(from, to);
    if (!old.length) return words;
    const pieces = NO_SPACES.includes(language) && !/\s/.test(text.trim()) ? [...text.trim()] : text.trim().split(/\s+/).filter(Boolean);
    const plain = (value) => value.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || value.trim();
    const made = pieces.map((piece, i) => ({ t: NO_SPACES.includes(language) && !/\s/.test(text.trim()) ? piece : ` ${piece}`, same: -1, i }));
    // The longest run of words both have, in order.
    const n = old.length; const m = made.length;
    const best = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = plain(old[i].t) === plain(made[j].t) ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) { if (plain(old[i].t) === plain(made[j].t)) made[j++].same = i++; else if (best[i + 1][j] >= best[i][j + 1]) i++; else j++; }
    const out = [];
    for (let j = 0; j < m;) {
      if (made[j].same >= 0) { const word = old[made[j].same]; out.push({ t: made[j].t, a: word.a, b: word.b }); j++; continue; }
      let end = j; while (end < m && made[end].same < 0) end++;
      const before = j ? made[j - 1].same : -1; const after = end < m ? made[end].same : n;
      const gone = old.slice(before + 1, after);
      let a = gone.length ? gone[0].a : before >= 0 ? old[before].b : old[0].a; let b = gone.length ? gone[gone.length - 1].b : after < n ? old[after].a : old[n - 1].b;
      const taken = !gone.length && b - a < 0.05 * (end - j);
      if (taken) { b = Math.max(b, a + 0.05 * (end - j)); a = Math.max(0, b - 0.05 * (end - j)); }
      const weight = made.slice(j, end).map((word) => word.t.trim().length + 1); const total = weight.reduce((x, y) => x + y, 0);
      let at = a; for (let k = j; k < end; k++) { const long = (b - a) * weight[k - j] / total; out.push({ t: made[k].t, a: round(at), b: round(at + long) }); at += long; }
      j = end;
    }
    if (out.length && old[0].n) out[0].n = 1;
    const rest = words.slice(to);
    if (!out.length && old[0].n && rest.length && !rest[0].n) rest[0] = { ...rest[0], n: 1 };
    return [...words.slice(0, from), ...out, ...rest];
  }

  // ---------------- Cutting ----------------
  // The seconds to take out so that words[from..to) are gone and what is left
  // still breathes: short gaps go with them, long pauses are kept in half.
  function span(words, from, to, duration) {
    const first = words[from]; const last = words[to - 1]; const next = words[to]; const before = words[from - 1];
    if (!first || !last) return null;
    const gapBefore = before ? first.a - before.b : first.a; const gapAfter = next ? next.a - last.b : duration - last.b;
    const a = first.a - (gapBefore > 0.3 ? Math.min(0.08, gapBefore / 4) : gapBefore > 0.06 ? 0.02 : 0);
    const b = !next ? Math.min(duration, last.b + 0.06) : gapAfter <= 0.3 ? next.a - Math.min(0.02, Math.max(0, gapAfter) / 2) : last.b + Math.min(gapAfter - 0.12, gapAfter / 2);
    return b > a ? [Math.max(0, round(a)), round(Math.min(duration, b))] : null;
  }

  // The transcript after [from, to] seconds left the audio.
  function removeTime(words, from, to) {
    const gone = to - from; const out = []; let fresh = false;
    words.forEach((word) => {
      const middle = (word.a + word.b) / 2;
      if (middle > from && middle < to) { fresh = fresh || Boolean(word.n); return; }
      const next = word.b <= from + 1e-6 || middle <= from ? { ...word, b: round(Math.min(word.b, from)) } : { ...word, a: round(Math.max(word.a, to) - gone), b: round(word.b - gone) };
      if (next.b - next.a < 0.01) next.b = round(next.a + 0.01);
      if (fresh && middle >= to) { next.n = 1; fresh = false; }
      out.push(next);
    });
    if (out.length) out[0].n = 1;
    return out;
  }
  const keepTime = (words, from, to) => removeTime(removeTime(words, to, Infinity), 0, from).map((word) => word);

  // ---------------- Captions ----------------
  // options: { words, letters, seconds }: the most a caption may hold.
  const ends = (word) => /[.!?\u2026\u3002\uFF01\uFF1F]["'\u201D)]*$/.test(word.t);
  function cues(words, options) {
    const { words: most, letters, seconds } = { words: 8, letters: 42, seconds: 5, ...options };
    const out = []; let current = [];
    let room = most;
    const flush = () => { if (current.length) out.push({ start: current[0].a, end: current[current.length - 1].b, words: current, text: textOf(current) }); current = []; };
    words.forEach((word, i) => {
      const before = words[i - 1];
      if (current.length && (word.n || current.length >= room || textOf([...current, word]).length > letters || word.b - current[0].a > seconds || word.a - before.b > 1.2)) flush();
      // The sentence in even parts, so no caption is left with one word.
      if (!current.length && !(before && !ends(before) && !word.n && room !== most)) { let end = i; while (end < words.length && end - i < 200 && !ends(words[end])) end++; const count = Math.min(words.length, end + 1) - i; room = Math.max(1, Math.ceil(count / Math.ceil(count / most))); }
      current.push(word);
      if (ends(word) && current.length > 1) flush();
    });
    flush();
    // Long enough to read, without running into the next one.
    out.forEach((cue, i) => { const limit = out[i + 1] ? out[i + 1].start : cue.end + 1; cue.end = round(Math.min(limit, Math.max(cue.end + 0.15, cue.start + 0.7))); if (cue.end <= cue.start) cue.end = round(cue.start + 0.05); });
    return out;
  }

  function stamp(seconds, dot) { const ms = Math.max(0, Math.round(seconds * 1000)); const two = (n) => String(n).padStart(2, '0'); return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)}${dot}${String(ms % 1000).padStart(3, '0')}`; }
  // Two balanced lines when one would be too long.
  function wrap(text, letters = 42) { if (text.length <= letters || !text.includes(' ')) return text; const middle = text.length / 2; let best = -1; for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) if (best < 0 || Math.abs(i - middle) < Math.abs(best - middle)) best = i; return `${text.slice(0, best)}\n${text.slice(best + 1)}`; }

  const FILE_CUES = { words: 14, letters: 80, seconds: 6 };
  const toSrt = (words) => cues(words, FILE_CUES).map((cue, i) => `${i + 1}\n${stamp(cue.start, ',')} --> ${stamp(cue.end, ',')}\n${wrap(cue.text)}\n`).join('\n');
  const toVtt = (words) => `WEBVTT\n\n${cues(words, FILE_CUES).map((cue) => `${stamp(cue.start, '.')} --> ${stamp(cue.end, '.')}\n${wrap(cue.text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}\n`).join('\n')}`;
  // Sentences on one line until there is a pause.
  function toTxt(words) {
    let out = ''; lines(words).forEach(([from, to]) => { const gap = from ? words[from].a - words[from - 1].b : 0; out += `${!out ? '' : gap > 1.5 ? '\n\n' : ' '}${textOf(words.slice(from, to))}`; });
    return `${out}\n`;
  }

  // The word being said at `time`, or -1.
  function wordAt(words, time) { let low = 0; let high = words.length - 1; let found = -1; while (low <= high) { const middle = (low + high) >> 1; if (words[middle].a <= time) { found = middle; low = middle + 1; } else high = middle - 1; } return found >= 0 && time < words[found].b + 0.25 ? found : -1; }

  return { fromSegments, clean, lines, textOf, retype, span, removeTime, keepTime, cues, stamp, wrap, toSrt, toVtt, toTxt, wordAt };
});

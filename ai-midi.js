'use strict';

// From what Basic Pitch hears to notes, and from notes to a .mid file. The note
// search follows Spotify's Basic Pitch (Apache-2.0). Used by ai-worker.js for the
// audio sections, by the page for the notes (so moving a control is instant),
// and by the tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorMidi = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const RATE = 22050;
  const HOP = 256;
  const WINDOW = RATE * 2 - HOP;
  const FRAMES = 172; // frames the model answers for each window
  const MARGIN = 15; // of them, dropped at each side
  const KEEP = FRAMES - MARGIN * 2;
  const STEP = WINDOW - MARGIN * 2 * HOP;
  const KEYS = 88;
  const LOWEST = 21; // the first piano key, as MIDI
  const frameTime = (frame) => (Math.floor(frame / KEEP) * STEP + (frame % KEEP) * HOP) / RATE;
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const noteName = (midi) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

  // `infer(window)` answers { notes, onsets }, each 172 x 88.
  async function listen(audio, infer, onProgress) {
    const count = Math.max(1, Math.ceil(audio.length / STEP));
    const total = Math.min(count * KEEP, Math.ceil(audio.length / STEP * KEEP));
    const notes = new Float32Array(total * KEYS); const onsets = new Float32Array(total * KEYS);
    const window = new Float32Array(WINDOW);
    for (let w = 0; w < count; w++) {
      const start = w * STEP - MARGIN * HOP;
      for (let i = 0; i < WINDOW; i++) window[i] = audio[start + i] || 0;
      const answer = await infer(window);
      const rows = Math.min(KEEP, total - w * KEEP);
      if (rows > 0) { notes.set(answer.notes.subarray(MARGIN * KEYS, (MARGIN + rows) * KEYS), w * KEEP * KEYS); onsets.set(answer.onsets.subarray(MARGIN * KEYS, (MARGIN + rows) * KEYS), w * KEEP * KEYS); }
      if (onProgress) onProgress(w + 1, count);
    }
    return { notes, onsets, frames: total };
  }

  // options: { attack, sustain (0 to 1: how sure to be), shortest (ms), low, high (MIDI), fill, single }
  // Returns [{ start, end (seconds), midi, strength (0 to 1) }] in order.
  function findNotes({ notes, onsets: heard, frames }, options) {
    const { attack, sustain, shortest, low, high, fill, single } = { attack: 0.5, sustain: 0.3, shortest: 128, low: LOWEST, high: LOWEST + KEYS - 1, fill: true, single: false, ...options };
    const least = Math.max(1, Math.round(shortest / 1000 * RATE / HOP));
    const from = Math.max(0, low - LOWEST); const to = Math.min(KEYS - 1, high - LOWEST);
    if (frames < 3 || to < from) return [];
    // A sudden rise of a note counts as an attack too.
    const onsets = heard.slice(); const rise = new Float32Array(onsets.length);
    let topOnset = 0; let topRise = 0;
    for (let i = 0; i < heard.length; i++) if (heard[i] > topOnset) topOnset = heard[i];
    for (let f = 2; f < frames; f++) for (let k = from; k <= to; k++) { const at = f * KEYS + k; const value = Math.max(0, Math.min(notes[at] - notes[at - KEYS], notes[at] - notes[at - KEYS * 2])); rise[at] = value; if (value > topRise) topRise = value; }
    if (topRise > 0) for (let i = 0; i < rise.length; i++) { const value = rise[i] * topOnset / topRise; if (value > onsets[i]) onsets[i] = value; }
    const left = notes.slice();
    const found = [];
    const clear = (f, k) => { const at = f * KEYS + k; left[at] = 0; if (k < KEYS - 1) left[at + 1] = 0; if (k > 0) left[at - 1] = 0; };
    const strength = (a, b, k) => { let sum = 0; for (let f = a; f < b; f++) sum += notes[f * KEYS + k]; return sum / (b - a); };
    const add = (a, b, k) => found.push({ start: frameTime(a), end: frameTime(b), midi: k + LOWEST, strength: Math.min(1, strength(a, b, k)) });
    // Latest first, so an earlier note does not run over a repeated one.
    for (let f = frames - 2; f >= 1; f--) {
      for (let k = to; k >= from; k--) {
        const at = f * KEYS + k;
        if (!(onsets[at] >= attack && onsets[at] > onsets[at - KEYS] && onsets[at] > onsets[at + KEYS])) continue;
        let end = f + 1; let quiet = 0;
        while (end < frames - 1 && quiet < 11) { quiet = left[end * KEYS + k] < sustain ? quiet + 1 : 0; end++; }
        end -= quiet;
        if (end - f <= least) continue;
        for (let i = f; i < end; i++) clear(i, k);
        add(f, end, k);
      }
    }
    // Notes that began too softly to be noticed as an attack.
    if (fill) {
      for (;;) {
        let best = 0; let at = -1;
        for (let f = 0; f < frames; f++) for (let k = from; k <= to; k++) { const value = left[f * KEYS + k]; if (value > best) { best = value; at = f * KEYS + k; } }
        if (best <= sustain || at < 0) break;
        const k = at % KEYS; const middle = Math.floor(at / KEYS); left[at] = 0;
        let end = middle + 1; let quiet = 0;
        while (end < frames - 1 && quiet < 11) { quiet = left[end * KEYS + k] < sustain ? quiet + 1 : 0; clear(end, k); end++; }
        end -= quiet;
        let start = middle - 1; quiet = 0;
        while (start > 0 && quiet < 11) { quiet = left[start * KEYS + k] < sustain ? quiet + 1 : 0; clear(start, k); start--; }
        start += 1 + quiet;
        if (end - start > least) add(start, end, k);
      }
    }
    found.sort((a, b) => a.start - b.start || a.midi - b.midi);
    return single ? oneAtATime(found, shortest / 1000) : found;
  }

  // For voices and melodies: the strongest note wins wherever two overlap.
  function oneAtATime(notes, shortest) {
    const kept = [];
    [...notes].sort((a, b) => b.strength * Math.sqrt(b.end - b.start) - a.strength * Math.sqrt(a.end - a.start)).forEach((note) => {
      const next = { ...note };
      for (const other of kept) { if (other.end <= next.start || other.start >= next.end) continue; if (other.start <= next.start) next.start = Math.max(next.start, other.end); else next.end = Math.min(next.end, other.start); }
      if (next.end - next.start >= shortest * 0.75) kept.push(next);
    });
    return kept.sort((a, b) => a.start - b.start);
  }

  // Moves starts and ends to the nearest line of the beat. `step` in beats.
  function quantize(notes, bpm, step) {
    if (!step) return notes;
    const unit = 60 / bpm * step;
    return notes.map((note) => { const start = Math.round(note.start / unit) * unit; return { ...note, start, end: Math.max(start + unit, Math.round(note.end / unit) * unit) }; });
  }

  // A Standard MIDI File (type 1). tracks: [{ name, notes, program }]
  function writeMidi(tracks, { bpm = 120, beatsPerBar = 4 } = {}) {
    const TICKS = 480;
    const number = (value, size) => Array.from({ length: size }, (_, i) => (value >>> (8 * (size - 1 - i))) & 255);
    const length = (value) => { const out = [value & 127]; let left = value >>> 7; while (left) { out.unshift((left & 127) | 128); left >>>= 7; } return out; };
    const text = (type, words) => { const bytes = [...new TextEncoder().encode(words)].slice(0, 120); return [0, 255, type, ...length(bytes.length), ...bytes]; };
    const chunk = (body) => { const all = [...body, 0, 255, 47, 0]; return [77, 84, 114, 107, ...number(all.length, 4), ...all]; };
    const tempo = [...text(3, tracks.length === 1 ? tracks[0].name || '' : 'Audio Editor'), 0, 255, 81, 3, ...number(Math.round(60e6 / bpm), 3), 0, 255, 88, 4, beatsPerBar, 2, 24, 8];
    const parts = tracks.map((track, index) => {
      const channel = index % 16 >= 9 ? (index + 1) % 16 : index % 16; // 9 is for drums
      const events = [];
      track.notes.forEach((note) => {
        const on = Math.max(0, Math.round(note.start * bpm / 60 * TICKS)); const off = Math.max(on + 1, Math.round(note.end * bpm / 60 * TICKS));
        events.push([on, 1, 0x90 | channel, note.midi, Math.max(1, Math.min(127, Math.round(note.strength * 127)))], [off, 0, 0x80 | channel, note.midi, 0]);
      });
      events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      let at = 0; const body = [...text(3, track.name || `Track ${index + 1}`), 0, 0xC0 | channel, track.program || 0];
      const out = body; events.forEach(([tick, , ...bytes]) => { out.push(...length(tick - at), ...bytes); at = tick; });
      return chunk(out);
    });
    const head = [77, 84, 104, 100, ...number(6, 4), ...number(1, 2), ...number(parts.length + 1, 2), ...number(TICKS, 2)];
    return Uint8Array.from([head, chunk(tempo), ...parts].flat());
  }

  return { RATE, WINDOW, FRAMES, KEYS, LOWEST, frameTime, noteName, listen, findNotes, oneAtATime, quantize, writeMidi };
});

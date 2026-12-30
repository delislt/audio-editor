'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../ai-transcript.js');
const Midi = require('../ai-midi.js');
const Speech = require('../ai-speech.js');
const Highs = require('../ai-highs.js');
const Whisper = require('../ai-whisper.js');

const say = (text, step = 0.3) => text.split(' ').map((word, i) => ({ t: ` ${word}`, a: i * step, b: i * step + step * 0.8 }));

test('captions follow sentences, in even parts, without overlapping', () => {
  const cues = T.cues(say('one two three four five six seven. eight nine.'), { words: 6 });
  assert.deepEqual(cues.map((cue) => cue.words.length), [4, 3, 2]);
  cues.forEach((cue, i) => { assert.ok(cue.end > cue.start); if (i) assert.ok(cues[i - 1].end <= cue.start + 1e-9); });
});

test('subtitle files use the right clock and keep accents', () => {
  const words = say('Ol\u00e1, can\u00e7\u00e3o <b> & mais.').map((word) => ({ ...word, a: word.a + 3661.5, b: word.b + 3661.5 }));
  assert.match(T.toSrt(words), /^1\n01:01:01,500 --> 01:01:0\d,\d{3}\nOl\u00e1, can\u00e7\u00e3o <b> & mais\.\n/);
  assert.match(T.toVtt(words), /^WEBVTT\n\n01:01:01\.500 --> /);
  assert.match(T.toVtt(words), /&lt;b&gt; &amp; mais/);
  assert.match(T.toTxt(words), /Ol\u00e1, can\u00e7\u00e3o/);
});

test('cutting time out of a transcript moves the words after it', () => {
  const words = say('a b c d e'); const span = T.span(words, 1, 3, 2);
  assert.ok(span[0] >= words[0].b - 1e-9 && span[1] <= words[3].a + 1e-9);
  const left = T.removeTime([words[0], words[3], words[4]], span[0], span[1]);
  assert.equal(left.length, 3); assert.ok(Math.abs(left[1].a - (words[3].a - (span[1] - span[0]))) < 0.002);
});

test('a correction keeps the time of the words around it', () => {
  const words = say('a b c d'); const next = T.retype(words, 1, 3, 'x y z', 'en');
  assert.equal(next.length, 5); assert.equal(next[0].a, words[0].a); assert.equal(next[4].b, words[3].b);
  assert.ok(next[1].a >= words[0].b - 1e-9 && next[3].b <= words[3].a + 1e-9);
});

// A made up output of the network: one steady note with its attack.
function heard(list, frames = 200) {
  const make = () => new Float32Array(frames * 88); const notes = make(); const onsets = make();
  list.forEach(({ midi, from, to }) => { for (let f = from; f < to; f++) notes[f * 88 + midi - 21] = 0.8; onsets[from * 88 + midi - 21] = 0.9; onsets[(from + 1) * 88 + midi - 21] = 0.4; });
  return { notes, onsets, frames };
}
test('notes are found from the attacks and written as a valid MIDI file', () => {
  const found = Midi.findNotes(heard([{ midi: 60, from: 20, to: 60 }, { midi: 60, from: 60, to: 100 }, { midi: 64, from: 20, to: 100 }]), { attack: 0.5, sustain: 0.3, shortest: 60, low: 21, high: 108 });
  assert.deepEqual(found.map((note) => note.midi).sort(), [60, 60, 64]);
  found.forEach((note) => assert.ok(note.end > note.start));
  const file = Midi.writeMidi([{ name: 'Piano', notes: found }], { bpm: 120, beatsPerBar: 4 }); const bytes = Buffer.from(file.buffer || file);
  assert.equal(bytes.toString('latin1', 0, 4), 'MThd'); assert.equal(bytes.readUInt16BE(8), 1);
  let at = 14; let tracks = 0; while (at < bytes.length) { assert.equal(bytes.toString('latin1', at, at + 4), 'MTrk'); const size = bytes.readUInt32BE(at + 4); at += 8 + size; assert.deepEqual([...bytes.subarray(at - 3, at)], [0xff, 0x2f, 0]); tracks++; }
  assert.equal(at, bytes.length); assert.equal(tracks, bytes.readUInt16BE(10));
});
test('note limits and the beat grid are respected', () => {
  const list = [{ midi: 40, from: 10, to: 60 }, { midi: 60, from: 13, to: 60 }];
  assert.deepEqual(Midi.findNotes(heard(list), { attack: 0.5, sustain: 0.3, shortest: 60, low: 50, high: 108 }).map((note) => note.midi), [60]);
  Midi.quantize([{ midi: 60, start: 0.27, end: 0.6, strength: 1 }], 120, 0.5).forEach((note) => assert.ok(Math.abs(note.start / 0.25 - Math.round(note.start / 0.25)) < 1e-6));
});

test('the speech plan only uses symbols the voice knows, and never too many at once', () => {
  const text = `Ol\u00e1! Custa R$ 25,50 \u00e0s 10h30. ${'Vamos ouvir uma can\u00e7\u00e3o bonita, '.repeat(40)}`;
  const parts = Speech.plan(text, 'pt'); assert.ok(parts.length > 2);
  parts.forEach((part) => { const ids = part.ids || part.tokens; assert.ok(ids.length > 0 && ids.length <= 510); });
});

test('the highs of a voice: the end is found and both sides add up to the original', () => {
  const rate = 48000; const sound = new Float32Array(rate * 2); let seed = 1; const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  // Noise held by a windowed sinc low-pass at 8 kHz.
  const taps = Array.from({ length: 255 }, (_, i) => { const x = i - 127; return (x ? Math.sin(2 * Math.PI * 8000 / rate * x) / (Math.PI * x) : 16000 / rate) * (0.5 + 0.5 * Math.cos(Math.PI * x / 128)); });
  const raw = Float32Array.from(sound, noise); for (let i = 127; i < sound.length - 128; i++) { let sum = 0; for (let j = 0; j < 255; j++) sum += raw[i + j - 127] * taps[j]; sound[i] = sum; }
  const edge = Highs.findEdge(sound); assert.ok(edge > 7300 && edge < 8500, String(edge));
  const low = Highs.band(raw, 8000, false); const high = Highs.band(raw, 8000, true); let worst = 0;
  for (let i = 4096; i < raw.length - 4096; i++) worst = Math.max(worst, Math.abs(low[i] + high[i] - raw[i]));
  assert.ok(worst < 1e-3, String(worst));
});

test('the picture Whisper sees has the size it was trained with', () => {
  const mel = Whisper.logMel(new Float32Array(16000)); const data = mel.data || mel;
  assert.equal(data.length, 80 * 3000); assert.ok(data.every(Number.isFinite));
});

test('changing the rate and back keeps the highs', () => {
  const Dsp = require('../ai-dsp.js'); const length = 48000; const sound = Float32Array.from({ length }, (_, i) => Math.sin(2 * Math.PI * 15000 * i / 48000));
  const back = Dsp.resample(Dsp.resample(sound, 44100 / 48000), 48000 / 44100, length); let worst = 0;
  for (let i = 200; i < length - 200; i++) worst = Math.max(worst, Math.abs(back[i] - sound[i]));
  assert.ok(worst < 0.001, String(worst));
  // Going down leaves nothing folded back.
  const low = Dsp.resample(sound, 16000 / 48000); assert.ok(Math.max(...low.subarray(100, 15000).map(Math.abs)) < 0.001);
});

test('the 64-bit constant of FLowHigh becomes a 32-bit one in the same bytes', () => {
  const bytes = new Uint8Array(30).fill(9); bytes.set([0x76, 0x61, 0x6c, 0x75, 0x65, 0x2a, 0x0c, 0x10, 0x0b, 0x4a, 0x08], 3);
  const view = new DataView(bytes.buffer); view.setFloat64(14, 1e-12, true);
  assert.equal(Highs.floatConstants(bytes), 1); assert.equal(bytes[11], 1); assert.equal(bytes[13], 4);
  assert.ok(Math.abs(view.getFloat32(14, true) - 1e-12) < 1e-18); assert.deepEqual([...bytes.subarray(18)], [0x62, 2, 0x31, 0x32, 9, 9, 9, 9, 9, 9, 9, 9]);
  assert.equal(Highs.floatConstants(bytes), 0);
});

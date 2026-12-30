'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../audio-editor-core.js');
const Text = require('../ai-transcript.js');
const Tours = require('../tour-modules.js');

const say = (text, gap = 0.1, length = 0.3) => text.split(' ').map((t, i) => ({ t: ` ${t}`, a: +(i * (length + gap)).toFixed(3), b: +(i * (length + gap) + length).toFixed(3) }));
const text = (words) => words.map((word) => word.t).join('').trim();

test('several cuts at once keep the sound and the words together', () => {
  const words = say('um dois tres quatro cinco'); const sampleRate = 1000;
  // Each word is a constant of its own, so what is left can be read back.
  const channel = new Float32Array(2000); words.forEach((word, i) => channel.fill((i + 1) / 10, Math.round(word.a * 1000), Math.round(word.b * 1000)));
  const cuts = [[words[1].a, words[1].b], [words[3].a, words[3].b]];
  const { buffer, seams } = Core.deleteRanges({ sampleRate, channels: [channel, channel] }, cuts);
  const left = Text.removeTimes(words, cuts);
  assert.equal(text(left), 'um tres cinco'); assert.equal(buffer.channels[1].length, 1400); assert.equal(seams.length, 2);
  left.forEach((word, i) => assert.ok(Math.abs(buffer.channels[0][Math.round((word.a + word.b) * 500)] - [0.1, 0.3, 0.5][i]) < 1e-6, word.t));
  const before = buffer.channels[0].slice(); Core.softenSeams(buffer, seams);
  seams.forEach((seam) => assert.ok(Math.abs(buffer.channels[0][seam]) <= Math.abs(before[seam])));
  assert.throws(() => Core.deleteRanges({ sampleRate, channels: [channel] }, [[0, 5]]), /empty audio/);
});

test('filler words, repeats and pauses are found, and real words are left alone', () => {
  const words = say('Então é hum eu eu acho que éé funciona');
  const found = Text.fillers(words, 'pt').map((item) => text(words.slice(item.from, item.to)));
  assert.ok(found.some((item) => /hum/.test(item))); assert.ok(!found.some((item) => /funciona|acho/.test(item)));
  assert.equal(Text.repeats(words).length, 1);
  const slow = [{ t: 'oi', a: 0, b: 0.4 }, { t: 'gente', a: 3.4, b: 3.8 }];
  const [pause] = Text.pauses(slow, { longest: 1, keep: 0.4 }); assert.ok(Math.abs(pause.span[1] - pause.span[0] - 2.6) < 0.01);
  assert.equal(Text.pauses(slow, { longest: 5, keep: 0.4 }).length, 0);
});

test('search ignores accents and capital letters', () => {
  const words = say('A edição da Música ficou boa');
  assert.equal(Text.search(words, 'edicao').length, 1); assert.equal(Text.search(words, 'da musica').length, 1); assert.equal(Text.search(words, 'zebra').length, 0);
});

test('words can be lifted and put in another place', () => {
  const words = say('a b c d'); const { span, words: held } = Text.lift(words, 0, 2, 1.6);
  const rest = Text.removeTimes(words, [span]); const moved = Text.insertTime(rest, Text.place(rest, 2, 1.6 - span[1] + span[0]), span[1] - span[0], held);
  assert.equal(text(moved), 'c d a b'); moved.reduce((last, word) => { assert.ok(word.a >= last - 0.001 && word.b > word.a); return word.b; }, 0);
});

test('there is a tutorial for each part of the editor, in the right mode', () => {
  const groups = Tours.GROUPS.map(([id]) => id); const ids = Tours.MODULES.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
  Tours.MODULES.forEach((item) => { assert.ok(groups.includes(item.group), item.id); assert.ok(item.title && item.text && typeof item.steps === 'function', item.id); });
  ['simple-start', 'simple-text', 'simple-ai', 'studio-start', 'studio-mix', 'studio-automation', 'studio-text', 'studio-export', 'projects'].forEach((id) => assert.ok(ids.includes(id), id));
});

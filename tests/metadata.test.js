'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../audio-editor-core.js');

function readId3(bytes) {
  assert.equal(String.fromCharCode(bytes[0], bytes[1], bytes[2]), 'ID3');
  assert.equal(bytes[3], 3);
  const size = (bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9];
  assert.equal(size, bytes.length - 10);
  const frames = {};
  let offset = 10;
  while (offset < bytes.length) {
    const id = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const frameSize = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(0);
    frames[id] = bytes.subarray(offset + 10, offset + 10 + frameSize);
    offset += 10 + frameSize;
  }
  return frames;
}

function utf16(body) {
  assert.equal(body[0], 1);
  assert.equal(body[1], 0xff); assert.equal(body[2], 0xfe);
  let text = '';
  for (let i = 3; i + 1 < body.length; i += 2) text += String.fromCharCode(body[i] | (body[i + 1] << 8));
  return text;
}

test('metadata is cleaned and validated', () => {
  const meta = core.normalizeMetadata({ title: '  Noite\u0007 ', artist: '', year: '20x4', trackNumber: '7', cover: { data: new Uint8Array(3), mimeType: 'text/html' } });
  assert.deepEqual(meta, { title: 'Noite', trackNumber: 7 });
  assert.equal(core.hasMetadata({}), false);
  assert.equal(core.normalizeMetadata({ year: 2026 }).year, '2026');
});

test('ID3v2.3 tag carries unicode text, comment and cover art', () => {
  const cover = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const tag = core.buildId3v2Tag({ title: 'Canção', artist: 'Arthur', album: 'Sessões', albumArtist: 'Vários', year: '2026', genre: 'Lo-fi', trackNumber: 3, comment: 'Feito no Audio Editor', cover: { data: cover, mimeType: 'image/jpeg' } });
  const frames = readId3(tag);
  assert.equal(utf16(frames.TIT2), 'Canção');
  assert.equal(utf16(frames.TPE1), 'Arthur');
  assert.equal(utf16(frames.TALB), 'Sessões');
  assert.equal(utf16(frames.TPE2), 'Vários');
  assert.equal(utf16(frames.TYER), '2026');
  assert.equal(utf16(frames.TCON), 'Lo-fi');
  assert.equal(utf16(frames.TRCK), '3');
  const comm = frames.COMM;
  assert.equal(String.fromCharCode(comm[1], comm[2], comm[3]), 'eng');
  assert.deepEqual(Array.from(comm.subarray(4, 8)), [0xff, 0xfe, 0, 0]);
  const apic = frames.APIC;
  assert.equal(apic[0], 0);
  assert.equal(String.fromCharCode(...apic.subarray(1, 11)), 'image/jpeg');
  assert.deepEqual(Array.from(apic.subarray(11, 14)), [0, 3, 0]);
  assert.deepEqual(Array.from(apic.subarray(14)), Array.from(cover));
  assert.equal(core.buildId3v2Tag({}).length, 0);
});

test('WAV metadata adds INFO and id3 chunks with a correct RIFF size', () => {
  const wav = new Uint8Array(44 + 8);
  wav.set([0x52, 0x49, 0x46, 0x46], 0);
  new DataView(wav.buffer).setUint32(4, wav.length - 8, true);
  wav.set([0x57, 0x41, 0x56, 0x45], 8);
  const tagged = core.addWavMetadata(wav, { title: 'Odd', artist: 'Me', year: '2026' });
  const view = new DataView(tagged.buffer);
  assert.equal(view.getUint32(4, true), tagged.length - 8);
  const text = new TextDecoder('latin1').decode(tagged);
  assert.match(text, /LIST.{4}INFOINAM/s);
  assert.match(text, /IART.{4}Me\u0000/s);
  assert.match(text, /id3 .{4}ID3/s);
  assert.equal(tagged.length % 2, 0);
  assert.equal(core.addWavMetadata(wav, {}), wav);
});

test('metadata converts to and from the Mediabunny tag shape', () => {
  const cover = { data: new Uint8Array([1, 2]), mimeType: 'image/png' };
  const tags = core.toMediabunnyTags({ title: 'A', year: '2025', trackNumber: 2, cover });
  assert.equal(tags.date.getUTCFullYear(), 2025);
  assert.deepEqual(tags.images, [{ data: cover.data, mimeType: 'image/png', kind: 'coverFront' }]);
  const back = core.fromMediabunnyTags({ title: 'A', date: new Date(Date.UTC(2025, 5, 1)), trackNumber: 2, images: [{ data: cover.data, mimeType: 'image/png', kind: 'coverFront' }] });
  assert.deepEqual(back, { title: 'A', year: '2025', trackNumber: 2, cover });
});

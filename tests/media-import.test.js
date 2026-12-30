'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('../vendor/mediabunny-1.53.0/mediabunny.min.js');
const Bunny = globalThis.Mediabunny && globalThis.Mediabunny.Input ? globalThis.Mediabunny : require('../vendor/mediabunny-1.53.0/mediabunny.min.js');
const Media = require('../media-import.js');
const Core = require('../audio-editor-core.js');

// A video container with one or more uncompressed audio tracks, one second each.
async function clip(sounds, Format = Bunny.MkvOutputFormat) {
  const output = new Bunny.Output({ format: new Format(), target: new Bunny.BufferTarget() });
  const sources = sounds.map(({ name, language }) => { const source = new Bunny.EncodedAudioPacketSource('pcm-s16'); output.addAudioTrack(source, { name, languageCode: language }); return source; });
  await output.start();
  for (let i = 0; i < sounds.length; i++) {
    for (let part = 0; part < 10; part++) await sources[i].add(new Bunny.EncodedPacket(new Uint8Array(sounds[i].samples.buffer.slice(part * 1600, part * 1600 + 1600)), 'key', part / 10, 0.1), { decoderConfig: { codec: 'pcm-s16', sampleRate: 8000, numberOfChannels: 1 } });
    sources[i].close();
  }
  await output.finalize();
  return new File([output.target.buffer], 'minha aula.mkv', { type: 'video/x-matroska' });
}
const tone = (step) => Int16Array.from({ length: 8000 }, (_, i) => Math.round(Math.sin(i / step) * 20000));

test('the sound of a video comes out untouched, and the person picks the track', async () => {
  const first = tone(9); const second = tone(4);
  const file = await clip([{ name: 'Original', language: 'eng', samples: first }, { name: 'Dublado', language: 'por', samples: second }]);
  let asked; const seen = [];
  const sound = await Media.extract(file, { media: Bunny, onProgress: (share) => seen.push(share), choose: async (list) => { asked = list; return list[1].id; } });
  assert.deepEqual(asked.map(({ name, language, codec, channels }) => [name, language, codec, channels]), [['Original', 'eng', 'PCM', 1], ['Dublado', 'por', 'PCM', 1]]);
  assert.equal(sound.name, 'minha aula.wav'); assert.equal(sound.type, 'audio/wav');
  const bytes = Buffer.from(await sound.arrayBuffer());
  assert.ok(bytes.includes(Buffer.from(second.buffer)), 'every sample is there, in order');
  assert.ok(!bytes.includes(Buffer.from(first.buffer, 0, 800)), 'and only from the chosen track');
  assert.ok(seen.length && seen.at(-1) === 1);
});

test('a cancelled choice, a stopped import and files without sound say so', async () => {
  const file = await clip([{ samples: tone(9) }, { samples: tone(4) }]);
  await assert.rejects(Media.extract(file, { media: Bunny, choose: async () => null }), { cancelled: true });
  const stop = new AbortController(); stop.abort();
  await assert.rejects(Media.extract(file, { media: Bunny, signal: stop.signal }), { cancelled: true });
  await assert.rejects(Media.extract(new File(['not a video'], 'x.mp4'), { media: Bunny }), /x\.mp4 could not be read/);
});

test('videos are told apart from audio, whatever the browser calls them', () => {
  ['a.mp4', 'b.MOV', 'c.webm', 'd.mkv', 'e.m4v', 'f.ts'].forEach((name) => assert.ok(Core.isVideoFile({ name, type: '' }), name));
  assert.ok(Core.isVideoFile({ name: 'clip', type: 'video/mp4' }));
  assert.ok(!Core.isVideoFile({ name: 'song.m4a', type: 'video/mp4' })); assert.ok(!Core.isVideoFile({ name: 'voice.webm', type: 'audio/webm' })); assert.ok(!Core.isVideoFile({ name: 'a.mp3', type: '' }));
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Dsp = require('../ai-dsp.js');

const tone = (length, a, b) => Float32Array.from({ length }, (_, i) => 0.4 * Math.sin(i * a) + 0.2 * Math.sin(i * b) + (i % 5000 < 40 ? 0.2 : 0));
const song = (length) => ({ left: tone(length, 0.03, 0.31), right: tone(length, 0.047, 0.21) });
// Packed parts hold 16384 per full scale.
const near = (packed, wave, gain, label, limit = 2e-4) => { let worst = 0; for (let i = 0; i < wave.length; i++) worst = Math.max(worst, Math.abs(packed[i] / 16384 - wave[i] * gain)); assert.ok(worst < limit, `${label}: ${worst}`); };

test('Spleeter plumbing: a constant mask scales the song and nothing else', async () => {
  for (const length of [3000, 700000]) {
    const input = song(length);
    let sections = 0;
    // v = sqrt(3) a gives a mask of 0.75
    const { vocals } = await Dsp.spleeter(input, async (m) => ({ vocals: m.map((x) => x * Math.sqrt(3)), accompaniment: m }), () => { sections += 1; });
    assert.ok(sections >= 1);
    // where the song is silent the mask is 0.5, so only compare what is audible
    near(vocals[0], input.left, 0.75, `left ${length}`);
    near(vocals[1], input.right, 0.75, `right ${length}`);
  }
});

test('HTDemucs plumbing: the waveform and spectrum answers add up across sections', async () => {
  const { segment, n, hop } = Dsp.DEMUCS;
  const input = song(600000);
  const offset = n / 2 + Math.floor(hop / 2) * 3;
  for (const [bins, frames] of [[2048, 336], [2049, 340]]) {
    const infer = async (left, right) => {
      const time = new Float32Array(2 * 2 * segment);
      const frequency = new Float32Array(2 * 4 * bins * frames);
      const size = bins * frames;
      const pad = frames === 340 ? 0 : 2;
      // source 1 = 0.25 of the wave plus 0.5 of its spectrum
      for (let i = 0; i < left.length; i++) { time[2 * segment + i] = left[i] * 0.25; time[3 * segment + i] = right[i] * 0.25; }
      const at = (data, i) => data[Dsp.reflect(i, segment)] || 0;
      const l = new Float32Array(segment); l.set(left); const r = new Float32Array(segment); r.set(right);
      for (let f = 0; f < frames; f++) {
        Dsp.forwardPair(n, (i) => at(l, (f + pad) * hop - offset + i), (i) => at(r, (f + pad) * hop - offset + i), (k, lr, li, rr, ri) => {
          if (k >= bins) return;
          [lr, li, rr, ri].forEach((value, c) => { frequency[(4 + c) * size + k * frames + f] = value * 0.5 / Math.sqrt(n); });
        });
      }
      return { time, frequency, bins, frames };
    };
    const { vocals } = await Dsp.demucs(input, [['vocals', 1]], infer, () => {});
    // the edges lose the padding frames the model itself does not return
    const inner = (packed, wave) => near(packed.subarray(2048, wave.length - 2048), wave.subarray(2048, wave.length - 2048), 0.75, `${bins}x${frames}`, 5e-4);
    inner(vocals[0], input.left);
    inner(vocals[1], input.right);
  }
});

test('RoFormer plumbing: an untouched spectrum gives the song back, short or long', async () => {
  for (const length of [60000, 352800, 900000]) {
    const input = song(length);
    const { vocals } = await Dsp.roformer(input, async (spec) => spec.map((x) => x * 0.5), () => {});
    near(vocals[0], input.left, 0.5, `left ${length}`);
    near(vocals[1], input.right, 0.5, `right ${length}`);
  }
});

test('the sizes that are five times a power of two transform like the others', () => {
  const n = 5120; const wave = Float64Array.from({ length: n }, (_, i) => Math.cos(2 * Math.PI * 37 * i / n) * 0.5);
  let peak = 0; let where = 0;
  Dsp.forwardPair(n, (i) => wave[i], () => 0, (k, re, im) => { const size = Math.hypot(re, im); if (size > peak) { peak = size; where = k; } });
  assert.equal(where, 37);
  assert.ok(Math.abs(peak - n * 0.5 / 4) < 1e-6 * n, String(peak));
});

test('KARA 2 plumbing: what the network answers comes back as sound, without the top bins', async () => {
  for (const length of [60000, 700000]) {
    const tone = (hz) => Float32Array.from({ length }, (_, i) => 0.4 * Math.sin(2 * Math.PI * hz * i / 44100));
    const input = { left: tone(440), right: tone(3000) };
    const { backing } = await Dsp.roformer(input, async (spec) => [spec.map((x) => x * 0.5)], () => {}, Dsp.KARAOKE, ['backing']);
    // A tone that stops at once has a click above the bins this network knows.
    const inner = (packed, wave, gain, label) => near(packed.subarray(5120, length - 5120), wave.subarray(5120, length - 5120), gain, `${label} ${length}`);
    inner(backing[0], input.left, 0.5, 'left');
    inner(backing[1], input.right, 0.5, 'right');
    inner(Dsp.voices([input.left, input.right], backing, 16384).lead[0], input.left, 0.5, 'the lead is the rest');
  }
});

test('the voice masks: vocals of the song, then the backing of those vocals', async () => {
  const { bins, frames } = Dsp.VOICES; const input = song(600000); const total = bins * frames * 4;
  const answer = await Dsp.roformer(input, async (spec) => {
    const seen = Dsp.voicesInput(spec);
    // bin 3, right channel, frame 7: where the network looks for it
    assert.equal(seen[(3 * 2 + 1) * frames * 2 + 7 * 2 + 1], spec[bins * frames * 3 + 3 * frames + 7]);
    const masks = new Float32Array(total * 2);
    for (let i = 0; i < total; i += 2) { masks[i] = 0.5; masks[total + i] = 0.5; }
    return Dsp.voicesOutput(spec, masks);
  }, () => {}, Dsp.VOICES, ['vocals', 'backing']);
  near(answer.vocals[0], input.left, 0.5, 'vocals');
  near(answer.backing[1], input.right, 0.25, 'backing');
  near(Dsp.voices(answer.vocals, answer.backing, 1).lead[0], input.left, 0.25, 'lead');
});

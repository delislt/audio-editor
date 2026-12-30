'use strict';

// Around FLowHigh, which rebuilds the high frequencies of a voice: finds where
// the recording stops, draws the picture the network reads, takes its small
// steps, and joins only the new highs to the original sound. Follows the numpy
// version in audiosronnx (Apache-2.0) and FLowHigh (MIT). Needs ai-dsp.js.
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./ai-dsp.js') : root.AudioEditorDsp);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorHighs = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Dsp) {
  const RATE = 48000;
  const N = 2048;
  const HOP = 480;
  const BINS = N / 2 + 1;
  const MELS = 256;
  const FRAMES = 1000; // 10 seconds for each run
  const FADE = RATE / 2;
  const STEPS = 4;

  let filters = null;
  function melFilters() {
    if (filters) return filters;
    const toMel = (f) => (f < 1000 ? f * 3 / 200 : 15 + Math.log(f / 1000) * 27 / Math.log(6.4));
    const toHz = (m) => (m < 15 ? m * 200 / 3 : 1000 * Math.exp((m - 15) * Math.log(6.4) / 27));
    const low = toMel(20); const top = toMel(24000);
    const edges = Array.from({ length: MELS + 2 }, (_, i) => toHz(low + (top - low) * i / (MELS + 1)));
    filters = Array.from({ length: MELS }, (_, m) => {
      const [a, b, c] = edges.slice(m, m + 3); const weights = [];
      for (let k = 0; k < BINS; k++) { const f = k * RATE / N; const w = Math.max(0, Math.min((f - a) / (b - a), (c - f) / (c - b))) * 2 / (c - a); if (w > 0) weights.push([k, w]); }
      return weights;
    });
    return filters;
  }

  // Where the recording stops, in Hz: the highest frequency still within
  // `range` dB of the loudest one, on average.
  function findEdge(audio, range = 62) {
    const power = new Float64Array(BINS); let count = 0;
    const jump = Math.max(N, Math.floor(audio.length / 1500 / N) * N);
    const zero = () => 0;
    for (let at = 0; at + N <= audio.length; at += jump) { Dsp.forwardPair(N, (i) => audio[at + i], zero, (k, re, im) => { power[k] += re * re + im * im; }); count++; }
    if (!count) return RATE / 2;
    const smooth = Array.from(power, (_, k) => { let sum = 0; let n = 0; for (let j = Math.max(0, k - 3); j <= Math.min(BINS - 1, k + 3); j++) { sum += power[j]; n++; } return sum / n; });
    const least = Math.max(...smooth) * 10 ** (-range / 10);
    let k = BINS - 1; while (k > 0 && smooth[k] < least) k--;
    // A converter can leave faint mirror sounds above the real end, so a cliff
    // counts too: a deep drop with nothing as loud after it.
    const level = smooth.map((value) => 10 * Math.log10(value + 1e-12)); const bins = (hz) => Math.round(hz * N / RATE);
    const mean = (from, to) => { let sum = 0; let n = 0; for (let j = Math.max(0, from); j < Math.min(BINS, to); j++) { sum += level[j]; n++; } return n ? sum / n : -120; };
    let cliff = 0; let deepest = 16;
    for (let j = bins(2500); j < k - bins(300); j++) { const before = mean(j - bins(500), j - bins(100)); const drop = before - mean(j + bins(100), j + bins(500)); if (drop > deepest && Math.max(...level.slice(j + bins(100))) < before - 8) { deepest = drop; cliff = j; } }
    if (cliff) { const top = mean(cliff - bins(1300), cliff - bins(800)); let j = cliff - bins(800); while (j < cliff && mean(j - 2, j + 3) > top - 12) j++; return Math.max(0, j - bins(250)) * RATE / N; }
    return k * RATE / N;
  }

  // The published network keeps one tiny constant (1e-12) as a 64-bit number, and
  // the browser build of ONNX Runtime cannot read those. This rewrites it as a
  // 32-bit one in the same bytes; a two-letter comment fills the space left.
  function floatConstants(bytes) {
    const mark = [0x76, 0x61, 0x6c, 0x75, 0x65, 0x2a, 0x0c, 0x10, 0x0b, 0x4a, 0x08]; // value: tensor, 64-bit, 8 bytes
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let count = 0;
    for (let at = bytes.indexOf(mark[0]); at >= 0 && at + 19 <= bytes.length; at = bytes.indexOf(mark[0], at + 1)) {
      let same = 1; while (same < mark.length && bytes[at + same] === mark[same]) same++;
      if (same < mark.length) continue;
      const value = view.getFloat64(at + 11, true); bytes[at + 8] = 1; bytes[at + 10] = 4; view.setFloat32(at + 11, value, true); bytes.set([0x62, 2, 0x31, 0x32], at + 15); count++;
    }
    return count;
  }

  // Splits the sound at `edge` with a smooth 300 Hz step. `keepHigh` picks a side.
  function band(audio, edge, keepHigh) {
    const hop = N / 4; const out = new Float32Array(audio.length); const spare = new Float32Array(audio.length);
    const weights = new Float64Array(BINS); const width = 150;
    for (let k = 0; k < BINS; k++) { const x = Math.max(0, Math.min(1, (k * RATE / N - edge + width) / (2 * width))); const high = 0.5 - 0.5 * Math.cos(Math.PI * x); weights[k] = keepHigh ? high : 1 - high; }
    const re = new Float64Array(BINS); const im = new Float64Array(BINS); const zero = () => 0;
    for (let at = -N + hop; at < audio.length; at += hop) {
      Dsp.forwardPair(N, (i) => audio[at + i] || 0, zero, (k, a, b) => { re[k] = a * weights[k]; im[k] = b * weights[k]; });
      Dsp.backwardPair(N, (k, bin) => { bin[0] = re[k]; bin[1] = im[k]; bin[2] = 0; bin[3] = 0; }, out, spare, at);
    }
    // Four squared Hann windows always add up to 1.5.
    for (let i = 0; i < out.length; i++) out[i] /= 1.5;
    return out;
  }

  // Log-mel picture of 10 seconds from `start`: frames x 256.
  function picture(audio, start, gain, frames) {
    const pad = (N - HOP) / 2; const mels = melFilters(); const out = new Float32Array(frames * MELS);
    const size = new Float64Array(BINS); const zero = () => 0; const end = start + frames * HOP; const last = audio.length - 1;
    const at = (i) => { let n = i; if (n < start) n = 2 * start - n; if (n >= end) n = 2 * end - 2 - n; return n > last || n < 0 ? 0 : audio[n] * gain; };
    for (let f = 0; f < frames; f++) {
      const from = start - pad + f * HOP;
      Dsp.forwardPair(N, (i) => at(from + i), zero, (k, re, im) => { size[k] = Math.sqrt(re * re + im * im + 1e-9); });
      for (let m = 0; m < MELS; m++) { let sum = 0; const w = mels[m]; for (let j = 0; j < w.length; j++) sum += size[w[j][0]] * w[j][1]; out[f * MELS + m] = Math.log(Math.max(1e-5, sum)); }
    }
    return out;
  }

  // Always the same noise for the same place, so a run can be repeated.
  function noise(length, seed) {
    let a = seed >>> 0; const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const out = new Float32Array(length);
    for (let i = 0; i < length; i += 2) { const r = Math.sqrt(-2 * Math.log(1 - next())); const angle = 2 * Math.PI * next(); out[i] = r * Math.cos(angle); if (i + 1 < length) out[i + 1] = r * Math.sin(angle); }
    return out;
  }

  // audio: one channel at 48 kHz. engine: { flow(x, time, cond, frames), voice(mel, frames) }
  // Returns only the new highs, to be added to band(audio, edge, false).
  async function rebuild(audio, edge, engine, onProgress) {
    const out = new Float32Array(audio.length);
    let peak = 0; for (let i = 0; i < audio.length; i++) peak = Math.max(peak, Math.abs(audio[i]));
    if (peak < 1e-4) return out;
    const low = band(audio, edge, false);
    const size = FRAMES * HOP; const step = size - FADE;
    const count = Math.max(1, Math.ceil((audio.length - FADE) / step));
    for (let index = 0; index < count; index++) {
      const start = index * step;
      const frames = Math.max(8, Math.min(FRAMES, Math.ceil((audio.length - start) / HOP)));
      const cond = picture(low, start, 1 / peak, frames);
      const x = noise(cond.length, 1000 + index); for (let i = 0; i < x.length; i++) x[i] += cond[i];
      for (let s = 0; s < STEPS; s++) { const speed = await engine.flow(x, s / STEPS, cond, frames); for (let i = 0; i < x.length; i++) x[i] += speed[i] / STEPS; onProgress(index + (s + 1) / STEPS * 0.22, count); } // the voice network takes most of the time
      const mel = new Float32Array(x.length); for (let f = 0; f < frames; f++) for (let m = 0; m < MELS; m++) mel[m * frames + f] = x[f * MELS + m];
      const wave = await engine.voice(mel, frames);
      const highs = band(Float32Array.from(wave), edge, true);
      for (let i = 0; i < highs.length && start + i < audio.length; i++) {
        const fade = Math.min(index ? Math.min(1, i / FADE) : 1, index < count - 1 ? Math.min(1, (size - i) / FADE) : 1);
        out[start + i] += highs[i] * peak * fade;
      }
      onProgress(index + 1, count);
    }
    return out;
  }

  return { floatConstants, RATE, HOP, MELS, FRAMES, STEPS, findEdge, band, picture, noise, rebuild };
});

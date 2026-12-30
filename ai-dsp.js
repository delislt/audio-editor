'use strict';

// Signal processing around the AI models: Fourier transforms, the spectra each
// model expects, and joining overlapping sections. No browser APIs, so the
// tests can run it in Node. ai-worker.js loads it.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorDsp = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const plans = new Map();
  function plan(n) {
    if (!plans.has(n) && n % 5 === 0) {
      // Five transforms of a power of two, put together (see transformFive).
      const hann = new Float64Array(n); const cos = new Float64Array(n); const sin = new Float64Array(n);
      for (let i = 0; i < n; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); hann[i] = 0.5 - 0.5 * cos[i]; }
      plans.set(n, { five: plan(n / 5), cos, sin, hann, re: new Float64Array(n), im: new Float64Array(n), re5: new Float64Array(n), im5: new Float64Array(n) });
    } else if (!plans.has(n)) {
      const cos = new Float64Array(n / 2);
      const sin = new Float64Array(n / 2);
      for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
      const order = new Uint32Array(n);
      const bits = Math.log2(n);
      for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); order[i] = r; }
      const hann = new Float64Array(n);
      for (let i = 0; i < n; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
      plans.set(n, { cos, sin, order, hann, re: new Float64Array(n), im: new Float64Array(n) });
    }
    return plans.get(n);
  }

  // In place, on the plan's own buffers. `sign` is -1 forward, 1 backward.
  function transform(p, n, sign) {
    if (p.five) { transformFive(p, n, sign); return; }
    const { cos, sin, order, re, im } = p;
    for (let i = 0; i < n; i++) { const j = order[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = start + j;
          const b = a + half;
          const wr = cos[k];
          const wi = sign * sin[k];
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
  }

  // Sizes that are five times a power of two.
  function transformFive(p, n, sign) {
    const { five, cos, sin, re, im, re5, im5 } = p; const m = n / 5;
    for (let part = 0; part < 5; part++) {
      for (let i = 0; i < m; i++) { five.re[i] = re[i * 5 + part]; five.im[i] = im[i * 5 + part]; }
      transform(five, m, sign);
      re5.set(five.re.subarray(0, m), part * m); im5.set(five.im.subarray(0, m), part * m);
    }
    for (let k = 0; k < n; k++) {
      const row = k % m; let sumRe = re5[row]; let sumIm = im5[row];
      for (let part = 1; part < 5; part++) { const turn = (k * part) % n; const wr = cos[turn]; const wi = sign * sin[turn]; const a = re5[part * m + row]; const b = im5[part * m + row]; sumRe += a * wr - b * wi; sumIm += a * wi + b * wr; }
      re[k] = sumRe; im[k] = sumIm;
    }
  }

  // Two real frames share one transform: left travels as real, right as imaginary.
  // `write(bin, leftRe, leftIm, rightRe, rightIm)` is called for the first half.
  function forwardPair(n, fillLeft, fillRight, write) {
    const p = plan(n);
    for (let i = 0; i < n; i++) { const w = p.hann[i]; p.re[i] = fillLeft(i) * w; p.im[i] = fillRight(i) * w; }
    transform(p, n, -1);
    const { re, im } = p;
    for (let k = 0; k <= n / 2; k++) {
      const m = (n - k) % n;
      write(k, (re[k] + re[m]) / 2, (im[k] - im[m]) / 2, (im[k] + im[m]) / 2, (re[m] - re[k]) / 2);
    }
  }

  // The reverse, windowed again and added into `left`/`right` from `position`.
  function backwardPair(n, read, left, right, position, scale) {
    const p = plan(n);
    const { re, im } = p;
    const bin = new Float64Array(4);
    for (let k = 0; k <= n / 2; k++) {
      read(k, bin);
      if (k === 0 || k === n / 2) { bin[1] = 0; bin[3] = 0; }
      re[k] = bin[0] - bin[3]; im[k] = bin[1] + bin[2];
      if (k > 0 && k < n / 2) { re[n - k] = bin[0] + bin[3]; im[n - k] = bin[2] - bin[1]; }
    }
    transform(p, n, 1);
    const gain = (scale || 1) / n;
    for (let i = 0; i < n; i++) {
      const at = position + i;
      if (at < 0 || at >= left.length) continue;
      const w = p.hann[i] * gain;
      left[at] += re[i] * w; right[at] += im[i] * w;
    }
  }

  // Sum of the squared windows of `frames` frames, to divide an overlap-add by.
  function envelope(n, hop, frames, position, length) {
    const { hann } = plan(n);
    const sum = new Float32Array(length);
    for (let f = 0; f < frames; f++) for (let i = 0; i < n; i++) { const at = position + f * hop + i; if (at >= 0 && at < length) sum[at] += hann[i] * hann[i]; }
    return sum;
  }

  function reflect(i, n) {
    if (n === 1) return 0;
    const period = 2 * (n - 1);
    const m = ((i % period) + period) % period;
    return m < n ? m : period - m;
  }

  // Adds up overlapping sections. Finished audio is packed to 16-bit at once
  // (with 6 dB of headroom), so a long song never sits in memory as floats.
  class Stitcher {
    constructor(length, parts, span) {
      this.length = length;
      this.parts = parts.map(() => [new Int16Array(length), new Int16Array(length)]);
      this.sum = parts.map(() => [new Float32Array(span), new Float32Array(span)]);
      this.weight = new Float32Array(span);
      this.base = 0;
      this.span = span;
    }

    // Everything before `position` is complete: store it and move on.
    advance(position) {
      const done = Math.max(0, Math.min(this.length, position) - this.base);
      if (!done) return;
      const count = Math.min(done, this.span);
      this.sum.forEach((pair, part) => pair.forEach((data, channel) => {
        const out = this.parts[part][channel];
        for (let i = 0; i < count; i++) {
          const w = this.weight[i];
          const value = w > 1e-8 ? Math.round(data[i] / w * 16384) : 0;
          out[this.base + i] = value > 32767 ? 32767 : value < -32768 ? -32768 : value;
        }
        data.copyWithin(0, count); data.fill(0, this.span - count);
      }));
      this.weight.copyWithin(0, count); this.weight.fill(0, this.span - count);
      this.base += done;
    }

    // `start` may be negative and the section may run past the end.
    add(start, size, weightOf, part, left, right) {
      const from = Math.max(0, this.base - start);
      const to = Math.min(size, this.length - start);
      const shift = start - this.base;
      const [a, b] = this.sum[part];
      for (let i = from; i < to; i++) { const w = weightOf(i); a[shift + i] += left[i] * w; b[shift + i] += right[i] * w; if (part === 0) this.weight[shift + i] += w; }
    }

    finish() { this.advance(this.length); this.sum = null; return this.parts; }
  }

  // ---- Spleeter: how much of each bin is voice, from two magnitude networks ----
  const SPLEETER = { n: 4096, hop: 1024, bins: 1024, frames: 512, margin: 32 };

  async function spleeter({ left, right }, infer, onProgress) {
    const { n, hop, bins, frames, margin } = SPLEETER;
    const length = left.length;
    const total = Math.ceil(length / hop) + 1; // centred frames
    const stride = frames - margin * 2;
    const count = Math.max(1, Math.ceil(total / stride));
    const out = new Stitcher(length, ['vocals'], stride * hop + n * 2);
    const all = n / 2 + 1;
    const magnitudes = new Float32Array(2 * frames * bins);
    const mask = new Float32Array(2 * frames * bins);
    const spectrum = new Float32Array(stride * all * 4);
    const sample = (data, at) => (at >= 0 && at < length ? data[at] : 0);
    const waveLeft = new Float32Array((stride - 1) * hop + n);
    const waveRight = new Float32Array(waveLeft.length);
    for (let section = 0; section < count; section++) {
      const first = section * stride;
      magnitudes.fill(0);
      for (let f = 0; f < frames; f++) {
        const frame = first - margin + f;
        if (frame < 0 || frame >= total) continue;
        const at = frame * hop - n / 2;
        const inside = f >= margin && f < margin + stride;
        const base = (f - margin) * all * 4;
        forwardPair(n, (i) => sample(left, at + i), (i) => sample(right, at + i), (k, lr, li, rr, ri) => {
          if (k < bins) { magnitudes[f * bins + k] = Math.hypot(lr, li); magnitudes[(frames + f) * bins + k] = Math.hypot(rr, ri); }
          if (inside) { const o = base + k * 4; spectrum[o] = lr; spectrum[o + 1] = li; spectrum[o + 2] = rr; spectrum[o + 3] = ri; }
        });
      }
      const { vocals, accompaniment } = await infer(magnitudes);
      for (let i = 0; i < mask.length; i++) { const v = vocals[i] * vocals[i]; const a = accompaniment[i] * accompaniment[i]; mask[i] = (v + 5e-11) / (v + a + 1e-10); }
      waveLeft.fill(0); waveRight.fill(0);
      const used = Math.min(stride, total - first);
      for (let f = 0; f < used; f++) {
        const row = (f + margin) * bins;
        // The networks stop at 11 kHz. Above it, the highest band decides.
        let topLeft = 0; let topRight = 0;
        for (let k = bins - 128; k < bins; k++) { topLeft += mask[row + k] / 128; topRight += mask[frames * bins + row + k] / 128; }
        backwardPair(n, (k, bin) => {
          const o = (f * all + k) * 4;
          const l = k < bins ? mask[row + k] : topLeft;
          const r = k < bins ? mask[frames * bins + row + k] : topRight;
          bin[0] = spectrum[o] * l; bin[1] = spectrum[o + 1] * l; bin[2] = spectrum[o + 2] * r; bin[3] = spectrum[o + 3] * r;
        }, waveLeft, waveRight, f * hop);
      }
      const size = (used - 1) * hop + n;
      const window = envelope(n, hop, used, 0, size);
      // The waves already carry the window, so they are added as they are.
      for (let i = 0; i < size; i++) if (window[i] > 1e-8) { waveLeft[i] /= window[i]; waveRight[i] /= window[i]; }
      const start = first * hop - n / 2;
      out.add(start, size, (i) => window[i], 0, waveLeft, waveRight);
      out.advance(start + stride * hop);
      onProgress(section + 1, count);
    }
    const [vocals] = out.finish();
    return { vocals };
  }

  // ---- HTDemucs: a waveform and a spectrum answer, added together ----
  const DEMUCS = { segment: 343980, n: 4096, hop: 1024 };

  // `data` holds [source][L re, L im, R re, R im][bins][frames]. Some exports
  // already carry the extra bin and the two padding frames on each side.
  function demucsWave(data, source, bins, frames, left, right) {
    const { n, hop, segment } = DEMUCS;
    const pad = frames === 340 ? 0 : 2;
    const size = bins * frames;
    const base = source * 4 * size;
    const offset = n / 2 + Math.floor(hop / 2) * 3;
    left.fill(0); right.fill(0);
    const root = Math.sqrt(n); // the model works with orthonormal spectra
    for (let f = 0; f < frames; f++) {
      backwardPair(n, (k, bin) => {
        if (k >= bins || k >= n / 2) { bin[0] = bin[1] = bin[2] = bin[3] = 0; return; }
        const at = base + k * frames + f;
        bin[0] = data[at]; bin[1] = data[at + size]; bin[2] = data[at + size * 2]; bin[3] = data[at + size * 3];
      }, left, right, (f + pad) * hop - offset, root);
    }
    const key = `${n}:${segment}`;
    if (!demucsWave.window || demucsWave.key !== key) { demucsWave.key = key; demucsWave.window = envelope(n, hop, 340, -offset, segment); }
    const window = demucsWave.window;
    for (let i = 0; i < segment; i++) { left[i] /= window[i]; right[i] /= window[i]; }
  }

  async function demucs({ left, right }, wanted, infer, onProgress) {
    const { segment } = DEMUCS;
    const stride = Math.floor(segment * 0.75);
    const ramp = segment - stride;
    const length = left.length;
    const starts = [0];
    while (starts[starts.length - 1] + segment < length) starts.push(starts[starts.length - 1] + stride);
    const out = new Stitcher(length, wanted, segment);
    const waveLeft = new Float32Array(segment);
    const waveRight = new Float32Array(segment);
    for (let index = 0; index < starts.length; index++) {
      const start = starts[index];
      const size = Math.min(segment, length - start);
      out.advance(start);
      const { time, frequency, bins, frames } = await infer(left.subarray(start, start + size), right.subarray(start, start + size));
      wanted.forEach(([, source], part) => {
        if (frequency) demucsWave(frequency, source, bins, frames, waveLeft, waveRight); else { waveLeft.fill(0); waveRight.fill(0); }
        const base = source * 2 * segment;
        for (let i = 0; i < size; i++) { waveLeft[i] += time[base + i]; waveRight[i] += time[base + segment + i]; }
        out.add(start, size, (i) => Math.min(index === 0 ? 1 : Math.min(1, (i + 1) / ramp), index === starts.length - 1 ? 1 : Math.min(1, (size - i) / ramp)), part, waveLeft, waveRight);
      });
      onProgress(index + 1, starts.length);
    }
    return Object.fromEntries(out.finish().map((channels, part) => [wanted[part][0], channels]));
  }

  // ---- Mel-Band RoFormer: the vocal spectrum straight from the song's ----
  const ROFORMER = { n: 2048, hop: 441, segment: 352800, frames: 801, bins: 1025 };
  // The room remover is the same kind of network with other sizes, for one channel
  // at a time: its two halves of the spectrum are the left and the right one.
  const ROOM = { n: 2048, hop: 512, segment: 384000, frames: 751, bins: 1025 };

  // Two more networks with the same kind of input. KARA 2 takes the lead voice out
  // of what it hears; the highest bins are not its business, and it answers a
  // little low. The RoFormer below answers with masks, for longer sections.
  const KARAOKE = { n: 5120, hop: 1024, segment: 261120, frames: 256, bins: 2048, step: 195840, level: 1.065 };
  const VOICES = { n: 2048, hop: 441, segment: 484659, frames: 1100, bins: 1025 };

  function roformerInput(left, right, spec, sizes) {
    const { n, hop, frames, bins } = sizes || ROFORMER;
    const size = bins * frames;
    const length = left.length;
    for (let f = 0; f < frames; f++) {
      const at = f * hop - n / 2;
      forwardPair(n, (i) => left[reflect(at + i, length)], (i) => right[reflect(at + i, length)], (k, lr, li, rr, ri) => {
        if (k >= bins) return;
        const o = k * frames + f;
        spec[o] = lr; spec[size + o] = li; spec[size * 2 + o] = rr; spec[size * 3 + o] = ri;
      });
    }
  }

  function roformerWave(spec, left, right, sizes) {
    const { n, hop, frames, bins, segment } = sizes || ROFORMER;
    const size = bins * frames;
    left.fill(0); right.fill(0);
    for (let f = 0; f < frames; f++) {
      backwardPair(n, (k, bin) => { if (k >= bins) { bin[0] = bin[1] = bin[2] = bin[3] = 0; return; } const o = k * frames + f; bin[0] = spec[o]; bin[1] = spec[size + o]; bin[2] = spec[size * 2 + o]; bin[3] = spec[size * 3 + o]; }, left, right, f * hop - n / 2);
    }
    const key = `${n}:${hop}:${segment}`;
    if (roformerWave.key !== key) { roformerWave.window = envelope(n, hop, frames, -n / 2, segment); roformerWave.key = key; }
    for (let i = 0; i < segment; i++) { const w = roformerWave.window[i]; left[i] /= w; right[i] /= w; }
  }

  // `names` are the parts the network answers with: one spectrum, or a list of
  // spectra in that order.
  async function roformer({ left, right }, infer, onProgress, sizes, names) {
    const parts = names || ['vocals'];
    const { segment, frames, bins } = sizes || ROFORMER;
    const step = (sizes && sizes.step) || Math.floor(segment / 2);
    const fade = Math.floor(segment / 10);
    const length = left.length;
    const border = length > step * 2 ? step : 0; // longer songs also start and end on a full section
    const end = length + border;
    const starts = [];
    for (let s = -border; ; s += step) { starts.push(s); if (s + segment >= end) break; }
    const out = new Stitcher(length, parts, segment);
    const inLeft = new Float32Array(segment);
    const inRight = new Float32Array(segment);
    const waveLeft = new Float32Array(segment);
    const waveRight = new Float32Array(segment);
    const spec = new Float32Array(4 * bins * frames);
    for (let index = 0; index < starts.length; index++) {
      const start = starts[index];
      out.advance(Math.max(0, start));
      const inside = Math.min(segment, end - start);
      const mirror = inside > segment / 2;
      for (let i = 0; i < segment; i++) {
        const at = i < inside ? start + i : mirror ? start + reflect(i, inside) : -1;
        const from = i < inside || mirror ? reflect(at, length) : -1;
        inLeft[i] = from < 0 ? 0 : left[from]; inRight[i] = from < 0 ? 0 : right[from];
      }
      roformerInput(inLeft, inRight, spec, sizes);
      const answer = await infer(spec); const answers = names ? answer : [answer];
      const weight = (i) => Math.max(1e-6, Math.min(index > 0 ? Math.min(1, i / (fade - 1)) : 1, index < starts.length - 1 ? Math.min(1, (segment - 1 - i) / (fade - 1)) : 1));
      answers.forEach((one, part) => { roformerWave(one, waveLeft, waveRight, sizes); out.add(start, segment, weight, part, waveLeft, waveRight); });
      onProgress(index + 1, starts.length);
    }
    return Object.fromEntries(out.finish().map((channels, part) => [parts[part], channels]));
  }

  // The RoFormer that tells voices apart wants the two channels side by side in
  // each bin, with the real and imaginary parts together, and answers with two
  // masks: the vocals of the song, and the backing vocals of those vocals.
  function voicesInput(spec) {
    const { bins, frames } = VOICES; const size = bins * frames; const out = new Float32Array(size * 4);
    for (let k = 0; k < bins; k++) for (let c = 0; c < 2; c++) {
      let to = (k * 2 + c) * frames * 2; let from = k * frames;
      for (let f = 0; f < frames; f++, from++) { out[to++] = spec[c * 2 * size + from]; out[to++] = spec[(c * 2 + 1) * size + from]; }
    }
    return out;
  }

  function voicesOutput(spec, masks) {
    const { bins, frames } = VOICES; const size = bins * frames; const vocals = new Float32Array(size * 4); const backing = new Float32Array(size * 4);
    for (let k = 0; k < bins; k++) for (let c = 0; c < 2; c++) {
      let at = (k * 2 + c) * frames * 2; const re = c * 2 * size + k * frames; const im = re + size;
      for (let f = 0; f < frames; f++, at += 2) {
        const a = spec[re + f]; const b = spec[im + f]; const x = masks[at]; const y = masks[at + 1];
        const p = a * x - b * y; const q = a * y + b * x; const u = masks[size * 4 + at]; const v = masks[size * 4 + at + 1];
        vocals[re + f] = p; vocals[im + f] = q; backing[re + f] = p * u - q * v; backing[im + f] = p * v + q * u;
      }
    }
    return [vocals, backing];
  }

  // The lead voice is what the backing vocals leave behind, so the two always add
  // up to the vocals. `scale` turns the vocals into the 16-bit parts kept here.
  function voices(vocals, backing, scale) {
    return { lead: vocals.map((channel, c) => { const lead = new Int16Array(channel.length); for (let i = 0; i < lead.length; i++) lead[i] = Math.max(-32768, Math.min(32767, Math.round(channel[i] * scale - backing[c][i]))); return lead; }), backing };
  }

  // Windowed-sinc resampling. `ratio` is output length over input length. The
  // cut-off follows the lower rate, so going down does not alias.
  const TAPS = 32;
  const PHASES = 512;
  const tables = new Map();
  function sincTable(cutoff) {
    const key = cutoff.toFixed(4);
    if (tables.has(key)) return tables.get(key);
    const taps = Math.ceil(TAPS / cutoff / 2) * 2;
    const table = new Float32Array((PHASES + 1) * taps);
    for (let phase = 0; phase <= PHASES; phase++) {
      let sum = 0;
      for (let tap = 0; tap < taps; tap++) {
        const x = tap - taps / 2 + 1 - phase / PHASES;
        const w = x / (taps / 2);
        const window = Math.abs(w) >= 1 ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * w) + 0.08 * Math.cos(2 * Math.PI * w);
        const value = (Math.abs(x) < 1e-9 ? cutoff : Math.sin(Math.PI * x * cutoff) / (Math.PI * x)) * window;
        table[phase * taps + tap] = value;
        sum += value;
      }
      for (let tap = 0; tap < taps; tap++) table[phase * taps + tap] /= sum;
    }
    const result = { taps, table };
    if (tables.size > 8) tables.clear();
    tables.set(key, result);
    return result;
  }

  function resample(input, ratio, length) {
    const size = length || Math.max(1, Math.round(input.length * ratio));
    if (Math.abs(ratio - 1) < 1e-9) { const same = new Float32Array(size); same.set(input.subarray(0, size)); return same; }
    const output = new Float32Array(size);
    const { taps, table } = sincTable(Math.min(1, ratio) * 0.97);
    const half = taps / 2 - 1;
    const step = 1 / ratio;
    for (let i = 0; i < size; i++) {
      const position = i * step;
      const whole = Math.floor(position);
      const exact = (position - whole) * PHASES;
      const phase = Math.floor(exact);
      const mix = exact - phase;
      const row = phase * taps;
      const start = whole - half;
      let sum = 0;
      if (start >= 0 && start + taps <= input.length) {
        for (let tap = 0; tap < taps; tap++) { const a = table[row + tap]; sum += input[start + tap] * (a + (table[row + taps + tap] - a) * mix); }
      } else {
        for (let tap = 0; tap < taps; tap++) { const at = start + tap; if (at >= 0 && at < input.length) { const a = table[row + tap]; sum += input[at] * (a + (table[row + taps + tap] - a) * mix); } }
      }
      output[i] = sum;
    }
    return output;
  }

  return { resample, forwardPair, backwardPair, envelope, reflect, Stitcher, SPLEETER, DEMUCS, ROFORMER, ROOM, KARAOKE, VOICES, voicesInput, voicesOutput, voices, spleeter, demucs, demucsWave, roformer };
});

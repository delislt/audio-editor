'use strict';

// Audio maths for the Studio, shared by its worker and the tests: waveform
// peaks, resampling, pitch and time changes. Nothing here touches the page.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.StudioDsp = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // Waveforms keep the lowest and highest sample of each group of 256 frames,
  // then of 2048, 16384 and 131072. Drawing picks the level that fits the zoom.
  const PEAK_FRAMES = 256;
  const PEAK_STEP = 8;
  const PEAK_LEVELS = 4;

  const peakCount = (length) => Math.max(1, Math.ceil(length / PEAK_FRAMES));

  // Fills groups `from` to `to` of the finest level, so a long song can be
  // measured a bit at a time without copying it.
  function peakBase(channels, base, from, to) {
    const length = channels[0].length;
    for (let i = from; i < to; i++) {
      const end = Math.min(length, (i + 1) * PEAK_FRAMES);
      let low = 1; let high = -1;
      for (const channel of channels) for (let j = i * PEAK_FRAMES; j < end; j++) { const value = channel[j]; if (value < low) low = value; if (value > high) high = value; }
      base[i * 2] = Math.max(-127, Math.floor(low * 127));
      base[i * 2 + 1] = Math.min(127, Math.ceil(high * 127));
    }
    return base;
  }

  function peakLevels(base) {
    const levels = [base];
    while (levels.length < PEAK_LEVELS) {
      const below = levels[levels.length - 1];
      const size = Math.max(1, Math.ceil(below.length / 2 / PEAK_STEP));
      const next = new Int8Array(size * 2);
      for (let i = 0; i < size; i++) {
        let low = 127; let high = -127;
        for (let j = i * PEAK_STEP; j < Math.min(below.length / 2, (i + 1) * PEAK_STEP); j++) { if (below[j * 2] < low) low = below[j * 2]; if (below[j * 2 + 1] > high) high = below[j * 2 + 1]; }
        next[i * 2] = low; next[i * 2 + 1] = high;
      }
      levels.push(next);
    }
    return levels;
  }

  const peaks = (channels) => { const count = peakCount(channels[0].length); return peakLevels(peakBase(channels, new Int8Array(count * 2), 0, count)); };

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

  // Longer or shorter without changing the pitch (WSOLA): overlapping grains
  // are laid out at the new pace, and each one shifts a little to line up with
  // the wave before it. Channels move together, so the stereo image holds.
  function stretch(channels, factor, sampleRate, onProgress) {
    if (Math.abs(factor - 1) < 1e-6) return channels.map((channel) => channel.slice());
    const length = channels[0].length;
    const size = Math.max(1, Math.round(length * factor));
    const grain = Math.round(sampleRate * 0.06 / 2) * 2;
    const hop = grain / 2;
    const reach = Math.round(sampleRate * 0.012);
    const skip = 4; // the search uses every fourth sample
    const window = new Float32Array(grain);
    for (let i = 0; i < grain; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / grain);
    // A smoothed mono copy to compare grains.
    const guide = new Float32Array(Math.ceil(length / skip) + 1);
    for (let i = 0; i < guide.length; i++) { let sum = 0; for (const channel of channels) for (let j = 0; j < skip; j++) sum += channel[i * skip + j] || 0; guide[i] = sum; }
    const output = channels.map(() => new Float32Array(size));
    const overlap = Math.floor(hop / skip);
    const span = Math.floor(reach / skip);
    let previous = 0;
    const lay = (from, to) => {
      channels.forEach((channel, c) => {
        const target = output[c];
        for (let i = Math.max(0, -to); i < grain && to + i < size; i++) { const at = from + i; if (at >= 0 && at < length) target[to + i] += channel[at] * window[i]; }
      });
    };
    // The first half grain has no partner, so it starts before the audio.
    let count = 0;
    for (let to = -hop; to < size; to += hop, count++) {
      let from = Math.round((to + hop) / factor) - hop; // same moment at the middle of both
      if (count) {
        // What would follow the last grain naturally.
        const natural = Math.round((previous + hop) / skip);
        const center = Math.round(from / skip);
        let best = 0; let score = -Infinity;
        for (let shift = -span; shift <= span; shift++) {
          const start = center + shift;
          if (start < 0 || start + overlap >= guide.length) continue;
          let dot = 0; let energy = 1e-9;
          for (let i = 0; i < overlap; i += 2) { const b = guide[start + i]; dot += (guide[natural + i] || 0) * b; energy += b * b; }
          const value = dot / Math.sqrt(energy) - Math.abs(shift) * 1e-9;
          if (value > score) { score = value; best = shift; }
        }
        from = (center + best) * skip;
        if (natural * skip >= 0 && Math.abs(previous + hop - from) < skip) from = previous + hop;
      }
      lay(from, to);
      previous = from;
      if (onProgress && count % 200 === 0) onProgress(to / size);
    }
    return output;
  }

  // Everything a clip needs that cannot be done while playing. The result is as
  // long as the input times `options.stretch`.
  function process(channels, options, onProgress) {
    let result = channels;
    const pitch = Math.pow(2, (options.semitones || 0) / 12);
    const factor = (options.stretch || 1) * pitch;
    const size = Math.max(1, Math.round(channels[0].length * (options.stretch || 1)));
    if (Math.abs(factor - 1) > 1e-6) result = stretch(result, factor, options.sampleRate, onProgress);
    if (Math.abs(pitch - 1) > 1e-6) result = result.map((channel) => resample(channel, 1 / pitch, size));
    if (options.reverse) result = result.map((channel) => (channels.includes(channel) ? channel.slice() : channel).reverse());
    return result;
  }

  // ---------------- Spectrogram ----------------
  // Rows go from 30 Hz to 20 kHz on the mel scale, the way ears space pitch.
  const SPECTRUM = { size: 2048, rows: 192, columns: 256, low: 30, high: 20000, floor: -92, ceiling: -12 };
  const mel = (hz) => 2595 * Math.log10(1 + hz / 700);
  const unmel = (value) => 700 * (10 ** (value / 2595) - 1);
  const topOf = (sampleRate) => Math.min(SPECTRUM.high, sampleRate / 2);
  const melShare = (hz, sampleRate) => (mel(hz) - mel(SPECTRUM.low)) / (mel(topOf(sampleRate)) - mel(SPECTRUM.low));
  // Which bins feed each row, and how much.
  const rowTables = new Map();
  function rowsFor(sampleRate) {
    if (!rowTables.has(sampleRate)) {
      const { size, rows, low } = SPECTRUM; const bottom = mel(low); const span = mel(topOf(sampleRate)) - bottom; const bin = (row) => unmel(bottom + span * row / rows) * size / sampleRate;
      rowTables.set(sampleRate, Array.from({ length: rows }, (_, row) => [bin(row), bin(row + 1)]));
    }
    return rowTables.get(sampleRate);
  }

  // `pieces` holds windows of SPECTRUM.size samples one after another, `per` for
  // each column. Gives rows x columns bytes, lowest row first: 0 is silence.
  function spectrum(pieces, per, sampleRate) {
    const { size, rows, floor, ceiling } = SPECTRUM; const half = size / 2; const count = Math.floor(pieces.length / size); const columns = Math.ceil(count / per);
    const window = new Float32Array(size); for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size);
    const cos = new Float32Array(half); const sin = new Float32Array(half); for (let i = 0; i < half; i++) { cos[i] = Math.cos(2 * Math.PI * i / size); sin[i] = -Math.sin(2 * Math.PI * i / size); }
    const flip = new Uint16Array(size); const bits = Math.log2(size); for (let i = 0; i < size; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); flip[i] = r; }
    const re = new Float32Array(size); const im = new Float32Array(size); const power = new Float32Array(half + 1); const output = new Uint8Array(rows * columns); const table = rowsFor(sampleRate);
    for (let column = 0; column < columns; column++) {
      power.fill(0);
      for (let part = 0; part < per; part++) {
        const at = (column * per + part) * size; if (at >= pieces.length) break;
        for (let i = 0; i < size; i++) { re[flip[i]] = pieces[at + i] * window[i]; } im.fill(0);
        for (let width = 2; width <= size; width *= 2) {
          const step = size / width; const middle = width / 2;
          for (let start = 0; start < size; start += width) for (let k = 0; k < middle; k++) { const a = start + k; const b = a + middle; const c = cos[k * step]; const s = sin[k * step]; const x = re[b] * c - im[b] * s; const y = re[b] * s + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; }
        }
        for (let k = 0; k <= half; k++) { const value = re[k] * re[k] + im[k] * im[k]; if (value > power[k]) power[k] = value; }
      }
      for (let row = 0; row < rows; row++) {
        const [from, to] = table[row]; let value = 0;
        // Low rows are narrower than a bin, so they blend two; high ones keep the loudest.
        if (to - from < 1) { const k = Math.min(half - 1, Math.floor((from + to) / 2)); const mix = (from + to) / 2 - k; value = power[k] * (1 - mix) + power[k + 1] * mix; } else for (let k = Math.floor(from); k <= Math.min(half, Math.ceil(to)); k++) if (power[k] > value) value = power[k];
        const db = 10 * Math.log10(value * 16 / size / size + 1e-14); output[row * columns + column] = Math.max(0, Math.min(255, Math.round((db - floor) / (ceiling - floor) * 255)));
      }
    }
    return output;
  }

  // A complex transform of a power of two, in place, on its own `re` and `im`.
  function transformer(size) {
    const half = size / 2; const cos = new Float64Array(half); const sin = new Float64Array(half); for (let i = 0; i < half; i++) { cos[i] = Math.cos(2 * Math.PI * i / size); sin[i] = Math.sin(2 * Math.PI * i / size); }
    const flip = new Uint32Array(size); const bits = Math.log2(size); for (let i = 0; i < size; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); flip[i] = r; }
    return (re, im, sign) => {
      for (let i = 0; i < size; i++) { const j = flip[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let width = 2; width <= size; width *= 2) {
        const step = size / width; const middle = width / 2;
        for (let start = 0; start < size; start += width) for (let k = 0; k < middle; k++) { const a = start + k; const b = a + middle; const c = cos[k * step]; const s = sign * sin[k * step]; const x = re[b] * c - im[b] * s; const y = re[b] * s + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; }
      }
    };
  }

  // ---------------- Noise reduction from a sample ----------------
  // Left and right travel as the two halves of one complex signal and get the
  // same gain in each band, so the stereo image stays.
  const NOISE = { size: 2048, hop: 512 };
  const hann = (size) => Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
  function loadFrame(channels, at, window, re, im) {
    const [left, right] = channels; for (let i = 0; i < re.length; i++) { const from = at + i; const inside = from >= 0 && from < left.length; re[i] = inside ? left[from] * window[i] : 0; im[i] = inside && right ? right[from] * window[i] : 0; }
  }
  // Power of each band, both channels averaged.
  function bandPower(re, im, power, count) { const { size } = NOISE; for (let k = 0; k <= size / 2; k++) { const m = (size - k) % size; power[k] = (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) / 2 / count; } }

  function noiseProfile(channels) {
    const { size, hop } = NOISE; const transform = transformer(size); const window = hann(size); const re = new Float64Array(size); const im = new Float64Array(size); const power = new Float64Array(size / 2 + 1); const mean = new Float32Array(size / 2 + 1); let frames = 0; const used = channels.slice(0, 2);
    for (let at = 0; at === 0 || at + size <= used[0].length; at += hop) { loadFrame(used, at, window, re, im); transform(re, im, -1); bandPower(re, im, power, used.length); for (let k = 0; k < mean.length; k++) mean[k] += power[k]; frames += 1; }
    // A sample shorter than a frame fills only part of it.
    const share = Math.min(1, used[0].length / size); return mean.map((value) => value / frames / share);
  }

  // options: { reduction (dB), sensitivity (dB over the sample), smoothing (bands) }
  function denoise(channels, profile, options, onProgress) {
    const { size, hop } = NOISE; const half = size / 2; const used = channels.slice(0, 2); const { length } = used[0]; const transform = transformer(size); const window = hann(size);
    const floor = Math.pow(10, -options.reduction / 20); const limit = profile.map((value) => value * Math.pow(10, options.sensitivity / 10) + 1e-12); const smoothing = Math.round(options.smoothing || 0);
    const release = Math.pow(floor, hop / (0.12 * (options.sampleRate || 48000))); const ring = Array.from({ length: 5 }, () => ({ re: new Float64Array(size), im: new Float64Array(size), power: new Float64Array(half + 1), at: -1 }));
    const gain = new Float64Array(half + 1).fill(floor); const drawn = new Float64Array(half + 1); const sure = new Uint8Array(half + 1); const output = used.map(() => new Float32Array(length)); const count = Math.ceil((length + size) / hop) + 2;
    for (let frame = 0; frame < count; frame++) {
      const slot = ring[frame % 5]; slot.at = frame * hop - size + hop; loadFrame(used, slot.at, window, slot.re, slot.im); transform(slot.re, slot.im, -1); bandPower(slot.re, slot.im, slot.power, used.length);
      if (frame < 2) continue; const now = ring[(frame - 2) % 5];
      for (let k = 0; k <= half; k++) {
        // The second loudest of five moments decides: one stray peak is still noise.
        let first = 0; let second = 0; for (let j = 0; j < 5; j++) { const value = ring[j].power[k]; if (value > first) { second = first; first = value; } else if (value > second) second = value; }
        sure[k] = second > limit[k] * 4 ? 1 : 0; gain[k] = second > limit[k] ? 1 : Math.max(floor, gain[k] * release);
      }
      if (smoothing) { const logs = gain.map(Math.log); let sum = 0; let n = 0; for (let k = 0; k <= Math.min(half, smoothing - 1); k++) { sum += logs[k]; n += 1; } for (let k = 0; k <= half; k++) { if (k + smoothing <= half) { sum += logs[k + smoothing]; n += 1; } if (k - smoothing - 1 >= 0) { sum -= logs[k - smoothing - 1]; n -= 1; } drawn[k] = Math.exp(sum / n); } } else drawn.set(gain);
      // Smoothing may not touch a band that is clearly music or voice.
      for (let k = 0; k <= half; k++) { const g = sure[k] ? 1 : drawn[k]; now.re[k] *= g; now.im[k] *= g; if (k && k < half) { now.re[size - k] *= g; now.im[size - k] *= g; } }
      transform(now.re, now.im, 1);
      for (let i = 0; i < size; i++) { const to = now.at + i; if (to < 0 || to >= length) continue; const w = window[i] / size / 1.5; output[0][to] += now.re[i] * w; if (output[1]) output[1][to] += now.im[i] * w; }
      if (onProgress && frame % 200 === 0) onProgress(frame / count);
    }
    return channels.map((channel, c) => output[c] || channel.slice());
  }

  // The quietest stretch that is not digital silence: [from, to] in frames.
  function quietPart(channels, sampleRate, seconds) {
    const { length } = channels[0]; const size = Math.min(length, Math.round(sampleRate * (seconds || 0.5))); const step = Math.max(1, Math.round(sampleRate / 40)); const blocks = Math.floor(length / step); const energy = new Float64Array(blocks);
    for (let b = 0; b < blocks; b++) { let sum = 0; for (const channel of channels) for (let i = b * step; i < (b + 1) * step; i++) sum += channel[i] * channel[i]; energy[b] = sum; }
    const span = Math.max(1, Math.floor(size / step)); let best = -1; let least = Infinity;
    for (let b = 0; b + span <= blocks; b++) { let sum = 0; let silent = false; for (let i = b; i < b + span; i++) { sum += energy[i]; if (energy[i] / step < 1e-11) silent = true; } if (!silent && sum < least) { least = sum; best = b; } }
    return best < 0 ? null : [best * step, Math.min(length, best * step + size)];
  }

  // ---------------- Clicks and pops ----------------
  // Each block is predicted from the samples before it. What no prediction
  // explains, and lasts next to nothing, is a click; it is redrawn from the sound
  // on both sides (least squares, as in Godsill and Rayner).
  const ORDER = 32;
  function predictor(data, from, size) {
    const lags = new Float64Array(ORDER + 1); const piece = new Float64Array(size); for (let i = 0; i < size; i++) piece[i] = (data[from + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / size));
    for (let lag = 0; lag <= ORDER; lag++) { let sum = 0; for (let i = lag; i < size; i++) sum += piece[i] * piece[i - lag]; lags[lag] = sum; }
    if (lags[0] < 1e-9) return null; lags[0] *= 1.0001; const a = new Float64Array(ORDER + 1); a[0] = 1; let error = lags[0];
    for (let i = 1; i <= ORDER; i++) { let sum = lags[i]; for (let j = 1; j < i; j++) sum += a[j] * lags[i - j]; const k = -sum / error; const old = a.slice(); for (let j = 1; j < i; j++) a[j] = old[j] + k * old[i - j]; a[i] = k; error *= 1 - k * k; if (error <= 0) return null; }
    return a;
  }
  function redraw(data, a, from, size) {
    const b = new Float64Array(ORDER + 1); for (let l = 0; l <= ORDER; l++) for (let i = 0; i + l <= ORDER; i++) b[l] += a[i] * a[i + l];
    const right = new Float64Array(size); for (let i = 0; i < size; i++) { let sum = 0; for (let l = -ORDER; l <= ORDER; l++) { const at = i + l; if (at < 0 || at >= size) sum -= b[Math.abs(l)] * (data[from + at] || 0); } right[i] = sum; }
    // Cholesky; the matrix is banded, symmetric and positive.
    const low = Array.from({ length: size }, () => new Float64Array(size));
    for (let i = 0; i < size; i++) for (let j = Math.max(0, i - ORDER); j <= i; j++) { let sum = b[i - j]; for (let k = Math.max(0, i - ORDER, j - ORDER); k < j; k++) sum -= low[i][k] * low[j][k]; if (i === j) { if (sum <= 1e-12) return; low[i][i] = Math.sqrt(sum); } else low[i][j] = sum / low[j][j]; }
    for (let i = 0; i < size; i++) { let sum = right[i]; for (let k = Math.max(0, i - ORDER); k < i; k++) sum -= low[i][k] * right[k]; right[i] = sum / low[i][i]; }
    for (let i = size - 1; i >= 0; i--) { let sum = right[i]; for (let k = i + 1; k < Math.min(size, i + ORDER + 1); k++) sum -= low[k][i] * right[k]; right[i] = sum / low[i][i]; }
    for (let i = 0; i < size; i++) data[from + i] = right[i];
  }
  // options: { sensitivity (0 to 100), width (longest click, ms), sampleRate }
  function declick(channels, options, onProgress) {
    const block = 1024; const widest = Math.max(4, Math.round(options.width / 1000 * options.sampleRate)); const strict = 30 * Math.pow(6, -options.sensitivity / 100); let count = 0; const error = new Float64Array(block); const sorted = new Float64Array(block);
    const result = channels.map((channel, c) => {
      const data = Float32Array.from(channel); let done = 0;
      for (let start = 0; start < data.length; start += block) {
        if (onProgress && start % (block * 100) === 0) onProgress((c + start / data.length) / channels.length);
        let spans = [];
        // A click spoils the very prediction that finds it, so each repair is
        // followed by a new prediction, a new search and a better repair.
        for (let pass = 0; pass < 4; pass++) {
          const a = predictor(data, start - block / 2, block * 2); if (!a) break;
          // Seen from before and from after: a click surprises both ways, the
          // start of a note only one.
          for (let i = 0; i < block; i++) { let ahead = 0; let behind = 0; const at = start + i; for (let j = 0; j <= ORDER; j++) { ahead += a[j] * (data[at - j] || 0); behind += a[j] * (data[at + j] || 0); } error[i] = Math.min(Math.abs(ahead), Math.abs(behind)); }
          sorted.set(error); sorted.sort(); const scale = Math.max(1e-5, sorted[block >> 1] * 1.4826); const limit = scale * strict; const edge = Math.min(limit, scale * 4); const before = spans.length; const found = [];
          for (let i = 0; i < block; i++) {
            if (error[i] <= limit) continue; let first = i; let last = i;
            for (let j = i - 1; j >= 0 && first - j <= 4; j--) if (error[j] > edge) first = j;
            for (let j = i + 1; j < block && j - last <= 6; j++) if (error[j] > edge) last = j;
            if (last - first < widest) found.push([start + first - 1, start + last + 2]); i = last;
          }
          if (!found.length && (!before || pass > 1)) break;
          spans = [...spans, ...found].sort((x, y) => x[0] - y[0]).reduce((list, span) => { const last = list[list.length - 1]; if (last && span[0] <= last[1] + 4 && Math.max(last[1], span[1]) - last[0] <= widest * 2) last[1] = Math.max(last[1], span[1]); else list.push(span.slice()); return list; }, []).filter(([from, to]) => from > ORDER && to + ORDER < data.length);
          spans.forEach(([from, to]) => redraw(data, a, from, to - from));
        }
        spans.forEach(([from, to]) => { if (from >= done) count += 1; done = to; });
      }
      return data;
    });
    return { channels: result, count };
  }

  // ---------------- Auto duck ----------------
  // When a track speaks: [[from, to]] in seconds, pauses shorter than `pause` joined.
  function loudParts(channels, sampleRate, options) {
    const step = Math.round(sampleRate * 0.02); const { length } = channels[0]; const limit = Math.pow(10, options.threshold / 10); const parts = []; let open = null;
    for (let at = 0; at < length; at += step) {
      let sum = 0; const from = Math.max(0, at - step); const to = Math.min(length, at + step * 2); for (const channel of channels) for (let i = from; i < to; i++) sum += channel[i] * channel[i];
      if (sum / channels.length / (to - from) > limit) { if (!open) { open = [at / sampleRate, 0]; } open[1] = Math.min(length, at + step) / sampleRate; } else if (open && at / sampleRate - open[1] > options.pause) { parts.push(open); open = null; }
    }
    if (open) parts.push(open); return parts.filter(([from, to]) => to - from >= 0.06);
  }

  // ---------------- Generated sounds ----------------
  // options: { kind, seconds, sampleRate, level (dB of the peaks), ... }
  function generate(options, random) {
    const rate = options.sampleRate; const size = Math.max(1, Math.round(options.seconds * rate)); const chance = random || Math.random; const peak = Math.pow(10, options.level / 20);
    const finish = (channels, edge) => { let most = 1e-9; channels.forEach((channel) => channel.forEach((value) => { most = Math.max(most, Math.abs(value)); })); const scale = peak / (options.kind === 'noise' ? most : 1); const fade = Math.min(size / 2, rate * edge); channels.forEach((channel) => { for (let i = 0; i < size; i++) channel[i] *= scale * Math.min(1, (i + 1) / (fade + 1), (size - i) / (fade + 1)); }); return channels; };
    if (options.kind === 'noise') {
      return finish([0, 1].map(() => {
        const data = new Float32Array(size); const p = new Float64Array(7); let last = 0;
        for (let i = 0; i < size; i++) {
          const white = chance() * 2 - 1;
          if (options.color === 'pink') { p[0] = 0.99886 * p[0] + white * 0.0555179; p[1] = 0.99332 * p[1] + white * 0.0750759; p[2] = 0.969 * p[2] + white * 0.153852; p[3] = 0.8665 * p[3] + white * 0.3104856; p[4] = 0.55 * p[4] + white * 0.5329522; p[5] = -0.7616 * p[5] - white * 0.016898; data[i] = p[0] + p[1] + p[2] + p[3] + p[4] + p[5] + p[6] + white * 0.5362; p[6] = white * 0.115926; } else if (options.color === 'brown') { last = last * 0.998 + white * 0.02; data[i] = last; } else data[i] = white;
        }
        return data;
      }), 0.005);
    }
    const data = new Float32Array(size);
    if (options.kind === 'click') {
      const beat = 60 / options.bpm * rate; for (let n = 0; n * beat < size; n++) { const first = n % options.beats === 0; const from = Math.round(n * beat); const hz = first ? 1600 : 1000; for (let i = 0; i < rate * 0.05 && from + i < size; i++) data[from + i] = (first ? 1 : 0.6) * Math.sin(2 * Math.PI * hz * i / rate) * Math.exp(-i / rate * 90) * Math.min(1, i / 24); }
      return [data.map((value) => value * peak)];
    }
    // Square and saw round their corners, so they do not alias.
    const corner = (t, step) => { if (t < step) { const x = t / step; return x + x - x * x - 1; } if (t > 1 - step) { const x = (t - 1) / step; return x * x + x + x + 1; } return 0; };
    const end = options.end || options.frequency; let phase = 0;
    for (let i = 0; i < size; i++) {
      const step = Math.min(0.45, options.frequency * Math.pow(end / options.frequency, i / size) / rate);
      if (options.wave === 'square') data[i] = (phase < 0.5 ? 1 : -1) + corner(phase, step) - corner((phase + 0.5) % 1, step); else if (options.wave === 'saw') data[i] = 2 * phase - 1 - corner(phase, step); else if (options.wave === 'triangle') data[i] = 1 - 4 * Math.abs(((phase + 0.25) % 1) - 0.5); else data[i] = Math.sin(2 * Math.PI * phase);
      phase += step; if (phase >= 1) phase -= 1;
    }
    return finish([data], 0.005);
  }

  function peakOf(channels) {
    let peak = 0;
    channels.forEach((channel) => { for (let i = 0; i < channel.length; i++) { const value = Math.abs(channel[i]); if (value > peak) peak = value; } });
    return peak;
  }

  return { PEAK_FRAMES, PEAK_STEP, PEAK_LEVELS, peakCount, peakBase, peakLevels, peaks, resample, stretch, process, peakOf, SPECTRUM, spectrum, melShare, noiseProfile, denoise, quietPart, declick, loudParts, generate };
});

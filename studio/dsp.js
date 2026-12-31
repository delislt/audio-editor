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

  function peakOf(channels) {
    let peak = 0;
    channels.forEach((channel) => { for (let i = 0; i < channel.length; i++) { const value = Math.abs(channel[i]); if (value > peak) peak = value; } });
    return peak;
  }

  return { PEAK_FRAMES, PEAK_STEP, PEAK_LEVELS, peakCount, peakBase, peakLevels, peaks, resample, stretch, process, peakOf, SPECTRUM, spectrum, melShare };
});

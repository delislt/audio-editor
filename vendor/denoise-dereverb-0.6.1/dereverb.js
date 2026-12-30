// node_modules/fourier-transform/index.js
var TWO_PI = 6.283185307179586;
var cache = /* @__PURE__ */ new Map();
var lastN = 0;
var lastEntry = null;
function init(N) {
  const half = N >>> 1;
  const x = new Float64Array(N);
  const spectrum = new Float64Array(half);
  const im = new Float64Array(half + 1);
  const re = x.subarray(0, half + 1);
  const complex = [re, im];
  const bSi = 2 / N;
  const bits = 31 - Math.clz32(N);
  const perm = new Uint32Array(N);
  for (let i = 0; i < N; i++) {
    let rev = 0, v = i;
    for (let j = 0; j < bits; j++) {
      rev = rev << 1 | v & 1;
      v >>= 1;
    }
    perm[i] = rev;
  }
  let total = 0, n2 = 2, nn = half;
  const stages = [];
  while (nn = nn >>> 1) {
    n2 = n2 << 1;
    const n8 = n2 >>> 3;
    const count = n8 > 1 ? n8 - 1 : 0;
    stages.push({ offset: total, count });
    total += count;
  }
  const tw = new Float64Array(total << 2);
  n2 = 2;
  nn = half;
  let si = 0;
  while (nn = nn >>> 1) {
    n2 = n2 << 1;
    const n8 = n2 >>> 3;
    const e = TWO_PI / n2;
    const off = stages[si].offset << 2;
    for (let j = 1; j < n8; j++) {
      const a = j * e;
      const s = Math.sin(a), c = Math.cos(a);
      const idx = off + (j - 1 << 2);
      tw[idx] = c;
      tw[idx + 1] = s;
      tw[idx + 2] = 4 * c * (c * c - 0.75);
      tw[idx + 3] = 4 * s * (0.75 - s * s);
    }
    si++;
  }
  const entry = { x, spectrum, complex, bSi, tw, stages, perm };
  cache.set(N, entry);
  return entry;
}
function getEntry(N) {
  if (N === lastN) return lastEntry;
  const entry = cache.get(N) || init(N);
  lastN = N;
  lastEntry = entry;
  return entry;
}
function transform(input) {
  const N = input.length;
  if (N < 2 || N & N - 1) throw Error("Input length must be a power of 2 (>= 2).");
  const entry = getEntry(N);
  const { x, tw, stages, perm } = entry;
  for (let i = 0; i < N; i++) x[i] = input[perm[i]];
  for (let ix = 0, id = 4; ix < N; id *= 4) {
    for (let i0 = ix; i0 < N; i0 += id) {
      const t = x[i0] - x[i0 + 1];
      x[i0] += x[i0 + 1];
      x[i0 + 1] = t;
    }
    ix = 2 * (id - 1);
  }
  let n2 = 2, nn = N >>> 1, si = 0;
  while (nn = nn >>> 1) {
    let ix = 0;
    n2 = n2 << 1;
    let id = n2 << 1;
    const n4 = n2 >>> 2;
    const n8 = n2 >>> 3;
    do {
      if (n4 !== 1) {
        for (let i0 = ix; i0 < N; i0 += id) {
          let i1 = i0, i2 = i1 + n4, i3 = i2 + n4, i4 = i3 + n4;
          let t1 = x[i3] + x[i4];
          x[i4] -= x[i3];
          x[i3] = x[i1] - t1;
          x[i1] += t1;
          i1 += n8;
          i2 += n8;
          i3 += n8;
          i4 += n8;
          t1 = x[i3] + x[i4];
          let t2 = x[i3] - x[i4];
          t1 = -t1 * Math.SQRT1_2;
          t2 *= Math.SQRT1_2;
          const st1 = x[i2];
          x[i4] = t1 + st1;
          x[i3] = t1 - st1;
          x[i2] = x[i1] - t2;
          x[i1] += t2;
        }
      } else {
        for (let i0 = ix; i0 < N; i0 += id) {
          const i1 = i0, i3 = i1 + 2, i4 = i3 + 1;
          const t1 = x[i3] + x[i4];
          x[i4] -= x[i3];
          x[i3] = x[i1] - t1;
          x[i1] += t1;
        }
      }
      ix = (id << 1) - n2;
      id = id << 2;
    } while (ix < N);
    const { offset, count } = stages[si];
    for (let j = 0; j < count; j++) {
      const ti = offset + j << 2;
      const cc1 = tw[ti], ss1 = tw[ti + 1], cc3 = tw[ti + 2], ss3 = tw[ti + 3];
      ix = 0;
      id = n2 << 1;
      do {
        for (let i0 = ix; i0 < N; i0 += id) {
          const i1 = i0 + j + 1;
          const i2 = i1 + n4;
          const i3 = i2 + n4;
          const i4 = i3 + n4;
          const i5 = i0 + n4 - j - 1;
          const i6 = i5 + n4;
          const i7 = i6 + n4;
          const i8 = i7 + n4;
          let t2 = x[i7] * cc1 - x[i3] * ss1;
          let t1 = x[i7] * ss1 + x[i3] * cc1;
          let t4 = x[i8] * cc3 - x[i4] * ss3;
          let t3 = x[i8] * ss3 + x[i4] * cc3;
          const st1 = t2 - t4;
          t2 += t4;
          t4 = st1;
          x[i8] = t2 + x[i6];
          x[i3] = t2 - x[i6];
          const st2 = t3 - t1;
          t1 += t3;
          t3 = st2;
          x[i4] = t3 + x[i2];
          x[i7] = t3 - x[i2];
          x[i6] = x[i1] - t1;
          x[i1] += t1;
          x[i2] = t4 + x[i5];
          x[i5] -= t4;
        }
        ix = (id << 1) - n2;
        id = id << 2;
      } while (ix < N);
    }
    si++;
  }
  return entry;
}
function fft(input, output) {
  const entry = transform(input);
  const N = input.length;
  const half = N >>> 1;
  const { x, complex } = entry;
  if (output) {
    const re = output[0], im2 = output[1];
    for (let k = 0; k <= half; k++) re[k] = x[k];
    im2[0] = 0;
    im2[half] = 0;
    for (let k = 1; k < half; k++) im2[k] = x[N - k];
    return output;
  }
  const im = complex[1];
  im[0] = 0;
  im[half] = 0;
  for (let k = 1; k < half; k++) im[k] = x[N - k];
  return complex;
}
function inverseTransform(N, entry) {
  const { x, tw, stages } = entry;
  const numStages = stages.length;
  let n2 = N << 1;
  for (let s = 0; s < numStages; s++) {
    n2 >>= 1;
    const n4 = n2 >>> 2;
    const n8 = n4 >>> 1;
    const si = numStages - 1 - s;
    let ix = 0, id = n2 << 1;
    do {
      for (let i0 = ix; i0 < N; i0 += id) {
        const i1 = i0, i2 = i1 + n4, i3 = i2 + n4, i4 = i3 + n4;
        let t1 = x[i1] - x[i3];
        x[i1] += x[i3];
        x[i2] += x[i2];
        x[i4] += x[i4];
        x[i3] = t1 - x[i4];
        x[i4] += t1;
      }
      ix = (id << 1) - n2;
      id <<= 2;
    } while (ix < N);
    if (n8 >= 1) {
      ix = 0;
      id = n2 << 1;
      do {
        for (let i0 = ix; i0 < N; i0 += id) {
          const j1 = i0 + n8, j2 = j1 + n4, j3 = j2 + n4, j4 = j3 + n4;
          let t1 = x[j1] - x[j2];
          x[j1] += x[j2];
          let t2 = x[j4] + x[j3];
          x[j2] = x[j4] - x[j3];
          t2 = -t2 * Math.SQRT2;
          t1 *= Math.SQRT2;
          x[j3] = t2 + t1;
          x[j4] = t2 - t1;
        }
        ix = (id << 1) - n2;
        id <<= 2;
      } while (ix < N);
    }
    const { offset, count } = stages[si];
    for (let j = 0; j < count; j++) {
      const ti = offset + j << 2;
      const cc1 = tw[ti], ss1 = tw[ti + 1], cc3 = tw[ti + 2], ss3 = tw[ti + 3];
      ix = 0;
      id = n2 << 1;
      do {
        for (let i0 = ix; i0 < N; i0 += id) {
          const i1 = i0 + j + 1;
          const i2 = i1 + n4;
          const i3 = i2 + n4;
          const i4 = i3 + n4;
          const i5 = i0 + n4 - j - 1;
          const i6 = i5 + n4;
          const i7 = i6 + n4;
          const i8 = i7 + n4;
          let t1 = x[i1] - x[i6];
          x[i1] += x[i6];
          let t2 = x[i5] - x[i2];
          x[i5] += x[i2];
          let t3 = x[i8] + x[i3];
          x[i6] = x[i8] - x[i3];
          let t4 = x[i4] + x[i7];
          x[i2] = x[i4] - x[i7];
          const t5 = t1 - t4;
          t1 += t4;
          t4 = t2 - t3;
          t2 += t3;
          x[i7] = t5 * ss1 - t4 * cc1;
          x[i3] = t5 * cc1 + t4 * ss1;
          x[i4] = t1 * cc3 - t2 * ss3;
          x[i8] = t1 * ss3 + t2 * cc3;
        }
        ix = (id << 1) - n2;
        id <<= 2;
      } while (ix < N);
    }
  }
  for (let ix = 0, id = 4; ix < N; id *= 4) {
    for (let i0 = ix; i0 < N; i0 += id) {
      const t = x[i0] - x[i0 + 1];
      x[i0] += x[i0 + 1];
      x[i0 + 1] = t;
    }
    ix = 2 * (id - 1);
  }
}
function ifft(re, im, output) {
  const bins = re.length;
  const N = bins - 1 << 1;
  if (N < 2 || N & N - 1) throw Error("Input must have N/2+1 bins where N is power of 2 (>= 2).");
  const entry = getEntry(N);
  const { x } = entry;
  const half = N >>> 1;
  x[0] = re[0];
  x[half] = re[half];
  for (let k = 1; k < half; k++) {
    x[k] = re[k];
    x[N - k] = im[k];
  }
  inverseTransform(N, entry);
  const { perm } = entry, inv = 1 / N;
  if (output && output.buffer !== x.buffer) {
    for (let i = 0; i < N; i++) output[i] = x[perm[i]] * inv;
    return output;
  }
  for (let i = 0; i < N; i++) {
    const j = perm[i];
    if (i < j) {
      const t = x[i];
      x[i] = x[j];
      x[j] = t;
    }
  }
  for (let i = 0; i < N; i++) x[i] *= inv;
  if (output) {
    for (let i = 0; i < N; i++) output[i] = x[i];
    return output;
  }
  return x;
}

// node_modules/window-function/util.js
var { cos, sin, abs, exp, sqrt, PI, cosh, acosh, acos, pow, log10 } = Math;
var PI2 = 2 * PI;

// node_modules/window-function/hann.js
function hann(i, N) {
  return 0.5 - 0.5 * cos(PI2 * i / (N - 1));
}

// node_modules/@audio/stft/util.js
var PI22 = Math.PI * 2;
var _hannCache = /* @__PURE__ */ new Map();
function hannWindow(N) {
  let w = _hannCache.get(N);
  if (w) return w;
  w = new Float64Array(N);
  for (let i = 0; i < N; i++) w[i] = hann(i, N + 1);
  _hannCache.set(N, w);
  return w;
}
function normFloor(win, hop) {
  let N = win.length, min = Infinity;
  for (let i = 0; i < hop; i++) {
    let s = 0;
    for (let j = i; j < N; j += hop) s += win[j] * win[j];
    if (s > 0 && s < min) min = s;
  }
  return min === Infinity ? 0 : min;
}

// node_modules/@audio/stft/stft.js
function frame(data, pos, win, half, process, state, ctx, sc, complex) {
  let N = win.length, f = sc.f;
  for (let i = 0; i < N; i++) {
    let j = pos + i;
    f[i] = (data[j < 0 ? -j : j] || 0) * win[i];
  }
  let re = sc.re, im = sc.im;
  fft(f, sc.spec);
  if (complex) {
    let r3 = process(re, im, state, ctx);
    if (r3) {
      if (r3.re !== re) for (let k = 0; k <= half; k++) re[k] = r3.re[k];
      if (r3.im !== im) for (let k = 0; k <= half; k++) im[k] = r3.im[k];
    }
    return ifft(re, im);
  }
  let mag = sc.mag, phase = sc.phase;
  for (let k = 0; k <= half; k++) {
    mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
    phase[k] = Math.atan2(im[k], re[k]);
  }
  let r = process(mag, phase, state, ctx), m = r ? r.mag : mag, p = r ? r.phase : phase;
  let r2 = sc.r2, i2 = sc.i2;
  for (let k = 0; k <= half; k++) {
    r2[k] = m[k] * Math.cos(p[k]);
    i2[k] = m[k] * Math.sin(p[k]);
  }
  return ifft(r2, i2);
}
function scratch(N, half) {
  let re = new Float64Array(half + 1), im = new Float64Array(half + 1);
  return {
    f: new Float64Array(N),
    re,
    im,
    spec: [re, im],
    // fft's output pair, made once: an array a frame is an allocation a frame
    mag: new Float64Array(half + 1),
    phase: new Float64Array(half + 1),
    r2: new Float64Array(half + 1),
    i2: new Float64Array(half + 1)
  };
}
function stftBatch(data, process, opts) {
  let N = opts?.frameSize || 2048;
  let hop = opts?.hopSize || N >> 2;
  let half = N >> 1;
  let win = hannWindow(N);
  let ctx = { hop, half, N, fs: opts?.fs || 44100, freqPerBin: PI22 / N };
  let complex = !!opts?.complex;
  let outLen = data.length;
  let out = new Float32Array(outLen);
  let norm = new Float32Array(outLen);
  let state = {};
  let sc = scratch(N, half);
  let pos = hop - N;
  while (pos < outLen) {
    ctx.pos = pos;
    let sf = frame(data, pos, win, half, process, state, ctx, sc, complex);
    for (let i = Math.max(0, -pos); i < N && pos + i < outLen; i++) {
      out[pos + i] += sf[i] * win[i];
      norm[pos + i] += win[i] * win[i];
    }
    pos += hop;
  }
  let nf = normFloor(win, hop);
  for (let i = 0; i < outLen; i++) {
    let n = Math.max(norm[i], nf);
    if (n > 1e-8) out[i] /= n;
  }
  return out;
}
function stftAnalyse(data, visit, opts) {
  let N = opts?.frameSize || 2048;
  let hop = opts?.hopSize || N >> 2;
  let half = N >> 1;
  let win = hannWindow(N);
  let f = new Float64Array(N);
  let mag = new Float64Array(half + 1), phase = new Float64Array(half + 1);
  for (let pos = 0; pos + N <= data.length; pos += hop) {
    for (let i = 0; i < N; i++) f[i] = data[pos + i] * win[i];
    let [re, im] = fft(f);
    for (let k = 0; k <= half; k++) {
      mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      phase[k] = Math.atan2(im[k], re[k]);
    }
    visit(mag, phase, pos);
  }
}

// node_modules/@audio/denoise-dereverb/dereverb.js
var ORDER = 0.11;
var ITER = 3;
var Q = 0.1;
var C = -1 / Math.log(0.9);
var QDRY = 0.02;
var DRY = -37.5;
var SPREAD = -9;
var PAUSES = 0.5;
var CAP = 2;
var GATE = 0.01;
var EDGES = [0, 250, 500, 1e3, 2e3, 4e3];
var MID = [2, 5];
var HLO = -150;
var HSTEP = 0.1;
var HN = 2e3;
var GMIN = 0.2;
var ADD = 0.85;
var XIMIN = 1e-3;
var REF_DT = 128 / 16e3;
var LOW = 200;
var HIGH = 4e3;
var HOLD = 0.3;
var HELD = 3e-4;
var BEAT = [0.3, 1.5];
var PULSE = 1.5;
var frame2 = (fs) => 2 ** Math.round(Math.log2(0.04 * fs));
function framing(opts = {}) {
  let fs = opts.fs || 44100, N = opts.frameSize || frame2(fs), hop = opts.hopSize || N >> 2, dt = hop / fs;
  return { ...opts, fs, frameSize: N, hopSize: hop, D: Math.max(1, Math.round(N / hop)), K: Math.max(1, Math.round(ORDER / dt)) };
}
function dereverb(data, opts = {}) {
  if (!ArrayBuffer.isView(data)) throw new TypeError("dereverb(data, opts): the fit needs the whole take (there is no stream form since 0.3)");
  let o = framing(opts), w = room(o), m = opts.music ?? "pass";
  if (m !== "pass" && m !== "enhance") throw new TypeError(`dereverb: music is 'pass' or 'enhance', not ${m}`);
  if (!data.length) return new Float32Array(0);
  if (m === "pass" && music(data, o)) return Float32Array.from(data);
  for (let i = 0; i < ITER; i++) {
    stftBatch(data, w.fit(i), o);
    w.solve();
  }
  stftBatch(data, w.read(cuts(data, o)), o);
  let s = w.scale();
  return s ? stftBatch(data, w.take(C * (opts.strength ?? 1), s), o) : Float32Array.from(data);
}
function cuts(data, { frameSize: N, hopSize: hop }) {
  let n = data.length, c = new Int32Array(n + 1);
  for (let i = 0, a = 0; i <= n; i++) {
    if (i < n && data[i] === 0) continue;
    let cut = i - a >= hop;
    for (let j = a; j < i; j++) c[j + 1] = c[j] + (cut ? 1 : 0);
    if (i < n) c[i + 1] = c[i];
    a = i + 1;
  }
  return (pos) => pos + N > n || c[Math.min(n, Math.max(pos + N, -pos))] > c[Math.max(0, pos)];
}
function music(data, { frameSize: N, hopSize: hop, fs }) {
  let F = (N >> 1) + 1, bands = [], B = [], tot = [], top = 0, k0 = Math.ceil(LOW * N / fs), k1 = Math.min(F - 1, Math.floor(HIGH * N / fs));
  for (let e = 100, a = Math.ceil(e * N / fs); (e *= 2 ** (1 / 3)) < 8e3 * 1.01; ) {
    let b = Math.min(F, Math.ceil(e * N / fs));
    if (b > a) bands.push([a, b]);
    a = b;
  }
  stftAnalyse(data, (mag) => {
    let p = bands.map(([a, b]) => {
      let s = 0;
      for (let k = a; k < b; k++) s += mag[k] * mag[k];
      return s;
    });
    B.push(p);
    tot.push(p.reduce((s, v) => s + v, 0));
    for (let k = k0; k < k1; k++) top = Math.max(top, mag[k] * mag[k]);
  }, { frameSize: N, hopSize: hop });
  let T = B.length, K = Math.round(HOLD * fs / hop);
  if (T < 2) return false;
  let srt = Float64Array.from(tot).sort(), on = tot.map((v) => v > srt[Math.floor(0.99 * (T - 1))] * 10 ** -3.5);
  let o = new Float64Array(T), mean = 0;
  for (let t2 = 1; t2 < T; t2++) if (on[t2]) for (let j = 0; j < bands.length; j++) o[t2] += Math.max(0, Math.log10((B[t2][j] + 1e-30) / (B[t2 - 1][j] + 1e-30)));
  for (let t2 = 0; t2 < T; t2++) mean += o[t2] / T;
  let r0 = 0, ac = [], pulse = 0;
  for (let t2 = 0; t2 < T; t2++) r0 += (o[t2] -= mean) ** 2;
  for (let L = Math.round(BEAT[0] * fs / hop); L <= Math.round(BEAT[1] * fs / hop) && L < T; L++) {
    let s = 0;
    for (let t2 = L; t2 < T; t2++) s += o[t2] * o[t2 - L];
    ac.push(r0 > 0 ? s / r0 * T / (T - L) : 0);
  }
  for (let i = 1; i + 1 < ac.length; i++) if (ac[i] > ac[i - 1] && ac[i] >= ac[i + 1]) pulse = Math.max(pulse, ac[i]);
  if (pulse * Math.sqrt(data.length / fs) > PULSE) return true;
  if (T < K) return false;
  let n = k1 - k0, P = new Float64Array(K * n), pk = new Uint8Array(K * n), held = 0, all = 0, t = 0;
  stftAnalyse(data, (mag) => {
    let r = t % K * n;
    pk.fill(0, r, r + n);
    for (let k = k0; k < k1; k++) {
      P[r + k - k0] = mag[k] * mag[k];
      if (mag[k] > mag[k - 1] && mag[k] > mag[k + 1]) for (let j = Math.max(k0, k - 1); j < Math.min(k1, k + 2); j++) pk[r + j - k0] = 1;
    }
    let s = t - K + 1, q0 = (s % K + K) % K * n;
    if (s >= 0 && on[s]) for (let k = 0; k < n; k++) {
      let v = P[q0 + k];
      if (v < top * 1e-3) continue;
      all += v;
      let lo = v, hi = v, ok = true;
      for (let i = 0; i < K && ok; i++) {
        let q = i * n + k;
        ok = pk[q] === 1;
        lo = Math.min(lo, P[q]);
        hi = Math.max(hi, P[q]);
      }
      if (ok && hi < 2 * lo) held += v;
    }
    t++;
  }, { frameSize: N, hopSize: hop });
  return all > 0 && held / all > HELD;
}
function room({ frameSize: N, hopSize: hop, fs, D, K }) {
  let F = (N >> 1) + 1, M = D + K, KK = K * K, NB = EDGES.length;
  let yr = new Float64Array(M * F), yi = new Float64Array(M * F), ix = new Int32Array(K);
  let gr = new Float64Array(F * K), gi = new Float64Array(F * K), wk = new Float64Array(F * K);
  let Rr = new Float64Array(F * KK), Ri = new Float64Array(F * KK), rr = new Float64Array(F * K), ri = new Float64Array(F * K);
  let br = new Float64Array(K), bi = new Float64Array(K), dr = 0, di = 0, t = 0, top = 0, first = true;
  let band = Int32Array.from({ length: F }, (_, f) => EDGES.findLastIndex((e) => e <= f * fs / N));
  let psum = new Float64Array(NB), cells = new Float64Array(NB), hist = new Float64Array(NB * HN), mid = [];
  function push(mag, phase) {
    if (t === 0) {
      yr.fill(0);
      yi.fill(0);
    }
    let c = t % M * F;
    for (let f = 0; f < F; f++) {
      yr[c + f] = mag[f] * Math.cos(phase[f]);
      yi[c + f] = mag[f] * Math.sin(phase[f]);
      if (first) {
        let p = mag[f] * mag[f];
        if (p > top) top = p;
        psum[band[f]] += p;
        cells[band[f]]++;
      }
    }
    for (let i = 0; i < K; i++) ix[i] = ((t - D - i) % M + M) % M * F;
    return c;
  }
  function predict(c, f) {
    let g = f * K;
    dr = yr[c + f];
    di = yi[c + f];
    for (let i = 0; i < K; i++) {
      let xr = br[i] = yr[ix[i] + f], xi = bi[i] = yi[ix[i] + f];
      dr -= gr[g + i] * xr + gi[g + i] * xi;
      di -= gr[g + i] * xi - gi[g + i] * xr;
    }
  }
  function past(f) {
    let g = f * K, u = 0;
    for (let i = 0; i < K; i++) u += wk[g + i] * (br[i] * br[i] + bi[i] * bi[i]);
    return u;
  }
  function quantile(b, q) {
    let h = b * HN, n = 0, cum = 0;
    for (let k = 0; k < HN; k++) n += hist[h + k];
    if (n <= 20) return 0;
    for (let k = 0; k < HN; k++) if ((cum += hist[h + k]) >= q * n) return 10 ** ((HLO + (k + 0.5) * HSTEP) / 10);
  }
  let gmean = (v) => Math.exp(v.reduce((a, x) => a + Math.log(Math.max(x, 1e-30)), 0) / v.length);
  return {
    fit: (i) => {
      t = 0;
      first = i === 0;
      if (first) {
        gr.fill(0);
        gi.fill(0);
      }
      Rr.fill(0);
      Ri.fill(0);
      rr.fill(0);
      ri.fill(0);
      return (mag, phase) => {
        let c = push(mag, phase), floor = top * 1e-10 + 1e-30;
        for (let f = 0; f < F; f++) {
          let ur = yr[c + f], ui = yi[c + f];
          if (ur * ur + ui * ui <= floor) continue;
          predict(c, f);
          let w = 1 / Math.max(dr * dr + di * di, floor), q = f * KK, g = f * K;
          for (let a = 0; a < K; a++) {
            let ar = br[a] * w, ai = bi[a] * w;
            rr[g + a] += ar * ur + ai * ui;
            ri[g + a] += ai * ur - ar * ui;
            for (let b = a, p = q + a * K; b < K; b++) {
              Rr[p + b] += ar * br[b] + ai * bi[b];
              Ri[p + b] += ai * br[b] - ar * bi[b];
            }
          }
        }
        t++;
        return { mag, phase };
      };
    },
    solve: () => {
      for (let f = 0; f < F; f++) {
        cholesky(Rr, Ri, rr, ri, gr, gi, f, K);
        let g = f * K, e = 0;
        for (let i = 0; i < K; i++) e += wk[g + i] = gr[g + i] * gr[g + i] + gi[g + i] * gi[g + i];
        for (let i = 0; i < K; i++) wk[g + i] = e > 0 ? wk[g + i] / e : 0;
      }
    },
    // 10 log10 |y|²/Σ wₖ|y(t−D−k)|² of each cell that sounds and has a past (over GATE of its band's mean power),
    // per band; the 0.5–4 kHz power of each frame
    read: (edge) => {
      t = 0;
      first = false;
      hist.fill(0);
      mid.length = 0;
      let floor = top * 1e-10 + 1e-30, mean = psum.map((p, b) => cells[b] ? p / cells[b] : 0);
      return (mag, phase, state, ctx) => {
        let c = push(mag, phase), e = 0, cut = edge(ctx.pos);
        for (let f = 0; f < F; f++) {
          let p = mag[f] * mag[f], b = band[f];
          if (b >= MID[0] && b < MID[1]) e += p;
          if (p <= floor || cut) continue;
          predict(c, f);
          let u = past(f);
          if (!(u > GATE * mean[b])) continue;
          let k = Math.floor((10 * Math.log10(p / u) - HLO) / HSTEP);
          hist[b * HN + Math.min(HN - 1, Math.max(0, k))]++;
        }
        mid.push(e);
        t++;
        return { mag, phase };
      };
    },
    scale: () => {
      let s = EDGES.map((_, b) => quantile(b, Q)), m = gmean(s.slice(...MID)), fall = gmean(EDGES.slice(...MID).map((_, i) => quantile(MID[0] + i, QDRY)));
      let top2 = mid.reduce((a, e) => Math.max(a, e), 0), on = mid.filter((e) => e > top2 * 1e-6), avg = on.reduce((a, e) => a + e, 0) / on.length;
      let low = on.length ? on.filter((e) => e < 0.5 * avg).length / on.length : 1;
      if (10 * Math.log10(Math.max(fall, 1e-30)) < DRY || 10 * Math.log10(Math.max(fall, 1e-30) / m) < SPREAD || low < PAUSES) return null;
      let cen = EDGES.map((e, b) => Math.log2(Math.sqrt(Math.max(e, 125) * (EDGES[b + 1] ?? fs / 2)))), cap = m * 10 ** (CAP / 10);
      s = s.map((v) => Math.min(v, cap));
      return Float64Array.from({ length: F }, (_, f) => {
        let x = Math.log2(Math.max(f * fs / N, 1)), b = cen.findLastIndex((c) => c <= x);
        return b < 0 ? s[0] : b === NB - 1 ? s[b] : s[b] + (s[b + 1] - s[b]) * (x - cen[b]) / (cen[b + 1] - cen[b]);
      });
    },
    take: (beta, s) => {
      t = 0;
      first = false;
      let a = ADD ** (hop / fs / REF_DT), eta = new Float64Array(F);
      return (mag, phase) => {
        let c = push(mag, phase);
        for (let f = 0; f < F; f++) {
          predict(c, f);
          let lr = beta * s[f] * past(f), d2 = dr * dr + di * di, G = 1;
          if (lr > 0) {
            let gm = d2 / lr, xi = Math.max(a * eta[f] + (1 - a) * Math.max(gm - 1, 0), XIMIN);
            G = Math.min(1, Math.max(GMIN, xi / (1 + xi) * Math.exp(0.5 * e1(gm * xi / (1 + xi)))));
            eta[f] = G * G * gm;
          }
          mag[f] = Math.min(G * Math.sqrt(d2), mag[f]);
          phase[f] = Math.atan2(di, dr);
        }
        t++;
        return { mag, phase };
      };
    }
  };
}
function cholesky(Rr, Ri, rr, ri, gr, gi, f, K) {
  let q = f * K * K, g = f * K, tr = 0;
  for (let a = 0; a < K; a++) tr += Rr[q + a * K + a];
  if (!(tr > 0)) {
    gr.fill(0, g, g + K);
    gi.fill(0, g, g + K);
    return;
  }
  let Lr = new Float64Array(K * K), Li = new Float64Array(K * K), load = tr / K * 1e-6;
  for (let j = 0; j < K; j++) {
    let s = Rr[q + j * K + j] + load;
    for (let k = 0; k < j; k++) s -= Lr[j * K + k] ** 2 + Li[j * K + k] ** 2;
    let d = Math.sqrt(Math.max(s, load));
    Lr[j * K + j] = d;
    for (let i = j + 1; i < K; i++) {
      let sr = Rr[q + j * K + i], si = -Ri[q + j * K + i];
      for (let k = 0; k < j; k++) {
        sr -= Lr[i * K + k] * Lr[j * K + k] + Li[i * K + k] * Li[j * K + k];
        si -= Li[i * K + k] * Lr[j * K + k] - Lr[i * K + k] * Li[j * K + k];
      }
      Lr[i * K + j] = sr / d;
      Li[i * K + j] = si / d;
    }
  }
  let zr = new Float64Array(K), zi = new Float64Array(K);
  for (let i = 0; i < K; i++) {
    let sr = rr[g + i], si = ri[g + i];
    for (let k = 0; k < i; k++) {
      sr -= Lr[i * K + k] * zr[k] - Li[i * K + k] * zi[k];
      si -= Lr[i * K + k] * zi[k] + Li[i * K + k] * zr[k];
    }
    zr[i] = sr / Lr[i * K + i];
    zi[i] = si / Lr[i * K + i];
  }
  for (let i = K - 1; i >= 0; i--) {
    let sr = zr[i], si = zi[i];
    for (let k = i + 1; k < K; k++) {
      sr -= Lr[k * K + i] * gr[g + k] + Li[k * K + i] * gi[g + k];
      si -= Lr[k * K + i] * gi[g + k] - Li[k * K + i] * gr[g + k];
    }
    gr[g + i] = sr / Lr[i * K + i];
    gi[g + i] = si / Lr[i * K + i];
  }
}
function e1(v) {
  if (v <= 0) return 30;
  if (v < 1) return ((((107857e-8 * v - 976004e-8) * v + 0.05519968) * v - 0.24991055) * v + 0.99999193) * v - 0.57721566 - Math.log(v);
  return Math.exp(-v) / v * (0.2677737343 + v * (8.6347608925 + v * (18.059016973 + v * (8.5733287401 + v)))) / (3.9584969228 + v * (21.0996530827 + v * (25.6329561486 + v * (9.5733223454 + v))));
}
export {
  dereverb as default
};

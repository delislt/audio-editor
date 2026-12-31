'use strict';

// Renders audio with our own arithmetic instead of the browser's offline
// renderer. Safari protects people from being tracked by their audio hardware:
// it multiplies every sample that a page reads from an OfflineAudioContext by
// a random number. In a song that is a hiss that follows the bass. Nothing
// here reads audio back from the browser's renderer, so the file is exact.
//
// `Context` has the parts of Web Audio that the editor uses, with the same
// formulas as the browsers (filters, compressor, reverb, panner, delays), so an
// export sounds like the playback. It runs in blocks and lets the page breathe.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorCleanRender = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  const BLOCK = 128;
  const HALF_PI = Math.PI / 2;
  const toGain = (db) => Math.pow(10, db / 20);
  const toDb = (gain) => 20 * Math.log10(gain);
  const SILENCE = new Float32Array(BLOCK);

  class Buffer {
    constructor(channels, length, sampleRate) {
      this.numberOfChannels = channels; this.length = length; this.sampleRate = sampleRate; this.duration = length / sampleRate;
      this.data = Array.from({ length: channels }, () => new Float32Array(length));
    }
    getChannelData(channel) { return this.data[channel]; }
    copyToChannel(source, channel, from) { this.data[channel].set(source.subarray(0, Math.max(0, this.length - (from || 0))), from || 0); }
  }

  // ---------------- Parameters ----------------
  class Param {
    constructor(context, value, min, max) { this.context = context; this.base = value; this.min = min; this.max = max; this.events = []; this.inputs = []; this.values = new Float32Array(BLOCK); this.steady = true; this.now = value; this.at = 0; }
    get value() { return this.now; }
    set value(value) { this.base = this.now = Number(value); if (this.events.length) this.setValueAtTime(value, this.context.currentTime); }
    add(event) { let i = this.events.length; while (i && this.events[i - 1].time > event.time) i--; this.events.splice(i, 0, event); return this; }
    setValueAtTime(value, time) { return this.add({ type: 'set', value, time }); }
    linearRampToValueAtTime(value, time) { return this.add({ type: 'linear', value, time }); }
    exponentialRampToValueAtTime(value, time) { return this.add({ type: 'exp', value, time }); }
    setTargetAtTime(value, time, constant) { return this.add({ type: 'target', value, time, constant }); }
    setValueCurveAtTime(curve, time, duration) { return this.add({ type: 'curve', curve: Float32Array.from(curve), value: curve[curve.length - 1], time, duration }); }
    cancelScheduledValues(time) { this.events = this.events.filter((event) => event.time < time); return this; }

    // The value at one moment. `at` is the first event still ahead.
    read(time) {
      const { events } = this;
      while (this.at < events.length && events[this.at].time <= time) {
        const event = events[this.at];
        // A target curve starts from wherever the line was.
        if (event.type === 'target') event.from = this.after(this.at - 1, event.time);
        this.at++;
      }
      return this.after(this.at - 1, time);
    }

    after(index, time) {
      const { events } = this; const last = events[index]; const next = events[index + 1];
      let start = this.base; let from = 0;
      if (last) {
        start = last.value; from = last.time;
        if (last.type === 'target') { start = last.constant > 0 ? last.value + (last.from - last.value) * Math.exp(-(time - last.time) / last.constant) : last.value; }
        else if (last.type === 'curve') {
          const x = (time - last.time) / last.duration;
          if (x < 1) { const place = x * (last.curve.length - 1); const i = Math.floor(place); return last.curve[i] + (last.curve[Math.min(i + 1, last.curve.length - 1)] - last.curve[i]) * (place - i); }
          from = last.time + last.duration;
        }
      }
      if (!next || (next.type !== 'linear' && next.type !== 'exp') || (last && last.type === 'target')) return start;
      const x = Math.min(1, Math.max(0, (time - from) / (next.time - from)));
      if (next.type === 'linear') return start + (next.value - start) * x;
      return start * next.value > 0 ? start * Math.pow(next.value / start, x) : start;
    }

    // Fills `values` for this block. `steady` means one value for all of it.
    run(time, step) {
      const { events, values } = this;
      const waiting = this.at >= events.length && !(events.length && ((events[events.length - 1].type === 'target' && Math.abs(this.now - events[events.length - 1].value) > 1e-9) || (events[events.length - 1].type === 'curve' && time < events[events.length - 1].time + events[events.length - 1].duration + step * BLOCK)));
      if (!this.inputs.length && (!events.length || waiting)) {
        const value = events.length ? events[events.length - 1].value : this.base;
        this.steady = true; this.now = values[0] = Math.min(this.max, Math.max(this.min, value)); return;
      }
      this.steady = !events.length && !this.inputs.length;
      for (let i = 0; i < BLOCK; i++) values[i] = events.length ? this.read(time + i * step) : this.base;
      this.inputs.forEach(({ node, output }) => {
        const bus = node.outs[output]; if (bus.silent) return;
        const [a, b] = bus.data; for (let i = 0; i < BLOCK; i++) values[i] += bus.count > 1 ? (a[i] + b[i]) / 2 : a[i];
      });
      for (let i = 0; i < BLOCK; i++) values[i] = Math.min(this.max, Math.max(this.min, values[i]));
      this.now = values[BLOCK - 1];
    }
  }

  // ---------------- Nodes ----------------
  // An output, or an input after adding up what is connected to it: one or two
  // channels. Silence is only marked, so nodes can skip their work.
  class Bus {
    constructor() { this.own = [new Float32Array(BLOCK), new Float32Array(BLOCK)]; this.data = this.own; this.count = 1; this.silent = true; }
    clear() { this.silent = true; this.data = this.own; this.own[0].fill(0); this.own[1].fill(0); }
  }

  class Node {
    constructor(context, inputs, outputs) {
      this.context = context; this.numberOfInputs = inputs; this.numberOfOutputs = outputs; this.channelCount = 2; this.channelCountMode = 'max'; this.params = [];
      this.links = Array.from({ length: inputs }, () => []); this.ins = Array.from({ length: inputs }, () => new Bus()); this.outs = Array.from({ length: outputs }, () => new Bus());
      context.nodes.push(this);
    }

    param(value, min, max) { const param = new Param(this.context, value, min === undefined ? -3.4e38 : min, max === undefined ? 3.4e38 : max); this.params.push(param); return param; }

    connect(target, output, input) {
      const link = { node: this, output: output || 0 };
      const list = target instanceof Param ? target.inputs : target.links[input || 0];
      if (!list.some((item) => item.node === this && item.output === link.output)) list.push(link);
      return target instanceof Param ? undefined : target;
    }

    disconnect(target) {
      const cut = (list) => { for (let i = list.length - 1; i >= 0; i--) if (list[i].node === this) list.splice(i, 1); };
      if (target) { if (target instanceof Param) cut(target.inputs); else target.links.forEach(cut); return; }
      this.context.nodes.forEach((node) => { node.links.forEach(cut); node.params.forEach((param) => cut(param.inputs)); });
    }

    gather() {
      for (let i = 0; i < this.links.length; i++) this.mix(this.links[i], this.ins[i]);
      for (let i = 0; i < this.params.length; i++) this.params[i].run(this.context.time, this.context.step);
    }

    mix(links, bus) {
      let most = 1; let live = 0; let only = null;
      for (let i = 0; i < links.length; i++) { const from = links[i].node.outs[links[i].output]; if (from.count > most) most = from.count; if (!from.silent) { live++; only = from; } }
      const count = this.channelCountMode === 'explicit' ? this.channelCount : this.channelCountMode === 'clamped-max' ? Math.min(most, this.channelCount) : most;
      bus.count = Math.min(2, count);
      if (!live) { if (!bus.silent || bus.data !== bus.own) bus.clear(); return; }
      bus.silent = false;
      if (live === 1 && only.count === bus.count) { bus.data = only.data; return; }
      const [left, right] = bus.own; bus.data = bus.own; left.fill(0); right.fill(0);
      for (let k = 0; k < links.length; k++) {
        const from = links[k].node.outs[links[k].output]; if (from.silent) continue;
        const a = from.data[0]; const b = from.count > 1 ? from.data[1] : a;
        if (bus.count === 1) { if (from.count === 1) for (let i = 0; i < BLOCK; i++) left[i] += a[i]; else for (let i = 0; i < BLOCK; i++) left[i] += (a[i] + b[i]) / 2; }
        else for (let i = 0; i < BLOCK; i++) { left[i] += a[i]; right[i] += b[i]; }
      }
    }

    // Marks the output as silent, or readies it for `count` channels.
    open(count, silent) { const out = this.outs[0]; out.count = count; if (silent) { if (!out.silent) out.clear(); return null; } out.silent = false; out.data = out.own; return out.own; }
  }

  class Destination extends Node { constructor(context, channels) { super(context, 1, 0); this.channelCount = channels; this.channelCountMode = 'explicit'; } process() {} }

  class Gain extends Node {
    constructor(context) { super(context, 1, 1); this.gain = this.param(1); }
    process() {
      const bus = this.ins[0]; const { gain } = this; const out = this.outs[0];
      if (bus.silent || (gain.steady && gain.values[0] === 0)) { this.open(bus.count, true); return; }
      if (gain.steady && gain.values[0] === 1) { out.count = bus.count; out.silent = false; out.data = bus.data; return; }
      const data = this.open(bus.count); const { values } = gain; const level = values[0];
      for (let c = 0; c < bus.count; c++) { const from = bus.data[c]; const to = data[c]; if (gain.steady) for (let i = 0; i < BLOCK; i++) to[i] = from[i] * level; else for (let i = 0; i < BLOCK; i++) to[i] = from[i] * values[i]; }
    }
  }

  class Biquad extends Node {
    constructor(context) {
      super(context, 1, 1); this.type = 'lowpass';
      this.frequency = this.param(350); this.gain = this.param(0); this.Q = this.param(1);
      this.state = [new Float64Array(4), new Float64Array(4)]; this.k = new Float64Array(5); this.made = [NaN, NaN, NaN];
    }

    design(frequency, gain, q) {
      const { made, k } = this;
      if (made[0] === frequency && made[1] === gain && made[2] === q) return;
      made[0] = frequency; made[1] = gain; made[2] = q;
      const f = Math.min(1, Math.max(0, frequency / (this.context.sampleRate / 2)));
      const A = Math.pow(10, gain / 40); const w = Math.PI * f; const cos = Math.cos(w); const sin = Math.sin(w);
      const set = (b0, b1, b2, a0, a1, a2) => { k[0] = b0 / a0; k[1] = b1 / a0; k[2] = b2 / a0; k[3] = a1 / a0; k[4] = a2 / a0; };
      const { type } = this;
      if (type === 'lowpass' || type === 'highpass') {
        const low = type === 'lowpass';
        if (f === 1) return set(low ? 1 : 0, 0, 0, 1, 0, 0);
        if (f === 0) return set(low ? 0 : 1, 0, 0, 1, 0, 0);
        const alpha = sin / (2 * Math.pow(10, q / 20)); const b = low ? (1 - cos) / 2 : (1 + cos) / 2;
        return set(b, low ? 2 * b : -2 * b, b, 1 + alpha, -2 * cos, 1 - alpha);
      }
      if (type === 'peaking') {
        if (f === 0 || f === 1) return set(1, 0, 0, 1, 0, 0);
        if (q <= 0) return set(A * A, 0, 0, 1, 0, 0);
        const alpha = sin / (2 * q); return set(1 + alpha * A, -2 * cos, 1 - alpha * A, 1 + alpha / A, -2 * cos, 1 - alpha / A);
      }
      const s = type === 'lowshelf' ? 1 : -1;
      if (f === 1) return set(s > 0 ? A * A : 1, 0, 0, 1, 0, 0);
      if (f === 0) return set(s > 0 ? 1 : A * A, 0, 0, 1, 0, 0);
      const two = 2 * Math.sqrt(A) * (sin / 2 * Math.SQRT2);
      return set(A * ((A + 1) - s * (A - 1) * cos + two), s * 2 * A * ((A - 1) - s * (A + 1) * cos), A * ((A + 1) - s * (A - 1) * cos - two),
        (A + 1) + s * (A - 1) * cos + two, -s * 2 * ((A - 1) + s * (A + 1) * cos), (A + 1) + s * (A - 1) * cos - two);
    }

    process() {
      const bus = this.ins[0]; const { frequency, gain, Q, state, k } = this;
      const still = frequency.steady && gain.steady && Q.steady;
      if (still) this.design(frequency.values[0], gain.values[0], Q.values[0]);
      if (bus.silent && state.every((s) => Math.abs(s[0]) + Math.abs(s[1]) + Math.abs(s[2]) + Math.abs(s[3]) < 1e-15)) { this.open(bus.count, true); return; }
      const data = this.open(bus.count);
      if (!still) {
        // Every sample has its own filter while an automation line moves it.
        const at = (param, i) => param.values[param.steady ? 0 : i];
        for (let i = 0; i < BLOCK; i++) {
          this.design(at(frequency, i), at(gain, i), at(Q, i));
          for (let c = 0; c < bus.count; c++) { const s = state[c]; const x = bus.data[c][i]; const y = k[0] * x + k[1] * s[0] + k[2] * s[1] - k[3] * s[2] - k[4] * s[3]; s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y; data[c][i] = y; }
        }
        return;
      }
      const b0 = k[0]; const b1 = k[1]; const b2 = k[2]; const a1 = k[3]; const a2 = k[4];
      for (let c = 0; c < bus.count; c++) {
        const from = bus.data[c]; const to = data[c]; const s = state[c]; let x1 = s[0]; let x2 = s[1]; let y1 = s[2]; let y2 = s[3];
        for (let i = 0; i < BLOCK; i++) { const x = from[i]; const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; to[i] = y; }
        s[0] = x1; s[1] = x2; s[2] = Math.abs(y1) < 1e-20 ? 0 : y1; s[3] = Math.abs(y2) < 1e-20 ? 0 : y2;
      }
    }
  }

  class Delay extends Node {
    constructor(context, longest) {
      super(context, 1, 1); this.delayTime = this.param(0, 0, longest || 1);
      let size = 256; while (size < (longest || 1) * context.sampleRate + 2 * BLOCK) size *= 2;
      this.ring = [new Float32Array(size), new Float32Array(size)]; this.mask = size - 1; this.write = 0; this.quiet = size; this.loop = false;
    }

    store() {
      const bus = this.ins[0]; const { ring, write } = this;
      this.quiet = bus.silent ? Math.min(this.mask + 1, this.quiet + BLOCK) : 0; this.count = bus.silent ? this.count || bus.count : bus.count;
      for (let c = 0; c < 2; c++) ring[c].set(bus.silent ? SILENCE : bus.data[Math.min(c, bus.count - 1)], write);
    }

    process() {
      const { delayTime, ring, mask, context } = this;
      // Inside a feedback loop the input is not known yet; it is stored at the
      // end of the block, and the delay is never shorter than one.
      if (!this.loop) this.store();
      const count = this.count || 1;
      if (this.quiet > mask) { this.open(count, true); if (!this.loop) this.write = (this.write + BLOCK) & mask; return; }
      const data = this.open(count); const rate = context.sampleRate; const least = this.loop ? BLOCK : 0;
      for (let c = 0; c < count; c++) {
        const from = ring[c]; const to = data[c];
        for (let i = 0; i < BLOCK; i++) {
          const wait = Math.max(least, delayTime.values[delayTime.steady ? 0 : i] * rate); const whole = Math.floor(wait); const part = wait - whole;
          const place = this.write + i - whole;
          to[i] = part ? from[place & mask] * (1 - part) + from[(place - 1) & mask] * part : from[place & mask];
        }
      }
      if (!this.loop) this.write = (this.write + BLOCK) & mask;
    }

    finish() { this.gather(); this.store(); this.write = (this.write + BLOCK) & this.mask; }
  }

  class Panner extends Node {
    constructor(context) { super(context, 1, 1); this.channelCountMode = 'clamped-max'; this.pan = this.param(0, -1, 1); }
    process() {
      const bus = this.ins[0]; if (bus.silent) { this.open(2, true); return; }
      const data = this.open(2); const { values, steady } = this.pan; const [a, b] = bus.data; const mono = bus.count === 1; let left = 1; let right = 1; let pan = 0;
      for (let i = 0; i < BLOCK; i++) {
        if (!i || !steady) { pan = values[i]; const x = (mono ? (pan + 1) / 2 : pan <= 0 ? pan + 1 : pan) * HALF_PI; left = Math.cos(x); right = Math.sin(x); }
        if (mono) { data[0][i] = a[i] * left; data[1][i] = a[i] * right; }
        else if (pan <= 0) { data[0][i] = a[i] + b[i] * left; data[1][i] = b[i] * right; }
        else { data[0][i] = a[i] * left; data[1][i] = b[i] + a[i] * right; }
      }
    }
  }

  class Splitter extends Node {
    constructor(context, outputs) { super(context, 1, outputs || 6); this.channelCountMode = 'max'; }
    process() { const bus = this.ins[0]; this.outs.forEach((out, c) => { out.count = 1; if (bus.silent || c >= bus.count) { if (!out.silent) out.clear(); return; } out.silent = false; out.data = [bus.data[c], out.own[1]]; }); }
  }

  class Merger extends Node {
    constructor(context, inputs) { super(context, inputs || 6, 1); this.channelCount = 1; this.channelCountMode = 'explicit'; }
    process() { const out = this.outs[0]; out.count = 2; if (this.ins[0].silent && this.ins[1].silent) { this.open(2, true); return; } out.silent = false; out.data = [this.ins[0].silent ? SILENCE : this.ins[0].data[0], this.ins[1].silent ? SILENCE : this.ins[1].data[0]]; }
  }

  // Plays a buffer at any speed, with straight lines between samples like the
  // browsers do.
  class Source extends Node {
    constructor(context) { super(context, 0, 1); this.buffer = null; this.playbackRate = this.param(1); this.from = Infinity; this.until = Infinity; this.place = -1; this.left = 0; }
    start(when, offset, duration) { this.from = Math.max(0, when || 0); this.offset = offset || 0; this.length = duration === undefined ? Infinity : duration; }
    stop(when) { this.until = when || 0; }
    process() {
      const { buffer, context } = this; const rate = context.sampleRate;
      if (!buffer) { this.open(1, true); return; }
      const first = this.from * rate; const count = Math.min(2, buffer.numberOfChannels);
      if (this.done || context.frame + BLOCK <= first || context.time >= this.until) { this.open(count, true); return; }
      const sources = this.sources || (this.sources = [0, 1].slice(0, count).map((c) => buffer.getChannelData(c)));
      const data = this.open(count); data[0].fill(0); data[1].fill(0);
      const last = Math.min(BLOCK, Math.ceil(this.until * rate - 1e-6) - context.frame); let i = 0;
      if (this.place < 0) {
        const begin = Math.ceil(first - 1e-6); i = Math.max(0, begin - context.frame);
        const pace = buffer.sampleRate / rate * this.playbackRate.values[0];
        this.place = this.offset * buffer.sampleRate + (first % 1 > 1e-6 ? Math.max(0, begin - first) * pace : 0);
        // A place a hair off a whole sample is that sample.
        if (Math.abs(this.place - Math.round(this.place)) < 1e-4) this.place = Math.round(this.place);
        this.end = Math.min(buffer.length, (this.offset + this.length) * buffer.sampleRate);
      }
      for (; i < last; i++) {
        const { place } = this; if (place >= this.end) { this.done = true; break; }
        const whole = Math.floor(place); const part = place - whole; const next = whole + 1 < buffer.length ? whole + 1 : whole;
        for (let c = 0; c < count; c++) { const from = sources[c]; data[c][i] = part ? from[whole] + (from[next] - from[whole]) * part : from[whole]; }
        this.place += buffer.sampleRate / rate * this.playbackRate.values[this.playbackRate.steady ? 0 : i];
      }
      if (this.done) this.sources = null;
    }
  }

  // Slow waves only (the 8D orbit), so there is nothing to keep below Nyquist.
  class Oscillator extends Node {
    constructor(context) { super(context, 0, 1); this.frequency = this.param(440); this.from = Infinity; this.until = Infinity; this.phase = 0; this.wave = { real: [0, 0], imag: [0, 1] }; }
    setPeriodicWave(wave) { this.wave = wave; }
    start(when) { this.from = when || 0; }
    stop(when) { this.until = when || 0; }
    process() {
      const { context, wave } = this; const { frame, sampleRate } = context;
      if (frame + BLOCK <= this.from * sampleRate || context.time >= this.until) { this.open(1, true); return; }
      const [out] = this.open(1);
      for (let i = 0; i < BLOCK; i++) {
        const time = (frame + i) / sampleRate; if (time < this.from - 1e-9 || time >= this.until) { out[i] = 0; continue; }
        let value = 0; for (let n = 1; n < wave.real.length; n++) value += wave.real[n] * Math.cos(n * this.phase) + wave.imag[n] * Math.sin(n * this.phase);
        out[i] = value; this.phase = (this.phase + 2 * Math.PI * this.frequency.values[this.frequency.steady ? 0 : i] / sampleRate) % (2 * Math.PI);
      }
    }
  }

  // The compressor of Chrome, Safari and Firefox (they share it): 6 ms of
  // lookahead, a soft knee, a release that adapts and automatic make-up gain.
  class Compressor extends Node {
    constructor(context) {
      super(context, 1, 1); this.channelCountMode = 'clamped-max';
      this.threshold = this.param(-24, -100, 0); this.knee = this.param(30, 0, 40); this.ratio = this.param(12, 1, 20); this.attack = this.param(0.003, 0, 1); this.release = this.param(0.25, 0, 1);
      this.ring = [new Float32Array(1024), new Float32Array(1024)]; this.write = Math.min(1023, Math.floor(0.006 * context.sampleRate)); this.read = 0;
      this.detector = 0; this.level = 1; this.worst = -1; this.made = '';
    }

    kneeCurve(x, k) { return x < this.low ? x : this.low + (1 - Math.exp(-k * (x - this.low))) / k; }
    saturate(x) { return x < this.high ? this.kneeCurve(x, this.k) : toGain(this.highOut + this.slope * (toDb(x) - this.highDb)); }

    curve(threshold, knee, ratio) {
      const key = `${threshold},${knee},${ratio}`; if (key === this.made) return; this.made = key;
      this.low = toGain(threshold); this.slope = 1 / ratio; this.highDb = threshold + knee; this.high = toGain(this.highDb);
      const slopeAt = (x, k) => { if (x < this.low) return 1; const y = x * 1.001; return (toDb(this.kneeCurve(y, k)) - toDb(this.kneeCurve(x, k))) / (toDb(y) - toDb(x)); };
      let least = 0.1; let most = 10000; let k = 5;
      for (let i = 0; i < 15; i++) { if (slopeAt(this.high, k) < this.slope) most = k; else least = k; k = Math.sqrt(least * most); }
      this.k = k; this.highOut = toDb(this.kneeCurve(this.high, k)); this.makeup = Math.pow(1 / this.saturate(1), 0.6);
    }

    process() {
      const bus = this.ins[0]; const rate = this.context.sampleRate; const count = bus.count;
      this.curve(this.threshold.values[0], this.knee.values[0], this.ratio.values[0]);
      const data = this.open(count); const { ring } = this;
      const attackFrames = Math.max(0.001, this.attack.values[0]) * rate; const releaseFrames = this.release.values[0] * rate;
      const y1 = releaseFrames * 0.09; const y2 = releaseFrames * 0.16; const y3 = releaseFrames * 0.42; const y4 = releaseFrames * 0.98;
      const a = 0.9999999999999998 * y1 + 1.8432219684323923e-16 * y2 - 1.9373394351676423e-16 * y3 + 8.824516011816245e-18 * y4;
      const b = -1.5788320352845888 * y1 + 2.3305837032074286 * y2 - 0.9141194204840429 * y3 + 0.1623677525612032 * y4;
      const c = 0.5334142869106424 * y1 - 1.272736789213631 * y2 + 0.9258856042207512 * y3 - 0.18656310191776226 * y4;
      const d = 0.08783463138207234 * y1 - 0.1694162967925622 * y2 + 0.08588057951595272 * y3 - 0.00429891410546283 * y4;
      const e = -0.042416883008123074 * y1 + 0.1115693827987602 * y2 - 0.09764676325265872 * y3 + 0.028494263462021576 * y4;
      const quick = 0.0025 * rate; const { low, makeup } = this;
      const one = bus.data[0]; const two = bus.data[1];
      for (let part = 0; part < BLOCK; part += 32) {
        const wanted = Math.asin(Math.min(1, this.detector)) / HALF_PI; const releasing = wanted > this.level; let gap = toDb(this.level / wanted); let pace;
        if (releasing) {
          this.worst = -1; if (!Number.isFinite(gap)) gap = -1;
          const x = 0.25 * (Math.min(0, Math.max(-12, gap)) + 12); const x2 = x * x;
          pace = toGain(5 / (a + b * x + c * x2 + d * x2 * x + e * x2 * x2));
        } else {
          if (!Number.isFinite(gap)) gap = 1;
          if (this.worst === -1 || this.worst < gap) this.worst = gap;
          pace = 1 - Math.pow(0.25 / Math.max(0.5, this.worst), 1 / attackFrames);
        }
        for (let i = part; i < part + 32; i++) {
          let peak = Math.abs(one[i]); ring[0][this.write] = one[i];
          if (count > 1) { ring[1][this.write] = two[i]; const other = Math.abs(two[i]); if (other > peak) peak = other; }
          let cut = 1; let climb = this.calm || (this.calm = toGain(2 / quick) - 1);
          if (peak > 0.0001 && peak >= low) { cut = this.saturate(peak) / peak; const db = -toDb(cut); if (db > 2) climb = toGain(db / quick) - 1; }
          this.detector = Math.min(1, this.detector + (cut - this.detector) * (cut > this.detector ? climb : 1));
          this.level = pace < 1 ? this.level + (wanted - this.level) * pace : Math.min(1, this.level * pace);
          const gain = makeup * Math.sin(HALF_PI * this.level);
          data[0][i] = ring[0][this.read] * gain; if (count > 1) data[1][i] = ring[1][this.read] * gain;
          this.write = (this.write + 1) & 1023; this.read = (this.read + 1) & 1023;
        }
      }
    }
  }

  // Live pitch shift, as Tone.PitchShift does it: two delays that slide, and
  // a crossfade that always hides the one that has to jump back.
  // Browsers scale a sawtooth so that its overshoot fits, which makes it
  // smaller, and Tone's 1.2 below makes up for that.
  const SLIDE = 1 / 1.17898;
  class Shifter extends Node {
    constructor(context, semitones, seconds) {
      super(context, 1, 1); let size = 1024; while (size < seconds * context.sampleRate + 2 * BLOCK) size *= 2;
      this.ring = [new Float32Array(size), new Float32Array(size)]; this.mask = size - 1; this.write = 0; this.turn = 0; this.down = semitones < 0; this.reach = seconds * context.sampleRate;
      this.pace = (this.down ? Math.pow(2, (semitones - 1) / 12) + 1 : Math.pow(2, semitones / 12) - 1) * 1.2 / seconds / context.sampleRate;
    }
    process() {
      const bus = this.ins[0]; const { ring, mask } = this; const count = bus.count; const data = this.open(2);
      for (let i = 0; i < BLOCK; i++) {
        const { write, turn } = this; ring[0][write] = bus.data[0][i]; ring[1][write] = bus.data[count - 1][i];
        const other = turn < 0.5 ? turn + 0.5 : turn - 0.5; const fade = (1 - Math.abs(2 * turn - 1)) * HALF_PI;
        const a = (0.5 + ((this.down ? other : 1 - other) - 0.5) * SLIDE) * this.reach; const b = (0.5 + ((this.down ? turn : 1 - turn) - 0.5) * SLIDE) * this.reach;
        const ia = Math.floor(a); const ib = Math.floor(b); const fa = a - ia; const fb = b - ib; const ga = Math.cos(fade); const gb = Math.sin(fade);
        for (let c = 0; c < 2; c++) { const from = ring[c]; data[c][i] = ga * (from[(write - ia) & mask] * (1 - fa) + from[(write - ia - 1) & mask] * fa) + gb * (from[(write - ib) & mask] * (1 - fb) + from[(write - ib - 1) & mask] * fb); }
        this.write = (write + 1) & mask; this.turn = turn + this.pace; if (this.turn >= 1) this.turn -= 1;
      }
    }
  }

  // A curve applied at twice the sample rate, with the browsers' own filters
  // on the way up and down.
  const window3 = (x) => 0.42 - 0.5 * Math.cos(2 * Math.PI * x) + 0.08 * Math.cos(4 * Math.PI * x);
  const UP = Float64Array.from({ length: 128 }, (_, i) => { const s = Math.PI * (i - 63.5); return Math.sin(s) / s * window3(i / 128); });
  const DOWN = Float64Array.from({ length: 128 }, (_, j) => { const i = 2 * j + 1; const s = Math.PI / 2 * (i - 128); return Math.sin(s) / s / 2 * window3(i / 256); });
  class Shaper extends Node {
    constructor(context) { super(context, 1, 1); this.curve = null; this.oversample = 'none'; this.past = [0, 1].map(() => ({ x: new Float32Array(256), even: new Float32Array(256), odd: new Float32Array(256) })); this.quiet = 1e9; }
    bend(x) { const { curve } = this; const top = curve.length - 1; const place = (x + 1) / 2 * top; if (place <= 0) return curve[0]; if (place >= top) return curve[top]; const i = Math.floor(place); return curve[i] + (curve[i + 1] - curve[i]) * (place - i); }
    process() {
      const bus = this.ins[0]; const { curve } = this;
      this.quiet = bus.silent ? this.quiet + BLOCK : 0;
      if (this.quiet > 512 && (!curve || Math.abs(this.bend(0)) < 1e-9)) { this.open(bus.count, true); return; }
      const data = this.open(bus.count);
      for (let c = 0; c < bus.count; c++) {
        const from = bus.data[c]; const to = data[c];
        if (!curve) { to.set(from); continue; }
        if (this.oversample === 'none') { for (let i = 0; i < BLOCK; i++) to[i] = this.bend(from[i]); continue; }
        const { x, even, odd } = this.past[c];
        [x, even, odd].forEach((list) => list.copyWithin(0, 128)); x.set(from, 128);
        for (let i = 0; i < BLOCK; i++) {
          even[128 + i] = this.bend(x[128 + i - 64]);
          let sum = 0; for (let j = 0; j < 128; j++) sum += x[128 + i - j] * UP[j];
          odd[128 + i] = this.bend(sum);
        }
        for (let i = 0; i < BLOCK; i++) { let sum = even[128 + i - 64] / 2; for (let j = 0; j < 128; j++) sum += odd[127 + i - j] * DOWN[j]; to[i] = sum; }
      }
    }
  }

  // ---------------- Reverb ----------------
  // Fast Fourier transform of real blocks, two channels at a time: the left one
  // is the real part and the right one the imaginary part.
  function transform(size) {
    const bits = Math.log2(size); const order = new Uint32Array(size); const cos = new Float64Array(size / 2); const sin = new Float64Array(size / 2);
    for (let i = 0; i < size; i++) { let value = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) value |= 1 << (bits - 1 - b); order[i] = value; }
    for (let i = 0; i < size / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / size); sin[i] = Math.sin(2 * Math.PI * i / size); }
    return (re, im, back) => {
      for (let i = 0; i < size; i++) { const j = order[i]; if (j > i) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b; } }
      for (let half = 1; half < size; half *= 2) {
        const jump = size / (2 * half);
        for (let start = 0; start < size; start += 2 * half) for (let k = 0; k < half; k++) {
          const wr = cos[k * jump]; const wi = back ? sin[k * jump] : -sin[k * jump]; const p = start + k; const q = p + half;
          const tr = re[q] * wr - im[q] * wi; const ti = re[q] * wi + im[q] * wr; re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
        }
      }
    };
  }

  // One stretch of the room, cut into pieces of `size` samples. The first
  // stretch uses small pieces, so the reverb is never late; the rest uses big
  // ones, which cost much less.
  class Stretch {
    constructor(impulse, from, to, size) {
      this.size = size; this.fft = transform(2 * size); this.pieces = []; const bins = 2 * size;
      for (let at = from; at < to; at += size) {
        // The spectrum of each channel by itself (H = left + i·right, unpacked).
        this.pieces.push(impulse.map((channel) => { const re = new Float64Array(bins); const im = new Float64Array(bins); re.set(channel.subarray(at, Math.min(to, at + size))); this.fft(re, im); return [re, im]; }));
      }
      this.past = this.pieces.map(() => [new Float64Array(bins), new Float64Array(bins)]); this.at = 0;
      this.input = [new Float64Array(bins), new Float64Array(bins)]; this.re = new Float64Array(bins); this.im = new Float64Array(bins); this.fill = 0;
      this.ready = [new Float32Array(size), new Float32Array(size)];
    }

    // Takes one more block of both channels; true when a piece is complete.
    push(left, right) { const { input, size } = this; input[0].set(left, size + this.fill); input[1].set(right, size + this.fill); this.fill += BLOCK; if (this.fill < size) return false; this.fill = 0; this.work(); return true; }

    work() {
      const { pieces, past, size, re, im, input } = this; const bins = 2 * size; const count = pieces.length;
      this.at = (this.at + count - 1) % count; const [xr, xi] = past[this.at];
      xr.set(input[0]); xi.set(input[1]); this.fft(xr, xi); input[0].copyWithin(0, size); input[1].copyWithin(0, size);
      re.fill(0); im.fill(0);
      for (let p = 0; p < count; p++) {
        const [sr, si] = past[(this.at + p) % count]; const [[lr, li], [rr, ri]] = pieces[p];
        for (let k = 0; k <= size; k++) {
          const m = (bins - k) & (bins - 1);
          // Left and right of the packed input.
          const ar = (sr[k] + sr[m]) / 2; const ai = (si[k] - si[m]) / 2; const br = (si[k] + si[m]) / 2; const bi = (sr[m] - sr[k]) / 2;
          const yr = ar * lr[k] - ai * li[k]; const yi = ar * li[k] + ai * lr[k]; const zr = br * rr[k] - bi * ri[k]; const zi = br * ri[k] + bi * rr[k];
          re[k] += yr - zi; im[k] += yi + zr; if (m !== k) { re[m] += yr + zi; im[m] += zr - yi; }
        }
      }
      this.fft(re, im, true);
      const { ready } = this; for (let i = 0; i < size; i++) { ready[0][i] = re[size + i] / bins; ready[1][i] = im[size + i] / bins; }
    }
  }

  class Convolver extends Node {
    constructor(context) { super(context, 1, 1); this.channelCountMode = 'clamped-max'; this.normalize = true; this.quiet = 1e9; }
    set buffer(buffer) { this.room = buffer; this.parts = null; }
    get buffer() { return this.room || null; }

    prepare() {
      const { room } = this; const count = room.numberOfChannels; const list = Array.from({ length: count }, (_, c) => room.getChannelData(c)); let scale = 1;
      if (this.normalize) {
        // The browsers' own level for a normalised room.
        let power = 0; list.forEach((data) => { for (let i = 0; i < data.length; i++) power += data[i] * data[i]; });
        power = Math.max(0.000125, Math.sqrt(power / (count * room.length)) || 0); scale = 0.00125 / power * (44100 / room.sampleRate);
      }
      const impulse = [0, 1].map((c) => list[Math.min(c, count - 1)].map((value) => value * scale)); const big = 4096;
      this.parts = [new Stretch(impulse, 0, Math.min(big, room.length), BLOCK)]; if (room.length > big) this.parts.push(new Stretch(impulse, big, room.length, big));
      this.step = 0;
    }

    process() {
      const bus = this.ins[0]; if (!this.room) { this.open(1, true); return; }
      this.quiet = bus.silent ? this.quiet + BLOCK : 0;
      if (this.quiet > this.room.length + 8192) { this.open(2, true); return; }
      if (!this.parts) this.prepare();
      const [near, far] = this.parts; const data = this.open(2); const left = bus.data[0]; const right = bus.count > 1 ? bus.data[1] : left;
      near.push(left, right); data[0].set(near.ready[0]); data[1].set(near.ready[1]);
      if (!far) return;
      const at = far.fill; for (let c = 0; c < 2; c++) { const from = far.ready[c]; const to = data[c]; for (let i = 0; i < BLOCK; i++) to[i] += from[at + i]; }
      far.push(left, right);
    }
  }

  // ---------------- Processors ----------------
  // The same processors that browsers run in an AudioWorklet, run right here.
  class Port {
    constructor() { this.other = null; this.onmessage = null; }
    postMessage(data) { const { other } = this; if (other && other.onmessage) other.onmessage({ data }); }
  }

  class Worklet extends Node {
    constructor(context, name, options) {
      const settings = options || {}; super(context, 1, 1);
      this.channelCount = settings.channelCount || 2; this.channelCountMode = settings.channelCountMode || 'max'; this.width = (settings.outputChannelCount || [2])[0];
      const found = context.processors.get(name); if (!found) throw new Error(`Unknown processor: ${name}`);
      this.parameters = new Map(); this.lists = {};
      (found.type.parameterDescriptors || []).forEach((item) => { const param = this.param(settings.parameterData && settings.parameterData[item.name] !== undefined ? settings.parameterData[item.name] : item.defaultValue || 0, item.minValue, item.maxValue); this.parameters.set(item.name, param); this.lists[item.name] = null; param.one = new Float32Array(1); });
      this.port = new Port(); const inside = new Port(); inside.other = this.port; this.port.other = inside; this.scope = found.scope;
      found.scope.port = inside; this.processor = new found.type({ numberOfInputs: 1, numberOfOutputs: 1, ...settings, processorOptions: settings.processorOptions });
    }

    process() {
      const bus = this.ins[0]; const data = this.open(this.width); data[0].fill(0); data[1].fill(0);
      this.parameters.forEach((param, name) => { if (param.steady) { param.one[0] = param.values[0]; this.lists[name] = param.one; } else this.lists[name] = param.values; });
      this.scope.tick(this.context.frame, this.context.time);
      this.processor.process([bus.data.slice(0, bus.count)], [data.slice(0, this.width)], this.lists);
    }
  }

  const sources = new Map();
  const sourceOf = (url) => { if (!sources.has(url)) sources.set(url, root.fetch(url).then((reply) => { if (!reply.ok) throw new Error(`${url} did not load.`); return reply.text(); }).catch((error) => { sources.delete(url); throw error; })); return sources.get(url); };

  // ---------------- Context ----------------
  const pause = () => new Promise((resolve) => {
    if (typeof MessageChannel === 'undefined') { setTimeout(resolve, 0); return; }
    const channel = new MessageChannel(); channel.port1.onmessage = () => { channel.port1.close(); resolve(); }; channel.port2.postMessage(0);
  });

  class Context {
    constructor(channels, length, sampleRate) {
      this.channels = channels; this.length = length; this.sampleRate = sampleRate; this.nodes = []; this.frame = 0; this.time = 0; this.step = 1 / sampleRate; this.processors = new Map(); this.stopped = false;
      this.destination = new Destination(this, channels);
    }
    get currentTime() { return this.time; }
    createBuffer(channels, length, sampleRate) { return new Buffer(channels, length, sampleRate); }
    createGain() { return new Gain(this); }
    createBiquadFilter() { return new Biquad(this); }
    createDelay(longest) { return new Delay(this, longest); }
    createStereoPanner() { return new Panner(this); }
    createChannelSplitter(outputs) { return new Splitter(this, outputs); }
    createChannelMerger(inputs) { return new Merger(this, inputs); }
    createBufferSource() { return new Source(this); }
    createOscillator() { return new Oscillator(this); }
    createPeriodicWave(real, imag) { return { real, imag }; }
    createDynamicsCompressor() { return new Compressor(this); }
    createWaveShaper() { return new Shaper(this); }
    createConvolver() { return new Convolver(this); }
    createPitchShift(semitones, seconds) { return new Shifter(this, semitones, seconds); }
    createWorkletNode(name, options) { return new Worklet(this, name, options); }

    // `code` is the text of an AudioWorklet module of this site.
    addProcessors(code) {
      const scope = { port: null, tick() {} };
      class AudioWorkletProcessor { constructor() { this.port = scope.port; } }
      const register = (name, type) => { this.processors.set(name, { type, scope }); };
      new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', 'scope', `let currentFrame = 0; let currentTime = 0; scope.tick = (frame, time) => { currentFrame = frame; currentTime = time; };\n${code}`)(AudioWorkletProcessor, register, this.sampleRate, scope);
    }
    async addModules(urls) { (await Promise.all(urls.map(sourceOf))).forEach((code) => this.addProcessors(code)); }

    // Every node after the ones that feed it. A delay may close a loop.
    order() {
      const list = []; const state = new Map();
      const visit = (node) => {
        if (state.get(node) === 2) return;
        if (state.get(node) === 1) { if (node instanceof Delay) node.loop = true; return; }
        state.set(node, 1);
        const feeds = [...node.links, ...node.params.map((param) => param.inputs)].flat();
        // Loops are entered at their delay, so it is the one that waits.
        feeds.forEach(({ node: from }) => visit(from));
        state.set(node, 2); list.push(node);
      };
      this.nodes.filter((node) => node instanceof Delay && this.loops(node)).forEach((node) => { node.loop = true; state.set(node, 2); list.push(node); });
      const loops = list.slice(); visit(this.destination);
      // What feeds a loop only is still needed.
      loops.forEach((node) => node.links.flat().forEach(({ node: from }) => visit(from)));
      return { list, loops };
    }

    loops(start) {
      const seen = new Set(); const stack = start.links.flat().map((link) => link.node);
      while (stack.length) { const node = stack.pop(); if (node === start) return true; if (seen.has(node)) continue; seen.add(node); node.links.forEach((links) => links.forEach((link) => stack.push(link.node))); }
      return false;
    }

    async startRendering() {
      const result = new Buffer(this.channels, this.length, this.sampleRate); const { list, loops } = this.order(); const bus = this.destination.ins[0];
      const clock = () => (typeof performance === 'undefined' ? Date.now() : performance.now()); let rest = clock() + 24;
      for (; this.frame < this.length; this.frame += BLOCK) {
        this.time = this.frame / this.sampleRate;
        for (let i = 0; i < list.length; i++) {
          const node = list[i];
          if (node.loop) { for (let p = 0; p < node.params.length; p++) node.params[p].run(this.time, this.step); } else node.gather();
          node.process();
        }
        for (let i = 0; i < loops.length; i++) loops[i].finish();
        if (!bus.silent) { const room = this.length - this.frame; for (let c = 0; c < this.channels; c++) result.data[c].set(room < BLOCK ? bus.data[c].subarray(0, room) : bus.data[c], this.frame); }
        if (!(this.frame & 1023) && clock() > rest) { await pause(); if (this.stopped) throw new Error('Stopped.'); rest = clock() + 24; }
      }
      this.time = this.length / this.sampleRate; this.nodes.forEach((node) => { node.sources = null; node.parts = null; node.ring = null; });
      return result;
    }

    stop() { this.stopped = true; }
  }

  // ---------------- When ----------------
  // True when this browser changes the samples it renders. Safari on every
  // device does (iOS browsers are all Safari inside). The others are asked:
  // a ramp goes through the renderer, and it must come back as it was.
  const isSafari = () => Boolean(root.navigator && /^Apple/.test(root.navigator.vendor || ''));
  let answer = null;
  function needed() {
    if (!answer) answer = isSafari() ? Promise.resolve(true) : test().catch(() => false);
    return answer;
  }
  async function test() {
    const length = 4096; const context = new root.OfflineAudioContext(1, length, 44100); const buffer = context.createBuffer(1, length, 44100);
    const ramp = Float32Array.from({ length }, (_, i) => 0.1 + 0.8 * i / length); buffer.copyToChannel(ramp, 0);
    const source = context.createBufferSource(); source.buffer = buffer; source.connect(context.destination);
    // Compressors make browsers add more of it, so there is one, unheard.
    const compressor = context.createDynamicsCompressor(); const off = context.createGain(); off.gain.value = 0; source.connect(compressor); compressor.connect(off); off.connect(context.destination);
    source.start(); const heard = (await context.startRendering()).getChannelData(0);
    return heard.some((value, i) => Math.abs(value - ramp[i]) > 1e-6);
  }

  return { Context, needed };
});

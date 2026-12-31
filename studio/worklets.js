/*
 * Studio audio processors (AudioWorklet): level meters, the microphone
 * recorder, noise gate, de-esser and pitch shift. They run on the audio
 * thread, for playback and for export alike (meters and recorder only live).
 */

// Peak and RMS per channel. With `loudness`, also LUFS (ITU-R BS.1770-4) and
// true peak (4x oversampling). The audio passes through untouched.
class StudioMeter extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { loudness = false, rate = 30 } = options.processorOptions || {};
    this.every = Math.max(1, Math.round(sampleRate / rate / 128));
    this.blocks = 0; this.quiet = 0;
    this.peak = [0, 0]; this.sum = [0, 0]; this.count = 0; this.live = true;
    this.port.onmessage = ({ data }) => { if (data === 'reset' && this.loud) this.resetLoudness(); if (data === 'stop') this.live = false; if (data && data.rate) this.every = Math.max(1, Math.round(sampleRate / data.rate / 128)); };
    if (loudness) {
      this.loud = true;
      this.filters = [0, 1].map(() => ({ s: [0, 0, 0, 0], h: [0, 0, 0, 0] }));
      this.coefficients = this.kWeighting();
      // 48-tap polyphase interpolator, 12 taps per phase.
      this.fir = [];
      for (let phase = 0; phase < 4; phase++) {
        const row = []; let total = 0;
        for (let tap = 0; tap < 12; tap++) { const x = tap - 5.5 + 0.5 - phase / 4; const w = 0.5 + 0.5 * Math.cos(Math.PI * x / 6.5); const v = (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w; row.push(v); total += v; }
        this.fir.push(row.map((value) => value / total));
      }
      this.past = [new Float32Array(24), new Float32Array(24)]; this.pastAt = 0;
      this.stepFrames = Math.round(sampleRate / 10);
      this.resetLoudness();
    }
  }

  resetLoudness() {
    this.energy = 0; this.energyCount = 0; this.steps = []; this.truePeak = 0;
    this.bins = new Float64Array(1000); // 0.1 LU steps from -70 to +30
    this.binSum = new Float64Array(1000);
    this.maxMomentary = -Infinity;
  }

  kWeighting() {
    const shelf = (() => { const f = 1681.974450955533; const g = 3.999843853973347; const q = 0.7071752369554196; const k = Math.tan(Math.PI * f / sampleRate); const vh = Math.pow(10, g / 20); const vb = Math.pow(vh, 0.4996667741545416); const a0 = 1 + k / q + k * k; return [(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]; })();
    const high = (() => { const f = 38.13547087602444; const q = 0.5003270373238773; const k = Math.tan(Math.PI * f / sampleRate); const a0 = 1 + k / q + k * k; return [1, -2, 1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]; })();
    return { shelf, high };
  }

  weigh(channel, x) {
    const { shelf: a, high: b } = this.coefficients;
    const { s, h } = this.filters[channel];
    const y = a[0] * x + a[1] * s[0] + a[2] * s[1] - a[3] * s[2] - a[4] * s[3];
    s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y;
    const z = b[0] * y + b[1] * h[0] + b[2] * h[1] - b[3] * h[2] - b[4] * h[3];
    h[1] = h[0]; h[0] = y; h[3] = h[2]; h[2] = z;
    return z;
  }

  stepLoudness() {
    this.steps.push(this.energy / this.energyCount);
    this.energy = 0; this.energyCount = 0;
    if (this.steps.length > 30) this.steps.shift();
    if (this.steps.length < 4) return;
    const mean = this.steps.slice(-4).reduce((a, b) => a + b, 0) / 4;
    const value = -0.691 + 10 * Math.log10(mean + 1e-12);
    this.maxMomentary = Math.max(this.maxMomentary, value);
    if (value > -70) { const bin = Math.min(999, Math.floor((value + 70) * 10)); this.bins[bin] += 1; this.binSum[bin] += mean; }
  }

  loudness() {
    const of = (list) => (list.length ? -0.691 + 10 * Math.log10(list.reduce((a, b) => a + b, 0) / list.length + 1e-12) : -Infinity);
    const gated = (from) => { let count = 0; let sum = 0; for (let i = Math.max(0, from); i < 1000; i++) { count += this.bins[i]; sum += this.binSum[i]; } return count ? -0.691 + 10 * Math.log10(sum / count) : -Infinity; };
    const first = gated(0);
    return { momentary: of(this.steps.slice(-4)), short: of(this.steps), integrated: first === -Infinity ? first : gated(Math.floor((first - 10 + 70) * 10)), truePeak: this.truePeak };
  }

  process(inputs, outputs) {
    const input = inputs[0]; const output = outputs[0];
    const frames = output[0].length;
    let sounding = false;
    for (let c = 0; c < output.length; c++) {
      const source = input[c] || input[0];
      if (!source) { output[c].fill(0); continue; }
      output[c].set(source);
      let { [c]: peak } = this.peak; let sum = 0;
      for (let i = 0; i < frames; i++) { const value = source[i]; const size = value < 0 ? -value : value; if (size > peak) peak = size; sum += value * value; }
      this.peak[c] = peak; this.sum[c] += sum;
      if (sum > 0) sounding = true;
    }
    this.count += frames;
    if (this.loud) {
      const left = input[0]; const right = input[1] || input[0];
      if (left) {
        for (let i = 0; i < frames; i++) {
          const l = this.weigh(0, left[i]); const r = this.weigh(1, right[i]);
          this.energy += l * l + r * r; this.energyCount += 1;
          if (this.energyCount >= this.stepFrames) this.stepLoudness();
          const at = this.pastAt;
          this.past[0][at] = this.past[0][at + 12] = left[i]; this.past[1][at] = this.past[1][at + 12] = right[i];
          this.pastAt = (at + 1) % 12;
          for (let c = 0; c < 2; c++) {
            const past = this.past[c];
            if (Math.abs(left[i]) < this.truePeak * 0.5 && c === 0) continue; // cannot reach a new maximum
            for (let phase = 0; phase < 4; phase++) { const row = this.fir[phase]; let value = 0; for (let tap = 0; tap < 12; tap++) value += past[this.pastAt + tap] * row[tap]; value = Math.abs(value); if (value > this.truePeak) this.truePeak = value; }
          }
        }
      }
    }
    if (++this.blocks >= this.every) {
      this.quiet = sounding ? 0 : this.quiet + 1;
      // Silence is reported a few times, then the meter goes quiet too.
      if (this.quiet < 12) {
        const message = { peak: [this.peak[0], this.peak[1]], rms: [Math.sqrt(this.sum[0] / this.count), Math.sqrt(this.sum[1] / this.count)] };
        if (this.loud) message.loudness = this.loudness();
        this.port.postMessage(message);
      }
      this.blocks = 0; this.count = 0; this.peak = [0, 0]; this.sum = [0, 0];
    }
    return this.live;
  }
}
registerProcessor('studio-meter', StudioMeter);

// Sends the microphone to the page with the exact time of each block.
class StudioRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false; this.live = true; this.size = 4096; this.fill = 0; this.data = null; this.from = 0;
    this.port.onmessage = ({ data }) => { if (data === 'start') this.on = true; else if (data === 'stop') { this.flush(); this.on = false; this.port.postMessage({ done: true }); } else if (data === 'close') this.live = false; };
  }

  flush() {
    if (!this.fill) return;
    const channels = this.data.map((channel) => channel.slice(0, this.fill));
    this.port.postMessage({ frame: this.from, channels }, channels.map((channel) => channel.buffer));
    this.fill = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (this.on && input.length) {
      if (!this.data || this.data.length !== input.length) { this.flush(); this.data = input.map(() => new Float32Array(this.size)); }
      if (!this.fill) this.from = currentFrame;
      input.forEach((channel, c) => this.data[c].set(channel, this.fill));
      this.fill += input[0].length;
      if (this.fill >= this.size) this.flush();
    }
    return this.live;
  }
}
registerProcessor('studio-recorder', StudioRecorder);

const param = (name, defaultValue, minValue, maxValue) => ({ name, defaultValue, minValue, maxValue, automationRate: 'k-rate' });

// Turns down everything under the threshold. Looks 2 ms ahead, so the start of
// a word is not cut.
class StudioGate extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [param('threshold', -45, -90, 0), param('range', -60, -90, 0), param('attack', 0.002, 0.0005, 0.2), param('hold', 0.08, 0, 2), param('release', 0.15, 0.005, 3)]; }

  constructor() {
    super();
    this.ahead = Math.round(sampleRate * 0.002); this.delay = [new Float32Array(this.ahead), new Float32Array(this.ahead)]; this.at = 0;
    this.envelope = 0; this.gain = 0; this.held = 0; this.fall = Math.exp(-1 / (sampleRate * 0.01)); this.blocks = 0; this.live = true;
    this.port.onmessage = ({ data }) => { if (data === 'stop') this.live = false; };
  }

  process(inputs, outputs, p) {
    const input = inputs[0]; const output = outputs[0];
    const open = Math.pow(10, p.threshold[0] / 20); const close = open * 0.7; const floor = Math.pow(10, p.range[0] / 20);
    // Fully open within the attack time, not two thirds of the way.
    const up = 1 - Math.exp(-3 / (sampleRate * p.attack[0])); const down = 1 - Math.exp(-1 / (sampleRate * p.release[0])); const hold = p.hold[0] * sampleRate;
    const left = input[0]; const right = input[1] || left;
    for (let i = 0; i < output[0].length; i++) {
      const l = left ? left[i] : 0; const r = right ? right[i] : 0;
      const size = Math.max(Math.abs(l), Math.abs(r));
      this.envelope = size > this.envelope ? size : size + (this.envelope - size) * this.fall;
      if (this.envelope >= open) this.held = hold; else if (this.envelope < close && this.held > 0) this.held -= 1;
      const target = this.envelope >= open || this.held > 0 ? 1 : floor;
      this.gain += (target - this.gain) * (target > this.gain ? up : down);
      const slot = this.at;
      output[0][i] = this.delay[0][slot] * this.gain; if (output[1]) output[1][i] = this.delay[1][slot] * this.gain;
      this.delay[0][slot] = l; this.delay[1][slot] = r;
      this.at = (slot + 1) % this.ahead;
    }
    if (++this.blocks % 24 === 0) this.port.postMessage(20 * Math.log10(this.gain + 1e-5));
    return this.live;
  }
}
registerProcessor('studio-gate', StudioGate);

// Compressor: stereo-linked, soft knee, no delay. It answers the same in every
// browser, unlike the built-in one.
class StudioCompressor extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [param('threshold', -18, -80, 0), param('ratio', 3, 1, 40), param('knee', 8, 0, 40), param('attack', 0.01, 0.0001, 1), param('release', 0.18, 0.005, 5), param('makeup', 0, -24, 36)]; }

  constructor() { super(); this.level = 0; this.blocks = 0; this.live = true; this.port.onmessage = ({ data }) => { if (data === 'stop') this.live = false; }; }

  process(inputs, outputs, p) {
    const input = inputs[0]; const output = outputs[0];
    const threshold = p.threshold[0]; const slope = 1 / p.ratio[0] - 1; const knee = p.knee[0]; const makeup = p.makeup[0];
    const attack = 1 - Math.exp(-1 / (sampleRate * p.attack[0])); const release = 1 - Math.exp(-1 / (sampleRate * p.release[0]));
    const floor = Math.pow(10, (threshold - knee / 2) / 20);
    const left = input[0]; const right = input[1] || left;
    for (let i = 0; i < output[0].length; i++) {
      const l = left ? left[i] : 0; const r = right ? right[i] : 0;
      const size = Math.max(Math.abs(l), Math.abs(r));
      let wanted = 0;
      if (size > floor) {
        const over = 20 * Math.log10(size) - threshold;
        wanted = 2 * over > knee ? slope * over : slope * (over + knee / 2) ** 2 / (2 * knee);
      }
      this.level += (wanted - this.level) * (wanted < this.level ? attack : release);
      const gain = Math.exp((this.level + makeup) * 0.11512925464970229);
      output[0][i] = l * gain; if (output[1]) output[1][i] = r * gain;
    }
    if (++this.blocks % 24 === 0) this.port.postMessage(this.level);
    return this.live;
  }
}
registerProcessor('studio-compressor', StudioCompressor);

// Turns down only the band above `frequency`, and only while it is too loud
// compared with the rest of the voice.
class StudioDeEsser extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [param('frequency', 6000, 2000, 14000), param('threshold', -30, -60, 0), param('amount', 0.6, 0, 1)]; }

  constructor() { super(); this.low = [[0, 0], [0, 0]]; this.envelope = 0; this.gain = 1; this.blocks = 0; this.live = true; this.port.onmessage = ({ data }) => { if (data === 'stop') this.live = false; }; }

  process(inputs, outputs, p) {
    const input = inputs[0]; const output = outputs[0];
    const k = 1 - Math.exp(-2 * Math.PI * p.frequency[0] / sampleRate);
    const threshold = Math.pow(10, p.threshold[0] / 20); const amount = p.amount[0];
    const fall = Math.exp(-1 / (sampleRate * 0.03)); const smooth = 1 - Math.exp(-1 / (sampleRate * 0.0015));
    const high = [0, 0]; const low = [0, 0];
    for (let i = 0; i < output[0].length; i++) {
      for (let c = 0; c < output.length; c++) {
        const source = input[c] || input[0]; const x = source ? source[i] : 0;
        const state = this.low[c];
        state[0] += (x - state[0]) * k; state[1] += (state[0] - state[1]) * k;
        low[c] = state[1]; high[c] = x - state[1];
      }
      const size = Math.max(Math.abs(high[0]), Math.abs(high[1]));
      this.envelope = size > this.envelope ? size : size + (this.envelope - size) * fall;
      const target = this.envelope > threshold ? Math.pow(threshold / this.envelope, amount) : 1;
      this.gain += (target - this.gain) * smooth;
      for (let c = 0; c < output.length; c++) output[c][i] = low[c] + high[c] * this.gain;
    }
    if (++this.blocks % 24 === 0) this.port.postMessage(20 * Math.log10(this.gain));
    return this.live;
  }
}
registerProcessor('studio-deesser', StudioDeEsser);

// Pitch shift while playing: two reading heads slide through a short delay
// line and take turns, each fading out before it jumps back. A clip's own
// pitch is worked out beforehand with a finer method (see dsp.js).
class StudioPitch extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [param('semitones', 0, -24, 24)]; }

  constructor() { super(); this.size = Math.round(sampleRate * 0.1); this.buffer = [new Float32Array(this.size * 2), new Float32Array(this.size * 2)]; this.write = 0; this.phase = 0; this.window = sampleRate * 0.07; this.live = true; this.port.onmessage = ({ data }) => { if (data === 'stop') this.live = false; }; }

  process(inputs, outputs, p) {
    const input = inputs[0]; const output = outputs[0]; const total = this.size * 2;
    const step = (1 - Math.pow(2, p.semitones[0] / 12)) / this.window;
    for (let i = 0; i < output[0].length; i++) {
      for (let c = 0; c < 2; c++) { const source = input[c] || input[0]; this.buffer[c][this.write] = source ? source[i] : 0; }
      this.phase += step; this.phase -= Math.floor(this.phase);
      for (let c = 0; c < output.length; c++) {
        let sum = 0;
        for (let head = 0; head < 2; head++) {
          const phase = (this.phase + head * 0.5) % 1;
          const back = phase * this.window + 2; const position = (this.write - back + total) % total; const whole = Math.floor(position); const mix = position - whole;
          const window = Math.sin(Math.PI * phase);
          sum += (this.buffer[c][whole] * (1 - mix) + this.buffer[c][(whole + 1) % total] * mix) * window * window;
        }
        output[c][i] = sum;
      }
      this.write = (this.write + 1) % total;
    }
    return this.live;
  }
}
registerProcessor('studio-pitch', StudioPitch);

// Chorus (0), flanger (1) and phaser (2). `shift` is the time of the timeline
// minus the clock's, which places the slow wave.
class StudioModulation extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [param('rate', 0.5, 0.001, 20), param('depth', 0.5, 0, 1), param('feedback', 0, -0.97, 0.97), param('spread', 0.5, 0, 1), param('mix', 0.5, 0, 1), param('count', 4, 1, 12), param('shift', 0, -1e7, 1e7)]; }

  constructor(options) {
    super(); this.mode = options.processorOptions.mode; this.size = 1 << Math.ceil(Math.log2(sampleRate * 0.06)); this.line = [new Float32Array(this.size), new Float32Array(this.size)]; this.at = 0; this.phase = 0; this.shift = null; this.back = [0, 0]; this.pass = [new Float64Array(24), new Float64Array(24)];
    this.live = true; this.port.onmessage = ({ data }) => { if (data === 'stop') this.live = false; };
  }

  // A point between samples, on a smooth curve through four of them.
  read(line, back) {
    const mask = this.size - 1; const place = this.at - back + this.size; const whole = Math.floor(place); const x = place - whole; const a = line[(whole - 1) & mask]; const b = line[whole & mask]; const c = line[(whole + 1) & mask]; const d = line[(whole + 2) & mask];
    return b + 0.5 * x * (c - a + x * (2 * a - 5 * b + 4 * c - d + x * (3 * (b - c) + d - a)));
  }

  process(inputs, outputs, p) {
    const input = inputs[0]; const output = outputs[0]; const { mode } = this; const rate = p.rate[0]; const depth = p.depth[0]; const feedback = p.feedback[0]; const mix = p.mix[0]; const count = Math.round(p.count[0]); const turn = p.spread[0] * 0.5;
    if (this.shift !== p.shift[0]) { [this.shift] = p.shift; this.phase = rate * (currentTime + this.shift); this.phase -= Math.floor(this.phase); }
    const step = rate / sampleRate; const ms = sampleRate / 1000;
    for (let i = 0; i < output[0].length; i++) {
      for (let c = 0; c < output.length; c++) {
        const source = input[c] || input[0]; const x = source ? source[i] : 0; const line = this.line[c]; const phase = this.phase + c * turn; let wet = 0;
        if (mode === 0) { line[this.at] = x; for (let v = 0; v < count; v++) wet += this.read(line, (14 + v * 3.7 + depth * 5 * Math.sin(2 * Math.PI * (phase + v / count))) * ms); wet /= Math.sqrt(count); } else if (mode === 1) { line[this.at] = x + this.back[c] * feedback; wet = this.read(line, (0.6 + depth * 6 * (0.5 - 0.5 * Math.cos(2 * Math.PI * phase))) * ms + 2); this.back[c] = wet; } else {
          const hz = 900 * Math.pow(2, 2.2 * depth * Math.sin(2 * Math.PI * phase)); const tan = Math.tan(Math.PI * Math.min(0.45, hz / sampleRate)); const k = (tan - 1) / (tan + 1); const pass = this.pass[c]; wet = x + this.back[c] * feedback;
          for (let s = 0; s < count; s++) { const y = k * wet + pass[s * 2] - k * pass[s * 2 + 1]; pass[s * 2] = wet; pass[s * 2 + 1] = y; wet = y; } this.back[c] = wet;
        }
        output[c][i] = x * (1 - mix) + wet * mix;
      }
      this.at = (this.at + 1) & (this.size - 1); this.phase += step; if (this.phase >= 1) this.phase -= 1;
    }
    return this.live;
  }
}
registerProcessor('studio-modulation', StudioModulation);

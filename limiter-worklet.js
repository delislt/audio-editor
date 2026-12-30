/*
 * Audio Editor clean-bass limiter (AudioWorklet), experimental.
 * Stereo-linked lookahead peak limiter: the gain starts falling 5 ms before
 * a peak arrives and releases smoothly, so loud bass is turned down instead
 * of being squared off. A final clamp keeps every sample at or below the
 * ceiling. Used for playback and offline export when Clean bass is on.
 */
class EditorLimiterProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'ceiling', defaultValue: 0.891, minValue: 0.01, maxValue: 1, automationRate: 'k-rate' },
      { name: 'enabled', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor(options) {
    super();
    // The Studio shows how much each limiter is working.
    this.report = Boolean(options && options.processorOptions && options.processorOptions.report);
    this.blocks = 0;
    this.live = true;
    this.port.onmessage = ({ data }) => { if (data === 'stop') this.live = false; };
    this.lookahead = Math.max(1, Math.round(sampleRate * 0.005));
    this.size = this.lookahead + 1;
    // the reduction is held for 25 ms after each peak, longer than half a
    // cycle of 20 Hz bass, so the gain does not ripple with the waveform
    this.hold = Math.round(sampleRate * 0.025);
    this.window = this.size + this.hold;
    this.delay = [new Float32Array(this.size), new Float32Array(this.size)];
    this.dequeIndex = new Float64Array(this.window + 1);
    this.dequeValue = new Float32Array(this.window + 1);
    this.head = 0;
    this.tail = 0;
    this.write = 0;
    this.frame = 0;
    this.sum = this.size;
    this.history = new Float32Array(this.size).fill(1);
    this.envelope = 1;
    this.release = 1 - Math.exp(-1 / (0.18 * sampleRate));
  }

  pushTarget(value) {
    const slots = this.window + 1;
    while (this.tail > this.head && this.dequeValue[(this.tail - 1) % slots] >= value) this.tail--;
    const slot = this.tail % slots;
    this.dequeIndex[slot] = this.frame;
    this.dequeValue[slot] = value;
    this.tail++;
    while (this.dequeIndex[this.head % slots] <= this.frame - this.window) this.head++;
    return this.dequeValue[this.head % slots];
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0] || [];
    const output = outputs[0];
    const ceiling = parameters.ceiling[0];
    const enabled = parameters.enabled[0] >= 0.5;
    const channelCount = output.length;
    const frames = output[0] ? output[0].length : 128;
    for (let i = 0; i < frames; i++) {
      const left = input[0] ? input[0][i] : 0;
      const right = input[1] ? input[1][i] : left;
      const peak = Math.max(Math.abs(left), Math.abs(right));
      const target = enabled && peak > ceiling ? ceiling / peak : 1;
      const windowMin = this.pushTarget(target);
      const slot = this.write;
      this.sum += windowMin - this.history[slot];
      this.history[slot] = windowMin;
      const smoothed = Math.min(this.sum / this.size, windowMin);
      this.envelope = smoothed < this.envelope ? smoothed : this.envelope + (smoothed - this.envelope) * this.release;
      if (this.envelope > smoothed) this.envelope = smoothed;
      const readSlot = (slot + 1) % this.size;
      const delayedLeft = this.delay[0][readSlot];
      const delayedRight = this.delay[1][readSlot];
      this.delay[0][slot] = left;
      this.delay[1][slot] = right;
      const gain = enabled ? this.envelope : 1;
      for (let c = 0; c < channelCount; c++) {
        let value = (c === 0 ? delayedLeft : delayedRight) * gain;
        if (enabled) {
          if (value > ceiling) value = ceiling;
          else if (value < -ceiling) value = -ceiling;
        }
        output[c][i] = value;
      }
      this.write = readSlot;
      this.frame++;
    }
    if (this.report && ++this.blocks % 24 === 0) this.port.postMessage(20 * Math.log10(this.envelope));
    return this.live;
  }
}

registerProcessor('editor-limiter', EditorLimiterProcessor);

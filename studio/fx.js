'use strict';

// The Studio's effects. One list serves clips, tracks, buses and the master,
// playback and export. Each effect says which controls it has and how to build
// it from Web Audio nodes. The sound follows the Simple editor's graph
// (audio-engine.js), so a preset sounds the same in both places.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.StudioFx = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  const dbToGain = (db) => Math.pow(10, db / 20);
  const clamp = (value, min, max) => { const n = Number(value); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; };
  const signed = (digits) => (v) => `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
  const db = (v) => `${signed(1)(v)} dB`;
  const percent = (v) => `${Math.round(v)}%`;
  const hertz = (v) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} kHz` : `${Math.round(v)} Hz`);
  const ms = (v) => `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`;

  // A control: [label, min, max, default, step, format, 'log' for frequencies].
  const control = (label, min, max, value, step, format, curve) => ({ label, min, max, value, step, format, curve: curve || 'linear' });

  // A control that automation can draw: its AudioParams, how a value maps to
  // them, and whether the line is even in dB or octaves.
  const line = (params, map, exp) => ({ params: [].concat(params), map: map || ((v) => v), exp: Boolean(exp) });

  const RAMP = 0.012;
  const glide = (param, value, ctx) => { if (Math.abs(param.value - value) < 1e-9) return; param.cancelScheduledValues(ctx.currentTime); param.setTargetAtTime(value, ctx.currentTime, RAMP); };

  function biquad(ctx, type, frequency, gain, q) {
    const node = ctx.createBiquadFilter();
    node.type = type; node.frequency.value = Math.min(frequency, ctx.sampleRate / 2 - 100); node.gain.value = gain; node.Q.value = q;
    return node;
  }

  function chain(nodes) { for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]); return { input: nodes[0], output: nodes[nodes.length - 1] }; }

  // Equal-power dry/wet, as in the Simple editor.
  function mixer(ctx, amount) {
    const input = ctx.createGain(); const output = ctx.createGain(); const dry = ctx.createGain(); const wet = ctx.createGain();
    dry.gain.value = Math.cos(amount * Math.PI / 2); wet.gain.value = Math.sin(amount * Math.PI / 2);
    input.connect(dry).connect(output); wet.connect(output);
    return { input, output, wet, set(value) { glide(dry.gain, Math.cos(value * Math.PI / 2), ctx); glide(wet.gain, Math.sin(value * Math.PI / 2), ctx); } };
  }

  // Curve of Tone.Distortion 14.8.
  function shaperCurve(amount) {
    const k = amount * 100; const curve = new Float32Array(4096);
    for (let i = 0; i < 4096; i++) { const x = i / 4095 * 2 - 1; curve[i] = Math.abs(x) < 0.001 ? 0 : (3 + k) * x * 20 * (Math.PI / 180) / (Math.PI + k * Math.abs(x)); }
    return curve;
  }

  function worklet(ctx, name, values, options) {
    const settings = Object.assign({ numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' }, options);
    // Our own renderer (clean-render.js) runs the same processors by itself.
    const node = ctx.createWorkletNode ? ctx.createWorkletNode(name, settings) : new root.AudioWorkletNode(ctx, name, settings);
    Object.entries(values).forEach(([key, value]) => { node.parameters.get(key).value = value; });
    return node;
  }
  // Always stereo. A delay that goes from two channels to one when its source
  // ends starts over, and loses what it still had to play.
  function delayOf(ctx, longest, seconds) { const node = ctx.createDelay(longest); node.channelCount = 2; node.channelCountMode = 'explicit'; node.delayTime.value = seconds; return node; }
  const stopWorklet = (node) => { try { node.port.onmessage = null; node.port.postMessage('stop'); } catch (error) {} };

  function compressor(ctx, values) {
    const node = worklet(ctx, 'studio-compressor', values);
    let reduced = 0; node.port.onmessage = ({ data }) => { reduced = data; };
    return { node, set(next) { Object.entries(next).forEach(([key, value]) => { node.parameters.get(key).value = value; }); }, reduction: () => reduced, dispose() { stopWorklet(node); } };
  }
  // Browser compressors, which the Simple editor uses, add about this much by themselves.
  const autoMakeup = (threshold, ratio) => 0.5 * -threshold * (1 - 1 / ratio);

  const cycles = (v) => `${v.toFixed(2)} Hz`;
  // Chorus, flanger and phaser are one worklet. Its slow wave follows the
  // timeline, so it sounds the same wherever you press play, and in the export.
  function modulation(ctx, env, mode, p, values) {
    const node = worklet(ctx, 'studio-modulation', { ...values(p), shift: (env.seconds || 0) - ctx.currentTime }, { processorOptions: { mode } }); const get = (name) => node.parameters.get(name);
    return { input: node, output: node, set(n) { Object.entries(values(n)).forEach(([key, value]) => { get(key).value = value; }); }, restart(at, seconds) { get('shift').setValueAtTime(seconds - at, Math.max(at, ctx.currentTime)); }, automate: { depth: line(get('depth'), (v) => v / 100), mix: line(get('mix'), (v) => v / 100) }, dispose() { stopWorklet(node); } };
  }

  const EQ_BANDS = [
    { enabled: true, type: 'lowshelf', frequency: 100, gain: 0, q: 0.7 }, { enabled: true, type: 'bell', frequency: 250, gain: 0, q: 1 }, { enabled: true, type: 'bell', frequency: 1000, gain: 0, q: 1 },
    { enabled: true, type: 'bell', frequency: 4000, gain: 0, q: 1 }, { enabled: true, type: 'highshelf', frequency: 12000, gain: 0, q: 0.7 },
  ];
  const EQ_TYPES = { bell: 'peaking', lowshelf: 'lowshelf', highshelf: 'highshelf', lowcut: 'highpass', highcut: 'lowpass' };
  const isCut = (band) => band.type === 'lowcut' || band.type === 'highcut';

  function eqBand(band) {
    return { enabled: band.enabled !== false, type: EQ_TYPES[band.type] ? band.type : 'bell', frequency: clamp(band.frequency, 20, 20000), gain: clamp(band.gain, -36, 36), q: clamp(band.q, 0.1, 18), stages: band.stages === 2 ? 2 : 1 };
  }

  // Combined response in dB of the enabled bands, for the graph.
  function eqResponse(bands, frequencies, sampleRate) {
    const total = new Float32Array(frequencies.length);
    bands.map(eqBand).filter((band) => band.enabled).forEach((band) => {
      const A = Math.pow(10, band.gain / band.stages / 40);
      const w0 = 2 * Math.PI * Math.min(band.frequency, sampleRate / 2 - 100) / sampleRate;
      const cos = Math.cos(w0); const sin = Math.sin(w0);
      const cut = isCut(band);
      const alpha = band.type === 'bell' ? sin / (2 * band.q) : cut ? sin / (2 * Math.pow(10, band.q / 20)) : sin / 2 * Math.SQRT2;
      let b; let a;
      if (band.type === 'bell') { b = [1 + alpha * A, -2 * cos, 1 - alpha * A]; a = [1 + alpha / A, -2 * cos, 1 - alpha / A]; }
      else if (band.type === 'lowcut') { b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]; a = [1 + alpha, -2 * cos, 1 - alpha]; }
      else if (band.type === 'highcut') { b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]; a = [1 + alpha, -2 * cos, 1 - alpha]; }
      else {
        const s = band.type === 'lowshelf' ? 1 : -1; const root2 = 2 * Math.sqrt(A) * alpha;
        b = [A * ((A + 1) - s * (A - 1) * cos + root2), s * 2 * A * ((A - 1) - s * (A + 1) * cos), A * ((A + 1) - s * (A - 1) * cos - root2)];
        a = [(A + 1) + s * (A - 1) * cos + root2, -s * 2 * ((A - 1) + s * (A + 1) * cos), (A + 1) + s * (A - 1) * cos - root2];
      }
      for (let i = 0; i < frequencies.length; i++) {
        const w = 2 * Math.PI * frequencies[i] / sampleRate;
        const c1 = Math.cos(w); const s1 = Math.sin(w); const c2 = Math.cos(2 * w); const s2 = Math.sin(2 * w);
        const top = (b[0] + b[1] * c1 + b[2] * c2) ** 2 + (b[1] * s1 + b[2] * s2) ** 2;
        const bottom = (a[0] + a[1] * c1 + a[2] * c2) ** 2 + (a[1] * s1 + a[2] * s2) ** 2;
        total[i] += band.stages * 10 * Math.log10(Math.max(1e-12, top / bottom));
      }
    });
    return total;
  }

  // build(ctx, params, env) returns { input, output, set(params), automate?,
  // latency (seconds), reduction?() in dB, dispose?() }.
  // `automate` lists the controls that automation can draw (see `line`).
  // `automatable` below repeats their names for the interface.
  const EFFECTS = {
    tone: {
      name: 'Tone', group: 'tone', about: 'Lows, mids and highs',
      controls: { bass: control('Lows', -18, 24, 0, 0.1, db), mid: control('Mids', -18, 18, 0, 0.1, db), treble: control('Highs', -18, 18, 0, 0.1, db) },
      build(ctx, p) {
        const bass = biquad(ctx, 'lowshelf', 200, p.bass, 1); const mid = biquad(ctx, 'peaking', 1000, p.mid, 0.8); const treble = biquad(ctx, 'highshelf', 3500, p.treble, 1);
        return { ...chain([bass, mid, treble]), set(n) { glide(bass.gain, n.bass, ctx); glide(mid.gain, n.mid, ctx); glide(treble.gain, n.treble, ctx); }, automate: { bass: line(bass.gain), mid: line(mid.gain), treble: line(treble.gain) } };
      },
    },
    eq: {
      name: 'Equalizer', group: 'tone', about: 'Five bands on a graph', controls: {}, extra: { bands: EQ_BANDS },
      check(p) { p.bands = (Array.isArray(p.bands) && p.bands.length ? p.bands : EQ_BANDS).slice(0, 10).map(eqBand); },
      shape: (p) => p.bands.map((band) => `${band.enabled ? band.type : '-'}${band.stages}`).join(),
      build(ctx, p) {
        const input = ctx.createGain(); let last = input;
        const rows = p.bands.map((band) => {
          if (!band.enabled) return [];
          return Array.from({ length: band.stages }, () => { const node = biquad(ctx, EQ_TYPES[band.type], band.frequency, isCut(band) ? 0 : band.gain / band.stages, band.q); last.connect(node); last = node; return node; });
        });
        return { input, output: last, set(n) { rows.forEach((nodes, i) => nodes.forEach((node) => { const band = n.bands[i]; glide(node.frequency, Math.min(band.frequency, ctx.sampleRate / 2 - 100), ctx); glide(node.Q, band.q, ctx); if (!isCut(band)) glide(node.gain, band.gain / band.stages, ctx); })); } };
      },
    },
    filter: {
      name: 'Filters', group: 'tone', about: 'Remove lows and highs',
      controls: { low: control('Remove below', 20, 4000, 80, 1, hertz, 'log'), high: control('Remove above', 200, 20000, 20000, 1, hertz, 'log') },
      build(ctx, p) {
        const lows = [0, 1].map(() => biquad(ctx, 'highpass', p.low, 0, 1)); const highs = [0, 1].map(() => biquad(ctx, 'lowpass', p.high, 0, 1));
        return { ...chain([...lows, ...highs]), set(n) { lows.forEach((node) => glide(node.frequency, n.low, ctx)); highs.forEach((node) => glide(node.frequency, Math.min(n.high, ctx.sampleRate / 2 - 100), ctx)); }, automate: { low: line(lows.map((node) => node.frequency), null, true), high: line(highs.map((node) => node.frequency), null, true) } };
      },
    },
    vocal: {
      name: 'Vocal boost', group: 'tone', about: 'Brings a voice forward', worklet: true,
      controls: { amount: control('Amount', 0, 100, 50, 1, percent) },
      build(ctx, p) {
        const low = biquad(ctx, 'lowshelf', 160, 0, 1); const presence = biquad(ctx, 'peaking', 3200, 0, 0.85);
        const values = (n) => { const a = n.amount / 100; const threshold = -18 - 8 * a; const ratio = 1 + 2 * a; return { threshold, ratio, knee: 8, attack: 0.012, release: 0.16, makeup: autoMakeup(threshold, ratio) }; };
        low.gain.value = -2.5 * p.amount / 100; presence.gain.value = 5 * p.amount / 100;
        const comp = compressor(ctx, values(p));
        return { ...chain([low, presence, comp.node]), set(n) { glide(low.gain, -2.5 * n.amount / 100, ctx); glide(presence.gain, 5 * n.amount / 100, ctx); comp.set(values(n)); }, reduction: comp.reduction, dispose: comp.dispose };
      },
    },
    compressor: {
      name: 'Compressor', group: 'dynamics', about: 'Evens out loud and quiet parts', worklet: true,
      controls: { threshold: control('Threshold', -60, 0, -18, 0.5, db), ratio: control('Ratio', 1, 20, 3, 0.1, (v) => `${v.toFixed(1)}:1`), attack: control('Attack', 0.1, 200, 10, 0.1, ms), release: control('Release', 10, 1000, 180, 1, ms), knee: control('Knee', 0, 40, 8, 1, (v) => `${Math.round(v)} dB`), makeup: control('Make-up gain', 0, 24, 0, 0.1, db) },
      build(ctx, p) {
        const values = (n) => ({ threshold: n.threshold, ratio: n.ratio, knee: n.knee, attack: n.attack / 1000, release: n.release / 1000, makeup: n.makeup });
        const comp = compressor(ctx, values(p)); const get = (name) => comp.node.parameters.get(name);
        return { input: comp.node, output: comp.node, set: (n) => comp.set(values(n)), reduction: comp.reduction, automate: { threshold: line(get('threshold')), ratio: line(get('ratio')) }, dispose: comp.dispose };
      },
    },
    limiter: {
      name: 'Limiter', group: 'dynamics', about: 'Stops peaks at a ceiling', latency: 0.005, worklet: true,
      controls: { ceiling: control('Ceiling', -12, 0, -1, 0.1, db) },
      build(ctx, p) {
        const node = worklet(ctx, 'editor-limiter', { ceiling: dbToGain(p.ceiling), enabled: 1 }, { processorOptions: { report: true } });
        let reduced = 0; node.port.onmessage = ({ data }) => { reduced = data; };
        return { input: node, output: node, set(n) { node.parameters.get('ceiling').value = dbToGain(n.ceiling); }, reduction: () => reduced, dispose() { stopWorklet(node); } };
      },
    },
    gate: {
      name: 'Noise gate', group: 'dynamics', about: 'Silence between words or notes', latency: 0.002, worklet: true,
      controls: { threshold: control('Threshold', -80, 0, -45, 0.5, db), range: control('Reduction', -80, 0, -60, 1, db), attack: control('Attack', 0.5, 100, 2, 0.5, ms), hold: control('Hold', 0, 1000, 80, 5, ms), release: control('Release', 10, 2000, 150, 5, ms) },
      build(ctx, p) {
        const values = (n) => ({ threshold: n.threshold, range: n.range, attack: n.attack / 1000, hold: n.hold / 1000, release: n.release / 1000 });
        const node = worklet(ctx, 'studio-gate', values(p)); let reduced = 0; node.port.onmessage = ({ data }) => { reduced = data; };
        return { input: node, output: node, set(n) { Object.entries(values(n)).forEach(([key, value]) => { node.parameters.get(key).value = value; }); }, reduction: () => reduced, automate: { threshold: line(node.parameters.get('threshold')) }, dispose() { stopWorklet(node); } };
      },
    },
    deesser: {
      name: 'De-esser', group: 'dynamics', about: 'Softens sharp S sounds', worklet: true,
      controls: { frequency: control('Frequency', 2000, 12000, 6000, 50, hertz, 'log'), threshold: control('Threshold', -60, 0, -32, 0.5, db), amount: control('Amount', 0, 100, 60, 1, percent) },
      build(ctx, p) {
        const values = (n) => ({ frequency: n.frequency, threshold: n.threshold, amount: n.amount / 100 });
        const node = worklet(ctx, 'studio-deesser', values(p)); let reduced = 0; node.port.onmessage = ({ data }) => { reduced = data; };
        return { input: node, output: node, set(n) { Object.entries(values(n)).forEach(([key, value]) => { node.parameters.get(key).value = value; }); }, reduction: () => reduced, dispose() { stopWorklet(node); } };
      },
    },
    echo: {
      name: 'Echo', group: 'space', about: 'Repeats that fade away',
      controls: { time: control('Time', 20, 1000, 300, 1, ms), feedback: control('Repeats', 0, 90, 30, 1, percent), mix: control('Mix', 0, 100, 30, 1, percent) },
      tail: (p) => (p.mix <= 0 ? 0 : p.feedback < 1 ? p.time / 1000 : Math.min(12, p.time / 1000 * Math.ceil(Math.log(0.001) / Math.log(p.feedback / 100)))),
      build(ctx, p) {
        const mix = mixer(ctx, p.mix / 100); const delay = delayOf(ctx, 1.1, p.time / 1000); const back = ctx.createGain();
        delay.delayTime.value = p.time / 1000; back.gain.value = p.feedback / 100;
        mix.input.connect(delay); delay.connect(back).connect(delay); delay.connect(mix.wet);
        return { input: mix.input, output: mix.output, set(n) { mix.set(n.mix / 100); glide(back.gain, n.feedback / 100, ctx); if (Math.abs(delay.delayTime.value - n.time / 1000) > 1e-6) { delay.delayTime.cancelScheduledValues(ctx.currentTime); delay.delayTime.setTargetAtTime(n.time / 1000, ctx.currentTime, 0.08); } }, automate: { feedback: line(back.gain, (v) => v / 100) }, dispose() { back.disconnect(); } };
      },
    },
    reverb: {
      name: 'Reverb', group: 'space', about: 'Puts the sound in a room',
      controls: { amount: control('Amount', 0, 100, 30, 1, percent), decay: control('Room size', 0, 6, 0, 0.1, (v) => (v < 0.2 ? 'Automatic' : `${v.toFixed(1)} s`)) },
      tail: (p) => (p.amount <= 0 ? 0 : p.decay >= 0.2 ? Math.min(6, p.decay * 1.2 + 0.05) : 2.05),
      build(ctx, p, env) {
        const input = ctx.createGain(); const output = ctx.createGain(); const dry = ctx.createGain(); const wet = ctx.createGain(); const room = ctx.createConvolver();
        const levels = (n) => { const a = n.amount / 100 * Math.PI / 2; return [Math.cos(a), Math.sin(a) * 0.72]; };
        let made = '';
        const load = (n) => { const key = n.decay >= 0.2 ? `d${n.decay}` : `a${Math.round(n.amount / 5)}`; if (key === made) return; made = key; room.buffer = env.impulse(ctx, n.amount / 100, n.decay >= 0.2 ? n.decay : 0); };
        load(p); [dry.gain.value, wet.gain.value] = levels(p);
        input.connect(dry).connect(output); input.connect(room).connect(wet).connect(output);
        return { input, output, set(n) { const [a, b] = levels(n); glide(dry.gain, a, ctx); glide(wet.gain, b, ctx); load(n); }, dispose() { room.disconnect(); room.buffer = null; } };
      },
    },
    orbit: {
      name: '8D orbit', group: 'space', about: 'Moves around your head. Use headphones.',
      controls: { speed: control('Speed', 0.5, 5, 2, 0.1, (v) => v.toFixed(1)), depth: control('Depth', 0, 100, 100, 1, percent) },
      build(ctx, p, env) {
        const pan = ctx.createStereoPanner(); const depth = ctx.createGain(); depth.gain.value = p.depth / 100; depth.connect(pan.pan);
        let lfo = null; let rate = p.speed;
        // The orbit follows the timeline, so it sounds the same wherever you
        // press play, and in the export.
        const start = (at, seconds) => {
          if (lfo) { lfo.stop(at); }
          const angle = rate * seconds;
          lfo = ctx.createOscillator(); lfo.setPeriodicWave(ctx.createPeriodicWave(new Float32Array([0, Math.sin(angle)]), new Float32Array([0, Math.cos(angle)]), { disableNormalization: true }));
          lfo.frequency.value = rate / (2 * Math.PI); lfo.connect(depth); lfo.start(at);
        };
        start(ctx.currentTime, env.seconds || 0);
        return { input: pan, output: pan, set(n) { rate = n.speed; glide(lfo.frequency, rate / (2 * Math.PI), ctx); glide(depth.gain, n.depth / 100, ctx); }, restart: start, dispose() { try { lfo.stop(); } catch (error) {} } };
      },
    },
    width: {
      name: 'Stereo width', group: 'space', about: 'From mono to extra wide',
      controls: { width: control('Width', 0, 200, 130, 1, percent) },
      build(ctx, p) {
        const input = ctx.createGain(); const split = ctx.createChannelSplitter(2); const merge = ctx.createChannelMerger(2); input.channelCount = 2; input.channelCountMode = 'explicit';
        const same = [0, 1].map(() => ctx.createGain()); const cross = [0, 1].map(() => ctx.createGain());
        const values = (n) => [(1 + n.width / 100) / 2, (1 - n.width / 100) / 2];
        const [a, b] = values(p); same.forEach((g) => { g.gain.value = a; }); cross.forEach((g) => { g.gain.value = b; });
        input.connect(split);
        [0, 1].forEach((c) => { split.connect(same[c], c); same[c].connect(merge, 0, c); split.connect(cross[c], c); cross[c].connect(merge, 0, 1 - c); });
        return { input, output: merge, set(n) { const [x, y] = values(n); same.forEach((g) => glide(g.gain, x, ctx)); cross.forEach((g) => glide(g.gain, y, ctx)); } };
      },
    },
    chorus: {
      name: 'Chorus', group: 'modulation', about: 'Several copies, slightly out of tune', worklet: true, tail: () => 0.06,
      controls: { rate: control('Speed', 0.05, 8, 0.8, 0.01, cycles, 'log'), depth: control('Depth', 0, 100, 45, 1, percent), voices: control('Voices', 1, 4, 3, 1, (v) => String(Math.round(v))), spread: control('Stereo spread', 0, 100, 60, 1, percent), mix: control('Mix', 0, 100, 50, 1, percent) },
      build: (ctx, p, env) => modulation(ctx, env, 0, p, (n) => ({ rate: n.rate, depth: n.depth / 100, count: n.voices, spread: n.spread / 100, mix: n.mix / 100 })),
    },
    flanger: {
      name: 'Flanger', group: 'modulation', about: 'A sweep like a jet passing by', worklet: true, tail: (p) => 0.02 + Math.abs(p.feedback) / 100 * 0.3,
      controls: { rate: control('Speed', 0.02, 5, 0.25, 0.01, cycles, 'log'), depth: control('Depth', 0, 100, 70, 1, percent), feedback: control('Feedback', -95, 95, 50, 1, percent), spread: control('Stereo spread', 0, 100, 30, 1, percent), mix: control('Mix', 0, 100, 50, 1, percent) },
      build: (ctx, p, env) => modulation(ctx, env, 1, p, (n) => ({ rate: n.rate, depth: n.depth / 100, feedback: n.feedback / 100, spread: n.spread / 100, mix: n.mix / 100 })),
    },
    phaser: {
      name: 'Phaser', group: 'modulation', about: 'Notches that glide through the sound', worklet: true, tail: () => 0.1,
      controls: { rate: control('Speed', 0.02, 5, 0.4, 0.01, cycles, 'log'), depth: control('Depth', 0, 100, 80, 1, percent), stages: control('Stages', 2, 12, 6, 2, (v) => String(Math.round(v))), feedback: control('Feedback', 0, 90, 35, 1, percent), spread: control('Stereo spread', 0, 100, 40, 1, percent), mix: control('Mix', 0, 100, 50, 1, percent) },
      build: (ctx, p, env) => modulation(ctx, env, 2, p, (n) => ({ rate: n.rate, depth: n.depth / 100, count: n.stages, feedback: n.feedback / 100, spread: n.spread / 100, mix: n.mix / 100 })),
    },
    distortion: {
      name: 'Distortion', group: 'character', about: 'Warmth, grit or destruction',
      controls: { drive: control('Drive', 0, 100, 20, 1, percent), mix: control('Mix', 0, 100, 50, 1, percent) },
      build(ctx, p) {
        const mix = mixer(ctx, p.mix / 100); const shaper = ctx.createWaveShaper(); shaper.curve = shaperCurve(p.drive / 100); shaper.oversample = '2x'; let drive = p.drive;
        mix.input.connect(shaper).connect(mix.wet);
        return { input: mix.input, output: mix.output, set(n) { mix.set(n.mix / 100); if (n.drive !== drive) { drive = n.drive; shaper.curve = shaperCurve(drive / 100); } } };
      },
    },
    pitch: {
      name: 'Pitch shift', group: 'character', about: 'Higher or lower, live. For one clip, its own Pitch sounds better.', latency: 0.037, worklet: true,
      controls: { semitones: control('Semitones', -12, 12, 0, 0.1, (v) => `${signed(1)(v)} st`) },
      build(ctx, p) { const node = worklet(ctx, 'studio-pitch', { semitones: p.semitones }); return { input: node, output: node, set(n) { node.parameters.get('semitones').value = n.semitones; }, automate: { semitones: line(node.parameters.get('semitones')) }, dispose() { stopWorklet(node); } }; },
    },
    gain: {
      name: 'Gain', group: 'character', about: 'Louder or quieter',
      controls: { gain: control('Gain', -24, 24, 0, 0.1, db) },
      build(ctx, p) { const node = ctx.createGain(); node.gain.value = dbToGain(p.gain); return { input: node, output: node, set(n) { glide(node.gain, dbToGain(n.gain), ctx); }, automate: { gain: line(node.gain, dbToGain, true) } }; },
    },
  };

  const AUTOMATABLE = { tone: ['bass', 'mid', 'treble'], filter: ['low', 'high'], compressor: ['threshold', 'ratio'], gate: ['threshold'], echo: ['feedback'], chorus: ['depth', 'mix'], flanger: ['depth', 'mix'], phaser: ['depth', 'mix'], pitch: ['semitones'], gain: ['gain'] };

  const GROUPS = { tone: 'Tone', dynamics: 'Dynamics', space: 'Space', modulation: 'Modulation', character: 'Character' };

  function defaults(type) {
    const effect = EFFECTS[type];
    return { ...Object.fromEntries(Object.entries(effect.controls).map(([key, item]) => [key, item.value])), ...JSON.parse(JSON.stringify(effect.extra || {})) };
  }

  // Fills what is missing and keeps every value in range.
  function sanitize(type, params) {
    const effect = EFFECTS[type];
    const result = { ...defaults(type), ...(params || {}) };
    Object.entries(effect.controls).forEach(([key, item]) => { result[key] = result[key] === undefined || !Number.isFinite(Number(result[key])) ? item.value : clamp(result[key], item.min, item.max); });
    if (effect.check) effect.check(result);
    return result;
  }

  let counter = 0;
  function create(type, params) { return { id: `f${Date.now().toString(36)}${(counter++).toString(36)}`, type, enabled: true, params: sanitize(type, params) }; }

  const known = (list) => (list || []).filter((fx) => fx.enabled && EFFECTS[fx.type]);
  const latency = (list) => known(list).reduce((total, fx) => total + (EFFECTS[fx.type].latency || 0), 0);
  const tail = (list) => known(list).reduce((total, fx) => total + (EFFECTS[fx.type].tail ? EFFECTS[fx.type].tail(sanitize(fx.type, fx.params)) : 0), 0);
  // Changes that need new nodes, as opposed to new values.
  const shape = (list) => known(list).map((fx) => `${fx.id}:${fx.type}${EFFECTS[fx.type].shape ? `:${EFFECTS[fx.type].shape(sanitize(fx.type, fx.params))}` : ''}`).join('|');

  // Builds a chain. Effects that need a worklet are skipped when this browser
  // has none (env.worklets === false).
  function build(ctx, list, env) {
    const input = ctx.createGain(); input.channelCount = 2; input.channelCountMode = 'explicit';
    let last = input; const units = [];
    known(list).forEach((fx) => {
      const effect = EFFECTS[fx.type];
      if (effect.worklet && !env.worklets) return;
      const unit = effect.build(ctx, sanitize(fx.type, fx.params), env);
      last.connect(unit.input); last = unit.output;
      units.push({ id: fx.id, type: fx.type, unit });
    });
    return {
      input, output: last, units, latency: units.reduce((total, { type }) => total + (EFFECTS[type].latency || 0), 0),
      set(next) { units.forEach(({ id, type, unit }) => { const fx = (next || []).find((item) => item.id === id); if (fx) unit.set(sanitize(type, fx.params)); }); },
      restart(at, seconds) { units.forEach(({ unit }) => { if (unit.restart) unit.restart(at, seconds); }); },
      find(id) { const found = units.find((item) => item.id === id); return found ? found.unit : null; },
      dispose() { units.forEach(({ unit }) => { if (unit.dispose) unit.dispose(); try { unit.output.disconnect(); unit.input.disconnect(); } catch (error) {} }); input.disconnect(); },
    };
  }

  // Turns a Simple editor sound (a preset or the current settings) into a
  // chain. Speed and pitch belong to the clip and come back separately.
  function fromEffects(effects) {
    const e = effects || {}; const list = [];
    const add = (type, params) => list.push(create(type, params));
    if (e.bass || e.mid || e.treble) add('tone', { bass: e.bass, mid: e.mid, treble: e.treble });
    const bands = (e.advancedEq || []).filter((band) => band && band.enabled && (band.gain || isCut(band)));
    // The Simple editor runs each band twice, so its gain counts double.
    if (bands.length) add('eq', { bands: bands.map((band) => ({ ...band, gain: isCut(band) ? 0 : clamp(band.gain, -18, 18) * 2, stages: 2 })) });
    if (e.highPassEnabled || e.lowPassEnabled) add('filter', { low: e.highPassEnabled ? e.highPassFrequency : 20, high: e.lowPassEnabled ? e.lowPassFrequency : 20000 });
    if (e.vocalBoost) add('vocal', { amount: e.vocalBoost });
    if (e.stereoWidth !== undefined && e.stereoWidth !== 100) add('width', { width: e.stereoWidth });
    if (e.eightD) add('orbit', { speed: e.eightDSpeed, depth: 100 });
    if (e.distortionMix) add('distortion', { drive: e.distortionDrive, mix: e.distortionMix });
    if (e.echo) add('echo', { time: 300, feedback: Math.min(55, e.echo * 0.5), mix: e.echo });
    if (e.reverb) add('reverb', { amount: e.reverb, decay: e.reverbDecay || 0 });
    if (e.gainDb) add('gain', { gain: e.gainDb });
    if (e.compressorEnabled) { const threshold = clamp(e.compressorThreshold, -48, -3); const ratio = clamp(e.compressorRatio, 1, 20); add('compressor', { threshold, ratio, makeup: autoMakeup(threshold, ratio) }); }
    if (e.limiterEnabled) add('limiter', { ceiling: e.limiterThreshold });
    // A limiter alone changes nothing audible in a clean track.
    return { chain: list.length === 1 && list[0].type === 'limiter' ? [] : list, speed: clamp(e.speed || 1, 0.25, 2), pitch: clamp(e.pitch || 0, -12, 12), fineTune: clamp(e.fineTune || 0, -100, 100), pan: e.eightD ? 0 : clamp(e.pan || 0, -100, 100) };
  }

  return { EFFECTS, GROUPS, AUTOMATABLE, EQ_TYPES, defaults, sanitize, create, latency, tail, shape, build, fromEffects, eqResponse, isCut, delayOf, glide, dbToGain, RAMP };
});

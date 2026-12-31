(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AudioEditorEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const DISPOSABLE_KEYS = [
    'input', 'bypassInput', 'pitchShift', 'bass', 'mid', 'treble', 'advancedFilters', 'highPass', 'lowPass',
    'vocalLow', 'vocalPresence', 'vocalCompressor', 'widthSplit', 'widthMidGain', 'widthSideGain',
    'widthMerge', 'pan', 'panLfo', 'distortion', 'delay', 'reverbDry', 'reverbConvolver',
    'reverbIn', 'reverbWet', 'reverbSum', 'sectionOutputs', 'processingGain', 'compressor', 'limiterDry', 'limiter',
    'limiterWet', 'output', 'headroom',
  ];

  // ---------------- Clean bass (experimental) ----------------
  // Resolved next to this file, because the editor page lives in /painel/.
  const SCRIPT_URL = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
  const LIMITER_MODULE_URL = SCRIPT_URL ? new URL('limiter-worklet.js?v=20261230-10', SCRIPT_URL).href : 'limiter-worklet.js?v=20261230-10';
  const limiterModules = new WeakMap();

  // Loads the lookahead limiter worklet into a Tone context (real-time or
  // offline). Resolves to false when AudioWorklet is unavailable, so the
  // graph falls back to the standard limiter.
  function loadLimiterModule(toneContext) {
    const raw = toneContext && toneContext.rawContext;
    if (!raw || !raw.audioWorklet || typeof raw.audioWorklet.addModule !== 'function') return Promise.resolve(false);
    if (!limiterModules.has(raw)) {
      limiterModules.set(raw, raw.audioWorklet.addModule(LIMITER_MODULE_URL).then(() => true, () => false));
    }
    return limiterModules.get(raw);
  }

  // Headroom for Clean bass: half of the largest EQ boost in any region,
  // up to 12 dB, so boosted bands hit the limiter less often.
  function eqHeadroomDb(state) {
    const effects = state || {};
    const positive = (value) => Math.max(0, Number(value) || 0);
    let low = positive(effects.bass);
    let mid = positive(effects.mid) + positive(effects.vocalBoost) / 100 * 5;
    let high = positive(effects.treble);
    (Array.isArray(effects.advancedEq) ? effects.advancedEq : []).forEach((band) => {
      if (!band || !band.enabled) return;
      const gain = positive(band.gain);
      if (!gain || band.type === 'lowcut' || band.type === 'highcut') return;
      const frequency = Number(band.frequency) || 1000;
      if (band.type === 'lowshelf' || frequency < 250) low += gain;
      else if (band.type === 'highshelf' || frequency > 2500) high += gain;
      else mid += gain;
    });
    return -clamp(Math.max(low, mid, high) * 0.5, 0, 12);
  }

  function getTone() {
    if (!root || !root.Tone) throw new Error('The audio engine could not be loaded. Reload the page and try again.');
    return root.Tone;
  }

  function clamp(value, min, max) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : min;
  }

  function dbToGain(db) {
    return Math.pow(10, Number(db) / 20);
  }

  function playbackRateForState(state, compareMode) {
    if (compareMode === 'original') return 1;
    const effects = state || {};
    return clamp(effects.speed == null ? 1 : effects.speed, 0.25, 2);
  }

  function pitchShiftOptions(state) {
    const effects = state || {};
    const pitch = clamp(effects.pitch == null ? 0 : effects.pitch, -12, 12)
      + clamp(effects.fineTune == null ? 0 : effects.fineTune, -100, 100) / 100;
    const depth = Math.min(1, Math.abs(pitch) / 12);
    return {
      pitch,
      windowSize: Number((0.04 + depth * 0.04).toFixed(3)),
      delayTime: 0,
      feedback: 0,
      wet: Math.abs(pitch) > 0.0001 ? 1 : 0,
    };
  }

  function isIOSDevice() {
    if (!root || !root.navigator) return false;
    return /iPad|iPhone|iPod/.test(root.navigator.userAgent)
      || (root.navigator.platform === 'MacIntel' && root.navigator.maxTouchPoints > 1);
  }

  function createSilentWavUrl() {
    const sampleRate = 8000;
    const sampleCount = 80;
    const buffer = new ArrayBuffer(44 + sampleCount * 2);
    const view = new DataView(buffer);
    const text = (offset, value) => {
      for (let index = 0; index < value.length; index++) view.setUint8(offset + index, value.charCodeAt(index));
    };
    text(0, 'RIFF');
    view.setUint32(4, 36 + sampleCount * 2, true);
    text(8, 'WAVE');
    text(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, sampleCount * 2, true);
    return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
  }

  // Optional room model for presets that set reverbDecay (RT60 in seconds):
  // dense early reflections from nearby hard surfaces, then an exponential
  // tail that falls 60 dB over the decay time.
  function createRoomImpulse(rawContext, decaySeconds) {
    const sampleRate = rawContext.sampleRate;
    const decay = clamp(decaySeconds, 0.2, 6);
    const length = Math.max(1, Math.round(sampleRate * Math.min(6, decay * 1.2 + 0.05)));
    const impulse = rawContext.createBuffer(2, length, sampleRate);
    let seed = 0x5eed1234;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0xffffffff; };
    const taps = Array.from({ length: 10 }, () => ({ time: 0.003 + random() * 0.03, gain: 0.35 + random() * 0.45, sign: random() > 0.5 ? 1 : -1 }));
    for (let channelIndex = 0; channelIndex < 2; channelIndex++) {
      const data = impulse.getChannelData(channelIndex);
      for (let index = 0; index < length; index++) {
        const time = index / sampleRate;
        const noise = random() * 2 - 1;
        const onset = Math.min(1, time / 0.008);
        data[index] = noise * onset * Math.exp(-6.9078 * time / decay) * 0.55;
      }
      taps.forEach((tap) => {
        const index = Math.round((tap.time + channelIndex * 0.0007) * sampleRate);
        if (index < length) data[index] += tap.sign * tap.gain;
      });
    }
    return impulse;
  }

  // The room of the reverb. The Studio uses it too, so both sound the same.
  function createImpulse(rawContext, amount, decaySeconds) {
    const seconds = 2;
    if (Number(decaySeconds) > 0) return createRoomImpulse(rawContext, Number(decaySeconds));
    const sampleRate = rawContext.sampleRate;
    const length = Math.max(1, Math.round(sampleRate * seconds));
    const impulse = rawContext.createBuffer(2, length, sampleRate);
    let seed = 0x1234abcd;
    const decayPower = 2.2 + clamp(amount, 0, 1) * 5.8;
    for (let channelIndex = 0; channelIndex < 2; channelIndex++) {
      const data = impulse.getChannelData(channelIndex);
      for (let index = 0; index < length; index++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const noise = (seed / 0xffffffff) * 2 - 1;
        data[index] = noise * Math.pow(1 - index / length, decayPower);
      }
    }
    return impulse;
  }

  function mapFilterType(type) {
    return ({
      bell: 'peaking',
      lowshelf: 'lowshelf',
      highshelf: 'highshelf',
      lowcut: 'highpass',
      highcut: 'lowpass',
    })[type] || 'peaking';
  }

  function connectWidthGraph(Tone, previous, graph, widthPercent) {
    graph.widthSplit = new Tone.MidSideSplit();
    graph.widthMidGain = new Tone.Gain(1);
    graph.widthSideGain = new Tone.Gain(clamp(widthPercent, 0, 200) / 100);
    graph.widthMerge = new Tone.MidSideMerge();
    previous.connect(graph.widthSplit);
    graph.widthSplit.mid.connect(graph.widthMidGain);
    graph.widthMidGain.connect(graph.widthMerge.mid);
    graph.widthSplit.side.connect(graph.widthSideGain);
    graph.widthSideGain.connect(graph.widthMerge.side);
    return graph.widthMerge;
  }

  // A silent stereo source. Without it the graph drops to mono when the track
  // ends, which resets filters and compressors in the middle of a reverb tail.
  function holdStereo(Tone, input) {
    const raw = Tone.getContext().rawContext;
    if (!raw || typeof raw.createBufferSource !== 'function' || !input.input) return null;
    const source = raw.createBufferSource();
    source.buffer = raw.createBuffer(2, 128, raw.sampleRate);
    source.loop = true;
    Tone.connect(source, input);
    source.start(0);
    return source;
  }

  // An effect that is off is taken out of the signal path, so phones do not
  // spend CPU on it. The dry path is exact, so the sound does not change. In
  // `lean` graphs (exports) an unused effect is not even created.
  function addSection(graph, name, previous, active, create) {
    const Tone = getTone();
    const out = new Tone.Gain(1);
    const section = { previous, out, active: null, input: null };
    graph.sections[name] = section;
    graph.sectionOutputs.push(out);
    if (active || !graph.lean) {
      const nodes = create();
      section.input = nodes.input;
      nodes.output.connect(out);
    }
    setSectionActive(section, active);
    return out;
  }

  function setSectionActive(section, active) {
    const next = Boolean(active && section.input);
    if (section.active === next) return;
    if (section.active === true) section.previous.disconnect(section.input);
    if (section.active === false) section.previous.disconnect(section.out);
    section.previous.connect(next ? section.input : section.out);
    section.active = next;
  }

  function createToneEffectGraph(effectState, options) {
    const Tone = getTone();
    const state = effectState || {};
    const graph = { advancedFilters: [], sections: {}, sectionOutputs: [], lean: Boolean(options && options.lean) };
    graph.input = new Tone.Gain(1);
    graph.bypassInput = new Tone.Gain(1);
    graph.keepAlive = holdStereo(Tone, graph.input);
    const pitchOptions = pitchShiftOptions(state);
    let previous = addSection(graph, 'pitch', graph.input, pitchOptions.wet > 0, () => {
      graph.pitchShift = new Tone.PitchShift(pitchOptions);
      return { input: graph.pitchShift, output: graph.pitchShift };
    });

    graph.bass = new Tone.Filter({ type: 'lowshelf', frequency: 200, gain: clamp(state.bass, -18, 24) });
    graph.mid = new Tone.Filter({ type: 'peaking', frequency: 1000, Q: 0.8, gain: clamp(state.mid, -18, 18) });
    graph.treble = new Tone.Filter({ type: 'highshelf', frequency: 3500, gain: clamp(state.treble, -18, 18) });
    previous.chain(graph.bass, graph.mid, graph.treble);
    previous = graph.treble;

    (Array.isArray(state.advancedEq) ? state.advancedEq : []).forEach((band) => {
      if (!band || !band.enabled) return;
      const type = mapFilterType(band.type);
      const filter = new Tone.Filter({
        type,
        frequency: clamp(band.frequency, 20, 20000),
        Q: clamp(band.q, 0.1, 18),
        gain: type === 'peaking' || type === 'lowshelf' || type === 'highshelf' ? clamp(band.gain, -18, 18) : 0,
        rolloff: -24,
      });
      filter.editorBandId = band.id;
      previous.connect(filter);
      previous = filter;
      graph.advancedFilters.push(filter);
    });

    graph.cleanLimiter = Boolean(options && options.cleanLimiter);
    graph.headroom = new Tone.Gain(graph.cleanLimiter ? dbToGain(eqHeadroomDb(state)) : 1);
    previous.connect(graph.headroom);
    previous = graph.headroom;

    graph.highPass = new Tone.Filter({
      type: 'highpass',
      frequency: state.highPassEnabled ? clamp(state.highPassFrequency, 20, 4000) : 20,
      rolloff: state.highPassEnabled ? -24 : -12,
    });
    graph.lowPass = new Tone.Filter({
      type: 'lowpass',
      frequency: state.lowPassEnabled ? clamp(state.lowPassFrequency, 200, 20000) : 20000,
      rolloff: state.lowPassEnabled ? -24 : -12,
    });
    previous.chain(graph.highPass, graph.lowPass);
    previous = graph.lowPass;

    const vocalAmount = clamp(state.vocalBoost, 0, 100) / 100;
    graph.vocalLow = new Tone.Filter({ type: 'lowshelf', frequency: 160, gain: -2.5 * vocalAmount });
    graph.vocalPresence = new Tone.Filter({ type: 'peaking', frequency: 3200, Q: 0.85, gain: 5 * vocalAmount });
    previous.chain(graph.vocalLow, graph.vocalPresence);
    // A browser compressor is never neutral: it is 6 ms late and starts about
    // 8 dB down. When it is off, it stays out of the path.
    previous = addSection(graph, 'vocalCompressor', graph.vocalPresence, vocalAmount > 0, () => {
      graph.vocalCompressor = new Tone.Compressor({
        threshold: vocalAmount > 0 ? -18 - 8 * vocalAmount : 0,
        ratio: vocalAmount > 0 ? 1 + 2 * vocalAmount : 1,
        knee: 8,
        attack: 0.012,
        release: 0.16,
      });
      return { input: graph.vocalCompressor, output: graph.vocalCompressor };
    });

    previous = connectWidthGraph(Tone, previous, graph, state.stereoWidth == null ? 100 : state.stereoWidth);

    // Tone's panner mixes down to mono unless it is told to keep both channels.
    graph.pan = new Tone.Panner({ pan: clamp(state.pan, -100, 100) / 100, channelCount: 2 });
    previous.connect(graph.pan);
    previous = graph.pan;
    if (state.eightD) {
      graph.pan.pan.value = 0;
      graph.panLfo = new Tone.LFO({
        frequency: clamp(state.eightDSpeed, 0.5, 5) / (Math.PI * 2),
        min: -1,
        max: 1,
      });
      graph.panLfo.connect(graph.pan.pan);
      graph.panLfo.start(0);
    }

    previous = addSection(graph, 'distortion', previous, clamp(state.distortionMix, 0, 100) > 0, () => {
      graph.distortion = new Tone.Distortion({
        distortion: clamp(state.distortionDrive, 0, 100) / 100,
        oversample: '2x',
        wet: clamp(state.distortionMix, 0, 100) / 100,
      });
      return { input: graph.distortion, output: graph.distortion };
    });

    const echoAmount = clamp(state.echo, 0, 100) / 100;
    previous = addSection(graph, 'delay', previous, echoAmount > 0, () => {
      graph.delay = new Tone.FeedbackDelay({
        delayTime: 0.3,
        feedback: Math.min(0.55, echoAmount * 0.5),
        wet: echoAmount,
      });
      return { input: graph.delay, output: graph.delay };
    });

    const reverbAmount = clamp(state.reverb, 0, 100) / 100;
    previous = addSection(graph, 'reverb', previous, reverbAmount > 0, () => {
      graph.reverbIn = new Tone.Gain(1);
      graph.reverbDry = new Tone.Gain(Math.cos(reverbAmount * Math.PI / 2));
      graph.reverbConvolver = new Tone.Convolver({
        url: createImpulse(Tone.getContext().rawContext, reverbAmount, state.reverbDecay),
        normalize: true,
      });
      graph.reverbWet = new Tone.Gain(Math.sin(reverbAmount * Math.PI / 2) * 0.72);
      graph.reverbSum = new Tone.Gain(1);
      graph.reverbIn.connect(graph.reverbDry);
      graph.reverbDry.connect(graph.reverbSum);
      graph.reverbIn.connect(graph.reverbConvolver);
      graph.reverbConvolver.connect(graph.reverbWet);
      graph.reverbWet.connect(graph.reverbSum);
      return { input: graph.reverbIn, output: graph.reverbSum };
    });

    graph.processingGain = new Tone.Gain(dbToGain(clamp(state.gainDb, -12, 12)));
    previous.connect(graph.processingGain);
    const dynamics = addSection(graph, 'compressor', graph.processingGain, state.compressorEnabled, () => {
      graph.compressor = new Tone.Compressor({
        threshold: state.compressorEnabled ? clamp(state.compressorThreshold, -48, -3) : 0,
        ratio: state.compressorEnabled ? clamp(state.compressorRatio, 1, 20) : 1,
        knee: 8,
        attack: 0.01,
        release: 0.18,
      });
      return { input: graph.compressor, output: graph.compressor };
    });

    graph.limiterDry = new Tone.Gain(state.limiterEnabled ? 0 : 1);
    graph.limiterWet = new Tone.Gain(state.limiterEnabled ? 1 : 0);
    graph.output = new Tone.Gain(1);
    dynamics.connect(graph.limiterDry);
    graph.limiterDry.connect(graph.output);
    if (graph.cleanLimiter) {
      graph.limiter = Tone.getContext().createAudioWorkletNode('editor-limiter', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        parameterData: { ceiling: dbToGain(clamp(state.limiterThreshold, -12, -0.1)), enabled: 1 },
      });
      graph.limiterIsWorklet = true;
      dynamics.connect(graph.limiter);
      graph.limiter.connect(graph.limiterWet.input);
    } else {
      graph.limiter = new Tone.Limiter(clamp(state.limiterThreshold, -12, -0.1));
      dynamics.connect(graph.limiter);
      graph.limiter.connect(graph.limiterWet);
    }
    graph.limiterWet.connect(graph.output);
    graph.bypassInput.connect(graph.output);

    if (options && options.toDestination) graph.output.toDestination();
    return graph;
  }

  // The same chain as createToneEffectGraph, from plain Web Audio nodes, for
  // exports with our own renderer (clean-render.js). Change both together:
  // tests/clean-render.test.js checks the settings that they share.
  function createPlainEffectGraph(ctx, effectState, options) {
    const state = effectState || {};
    const input = ctx.createGain(); let last = input;
    input.channelCount = 2; input.channelCountMode = 'explicit';
    const add = (node) => { last.connect(node); last = node; return node; };
    const gain = (value) => { const node = ctx.createGain(); node.gain.value = value; return node; };
    const filter = (type, frequency, amount, q, times) => { for (let i = 0; i < (times || 1); i++) { const node = ctx.createBiquadFilter(); node.type = type; node.frequency.value = frequency; node.gain.value = amount; node.Q.value = q; add(node); } };
    const compressor = (threshold, ratio, knee, attack, release) => { const node = ctx.createDynamicsCompressor(); node.threshold.value = threshold; node.ratio.value = ratio; node.knee.value = knee; node.attack.value = attack; node.release.value = release; add(node); };
    // Dry and wet at equal power, as Tone's effects and our reverb do.
    const mix = (amount, level, node) => { const from = last; const dry = gain(Math.cos(amount * Math.PI / 2)); const wet = gain(Math.sin(amount * Math.PI / 2) * level); const out = gain(1); from.connect(dry); dry.connect(out); from.connect(node); node.connect(wet); wet.connect(out); last = out; };

    const pitch = pitchShiftOptions(state);
    if (pitch.wet > 0) add(ctx.createPitchShift(pitch.pitch, pitch.windowSize));
    filter('lowshelf', 200, clamp(state.bass, -18, 24), 1);
    filter('peaking', 1000, clamp(state.mid, -18, 18), 0.8);
    filter('highshelf', 3500, clamp(state.treble, -18, 18), 1);
    (Array.isArray(state.advancedEq) ? state.advancedEq : []).forEach((band) => {
      if (!band || !band.enabled) return;
      const type = mapFilterType(band.type);
      filter(type, clamp(band.frequency, 20, 20000), type === 'highpass' || type === 'lowpass' ? 0 : clamp(band.gain, -18, 18), clamp(band.q, 0.1, 18), 2);
    });
    const cleanLimiter = Boolean(options && options.cleanLimiter);
    if (cleanLimiter) add(gain(dbToGain(eqHeadroomDb(state))));
    filter('highpass', state.highPassEnabled ? clamp(state.highPassFrequency, 20, 4000) : 20, 0, 1, state.highPassEnabled ? 2 : 1);
    filter('lowpass', state.lowPassEnabled ? clamp(state.lowPassFrequency, 200, 20000) : 20000, 0, 1, state.lowPassEnabled ? 2 : 1);
    const vocal = clamp(state.vocalBoost, 0, 100) / 100;
    filter('lowshelf', 160, -2.5 * vocal, 1);
    filter('peaking', 3200, 5 * vocal, 0.85);
    if (vocal > 0) compressor(-18 - 8 * vocal, 1 + 2 * vocal, 8, 0.012, 0.16);

    const width = clamp(state.stereoWidth == null ? 100 : state.stereoWidth, 0, 200) / 100;
    if (width !== 1) {
      const split = ctx.createChannelSplitter(2); const merge = ctx.createChannelMerger(2); last.connect(split);
      [0, 1].forEach((from) => [0, 1].forEach((to) => { const node = gain((from === to ? 1 + width : 1 - width) / 2); split.connect(node, from); node.connect(merge, 0, to); }));
      last = merge;
    }
    const pan = ctx.createStereoPanner(); add(pan);
    if (state.eightD) { const orbit = ctx.createOscillator(); orbit.frequency.value = clamp(state.eightDSpeed, 0.5, 5) / (Math.PI * 2); orbit.connect(pan.pan); orbit.start(0); } else pan.pan.value = clamp(state.pan, -100, 100) / 100;

    const distortion = clamp(state.distortionMix, 0, 100) / 100;
    if (distortion > 0) {
      const shaper = ctx.createWaveShaper(); const amount = clamp(state.distortionDrive, 0, 100); const curve = new Float32Array(4096);
      for (let i = 0; i < 4096; i++) { const x = i / 4095 * 2 - 1; curve[i] = Math.abs(x) < 0.001 ? 0 : (3 + amount) * x * 20 * (Math.PI / 180) / (Math.PI + amount * Math.abs(x)); }
      shaper.curve = curve; shaper.oversample = '2x'; mix(distortion, 1, shaper);
    }
    const echo = clamp(state.echo, 0, 100) / 100;
    if (echo > 0) { const delay = ctx.createDelay(1); delay.delayTime.value = 0.3; const back = gain(Math.min(0.55, echo * 0.5)); delay.connect(back); back.connect(delay); mix(echo, 1, delay); }
    const reverb = clamp(state.reverb, 0, 100) / 100;
    if (reverb > 0) { const room = ctx.createConvolver(); room.buffer = createImpulse(ctx, reverb, state.reverbDecay); mix(reverb, 0.72, room); }

    add(gain(dbToGain(clamp(state.gainDb, -12, 12))));
    if (state.compressorEnabled) compressor(clamp(state.compressorThreshold, -48, -3), clamp(state.compressorRatio, 1, 20), 8, 0.01, 0.18);
    if (state.limiterEnabled) {
      const ceiling = clamp(state.limiterThreshold, -12, -0.1);
      if (cleanLimiter) add(ctx.createWorkletNode('editor-limiter', { outputChannelCount: [2], parameterData: { ceiling: dbToGain(ceiling), enabled: 1 } }));
      else compressor(ceiling, 20, 30, 0.003, 0.01);
    }
    return { input, output: last };
  }

  // Seconds the graph is late with these settings: 6 ms for each browser
  // compressor in the path, 5 ms for the Clean bass limiter.
  function graphLatency(state, cleanLimiter) {
    const compressors = (clamp(state.vocalBoost, 0, 100) > 0 ? 1 : 0) + (state.compressorEnabled ? 1 : 0) + (state.limiterEnabled && !cleanLimiter ? 1 : 0);
    return compressors * 0.006 + (cleanLimiter && state.limiterEnabled ? 0.005 : 0);
  }

  function disposeToneGraph(graph) {
    if (!graph) return;
    if (graph.keepAlive) { try { graph.keepAlive.stop(); graph.keepAlive.disconnect(); } catch (error) {} graph.keepAlive = null; }
    DISPOSABLE_KEYS.forEach((key) => {
      const value = graph[key];
      if (Array.isArray(value)) {
        value.forEach((node) => { try { node.dispose(); } catch (error) {} });
      } else if (value && typeof value.dispose === 'function') {
        try { value.dispose(); } catch (error) {}
      } else if (value && typeof value.disconnect === 'function') {
        try { value.disconnect(); } catch (error) {}
      }
    });
  }

  function updateGraphValues(graph, state) {
    if (!graph) return;
    const pitchOptions = pitchShiftOptions(state);
    graph.pitchShift.pitch = pitchOptions.pitch;
    graph.pitchShift.windowSize = pitchOptions.windowSize;
    graph.pitchShift.wet.value = pitchOptions.wet;
    graph.bass.gain.value = clamp(state.bass, -18, 24);
    graph.mid.gain.value = clamp(state.mid, -18, 18);
    graph.treble.gain.value = clamp(state.treble, -18, 18);
    graph.advancedFilters.forEach((filter) => {
      const band = (state.advancedEq || []).find((item) => item.id === filter.editorBandId);
      if (!band) return;
      filter.frequency.value = clamp(band.frequency, 20, 20000);
      filter.Q.value = clamp(band.q, 0.1, 18);
      if ('gain' in filter) filter.gain.value = clamp(band.gain, -18, 18);
    });
    graph.highPass.frequency.value = state.highPassEnabled ? clamp(state.highPassFrequency, 20, 4000) : 20;
    graph.lowPass.frequency.value = state.lowPassEnabled ? clamp(state.lowPassFrequency, 200, 20000) : 20000;
    const vocal = clamp(state.vocalBoost, 0, 100) / 100;
    graph.vocalLow.gain.value = -2.5 * vocal;
    graph.vocalPresence.gain.value = 5 * vocal;
    graph.vocalCompressor.threshold.value = vocal > 0 ? -18 - 8 * vocal : 0;
    graph.vocalCompressor.ratio.value = vocal > 0 ? 1 + 2 * vocal : 1;
    graph.widthSideGain.gain.value = clamp(state.stereoWidth, 0, 200) / 100;
    if (!state.eightD) graph.pan.pan.value = clamp(state.pan, -100, 100) / 100;
    if (graph.panLfo) {
      // 8D rotation speed: ramp so the orbit speeds up or slows down smoothly
      const frequency = clamp(state.eightDSpeed, 0.5, 5) / (Math.PI * 2);
      if (typeof graph.panLfo.frequency.rampTo === 'function') graph.panLfo.frequency.rampTo(frequency, 0.15);
      else graph.panLfo.frequency.value = frequency;
    }
    setSectionActive(graph.sections.pitch, pitchOptions.wet > 0);
    setSectionActive(graph.sections.distortion, clamp(state.distortionMix, 0, 100) > 0);
    setSectionActive(graph.sections.delay, clamp(state.echo, 0, 100) > 0);
    setSectionActive(graph.sections.reverb, clamp(state.reverb, 0, 100) > 0);
    setSectionActive(graph.sections.vocalCompressor, vocal > 0);
    setSectionActive(graph.sections.compressor, Boolean(state.compressorEnabled));
    graph.distortion.distortion = clamp(state.distortionDrive, 0, 100) / 100;
    graph.distortion.wet.value = clamp(state.distortionMix, 0, 100) / 100;
    const echo = clamp(state.echo, 0, 100) / 100;
    graph.delay.wet.value = echo;
    graph.delay.feedback.value = Math.min(0.55, echo * 0.5);
    const reverb = clamp(state.reverb, 0, 100) / 100;
    graph.reverbDry.gain.value = Math.cos(reverb * Math.PI / 2);
    graph.reverbWet.gain.value = Math.sin(reverb * Math.PI / 2) * 0.72;
    graph.processingGain.gain.value = dbToGain(clamp(state.gainDb, -12, 12));
    graph.compressor.threshold.value = state.compressorEnabled ? clamp(state.compressorThreshold, -48, -3) : 0;
    graph.compressor.ratio.value = state.compressorEnabled ? clamp(state.compressorRatio, 1, 20) : 1;
    if (graph.headroom) graph.headroom.gain.value = graph.cleanLimiter ? dbToGain(eqHeadroomDb(state)) : 1;
    if (graph.limiterIsWorklet) {
      const ceiling = graph.limiter.parameters && graph.limiter.parameters.get('ceiling');
      if (ceiling) ceiling.value = dbToGain(clamp(state.limiterThreshold, -12, -0.1));
    } else {
      graph.limiter.threshold.value = clamp(state.limiterThreshold, -12, -0.1);
    }
    graph.limiterDry.gain.value = state.limiterEnabled ? 0 : 1;
    graph.limiterWet.gain.value = state.limiterEnabled ? 1 : 0;
  }

  class AudioEngine {
    constructor(options) {
      this.options = options || {};
      this.originalBuffer = null;
      this.workingBuffer = null;
      this.effectState = null;
      this.compareMode = 'modified';
      this.graph = null;
      this.source = null;
      this.sourceKind = '';
      this.playRequestId = 0;
      this.analyser = null;
      this.monitorGain = null;
      this.meterTimer = null;
      this.iosAudio = null;
      this.iosAudioUrl = '';
      this.lastPrimeAt = 0;
      this.playing = false;
      this.startedAt = 0;
      this.startedOffset = 0;
      this.speedAtStart = 1;
      this.loopRegion = null;
      this.cleanLimiter = false;
      this.cleanLimiterActive = false;
    }

    async setCleanLimiter(enabled) {
      this.cleanLimiter = Boolean(enabled);
      await this.rebuildGraph();
      return this.cleanLimiterActive;
    }

    loopBounds() {
      const buffer = this.sourceBuffer();
      if (!this.loopRegion || !buffer) return null;
      const start = clamp(this.loopRegion.start, 0, buffer.duration);
      const end = clamp(this.loopRegion.end, 0, buffer.duration);
      return end - start > 0.02 ? { start, end } : null;
    }

    setLoop(region) {
      const wasPlaying = this.playing;
      const offset = this.currentOffset();
      this.loopRegion = region && Number.isFinite(region.start) && Number.isFinite(region.end)
        ? { start: Math.min(region.start, region.end), end: Math.max(region.start, region.end) }
        : null;
      if (wasPlaying) return this.play(offset);
      return Promise.resolve(false);
    }

    get context() {
      const Tone = getTone();
      let context = Tone.getContext();
      if (context.rawContext.state === 'closed') {
        const AudioContextClass = root.AudioContext || root.webkitAudioContext;
        if (!AudioContextClass) throw new Error('This browser does not support Web Audio.');
        this.disposeGraph();
        let rawContext;
        try {
          rawContext = new AudioContextClass({ latencyHint: 'interactive' });
        } catch (error) {
          rawContext = new AudioContextClass();
        }
        Tone.setContext(rawContext);
        context = Tone.getContext();
      }
      return context;
    }

    primeFromGesture() {
      const now = Date.now();
      if (now - this.lastPrimeAt < 100) return;
      // Already unlocked: repeating this on every tap only costs memory and battery.
      if (this.primed && this.graphContextRunning()) return;
      this.lastPrimeAt = now;
      if (isIOSDevice()) {
        if (!this.iosAudio) {
          this.iosAudioUrl = createSilentWavUrl();
          this.iosAudio = new Audio();
          this.iosAudio.preload = 'auto';
          this.iosAudio.setAttribute('playsinline', '');
          this.iosAudio.src = this.iosAudioUrl;
        }
        try {
          this.iosAudio.currentTime = 0;
          const promise = this.iosAudio.play();
          if (promise) promise.catch(() => {});
        } catch (error) {}
      }
      try {
        const rawContext = this.context.rawContext;
        const resume = rawContext.resume();
        if (resume) resume.catch(() => {});
        const source = rawContext.createBufferSource();
        source.buffer = rawContext.createBuffer(1, 1, rawContext.sampleRate);
        source.connect(rawContext.destination);
        source.onended = () => { try { source.disconnect(); } catch (error) {} };
        source.start();
        this.primed = true;
      } catch (error) {}
    }

    graphContextRunning() {
      try { return getTone().getContext().rawContext.state === 'running'; } catch (error) { return false; }
    }

    async ensureRunning() {
      const Tone = getTone();
      const rawContext = this.context.rawContext;
      const attempts = [];
      try { attempts.push(Promise.resolve(Tone.start())); } catch (error) {}
      try { attempts.push(Promise.resolve(rawContext.resume())); } catch (error) {}
      await Promise.race([
        Promise.all(attempts.map((attempt) => attempt.catch(() => undefined))),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Audio startup timed out. Tap Play again.')), 5000)),
      ]);
      if (rawContext.state !== 'running') {
        throw new Error('Audio output is blocked. Tap Play again and check Safari sound settings.');
      }
      return rawContext;
    }

    setBuffers(originalBuffer, workingBuffer) {
      this.stop();
      this.originalBuffer = originalBuffer;
      this.workingBuffer = workingBuffer;
      this.disposeSource();
    }

    setWorkingBuffer(buffer) {
      this.stop();
      this.workingBuffer = buffer;
      this.disposeSource();
    }

    setEffectState(state) {
      const wasPlaying = this.playing;
      const offsetBeforeChange = wasPlaying ? this.currentOffset() : this.startedOffset;
      this.effectState = state;
      updateGraphValues(this.graph, state);
      if (this.source) {
        const playbackRate = this.sourceSpeed();
        this.source.playbackRate = playbackRate;
        if (wasPlaying && Math.abs(this.speedAtStart - playbackRate) > 0.0001) {
          this.startedOffset = offsetBeforeChange;
          this.startedAt = getTone().now();
          this.speedAtStart = playbackRate;
        }
      }
      if (this.monitorGain) this.monitorGain.gain.value = clamp(state.volume, 0, 150) / 100;
    }

    updateTransportEffectState(state) {
      this.setEffectState(state);
      return false;
    }

    setCompareMode(mode) {
      this.compareMode = mode === 'original' ? 'original' : 'modified';
    }

    sourceBuffer() {
      return this.compareMode === 'original' ? this.originalBuffer : this.workingBuffer;
    }

    sourceSpeed() {
      return playbackRateForState(this.effectState, this.compareMode);
    }

    currentOffset() {
      if (!this.playing) return this.startedOffset;
      const Tone = getTone();
      const elapsed = Math.max(0, Tone.now() - this.startedAt) * this.speedAtStart;
      const buffer = this.sourceBuffer();
      const position = this.startedOffset + elapsed;
      const loop = this.loopBounds();
      if (loop && this.startedOffset < loop.end && position >= loop.end) {
        return loop.start + ((position - loop.end) % (loop.end - loop.start));
      }
      return Math.min(position, buffer ? buffer.duration : 0);
    }

    async ensureGraph() {
      if (this.graph) return;
      const ready = this.cleanLimiter ? await loadLimiterModule(this.context) : false;
      if (this.graph) return;
      const rawContext = this.context.rawContext;
      this.settledAt = rawContext.currentTime + 0.15;
      this.cleanLimiterActive = Boolean(this.cleanLimiter && ready);
      this.graph = createToneEffectGraph(this.effectState || {}, { toDestination: false, cleanLimiter: this.cleanLimiterActive });
      this.analyser = rawContext.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.75;
      this.monitorGain = rawContext.createGain();
      this.monitorGain.gain.value = clamp(this.effectState && this.effectState.volume, 0, 150) / 100;
      this.graph.output.connect(this.analyser);
      this.analyser.connect(this.monitorGain);
      this.monitorGain.connect(rawContext.destination);
    }

    async rebuildGraph() {
      const wasPlaying = this.playing;
      const offset = this.currentOffset();
      this.stop(false);
      this.disposeGraph();
      await this.ensureGraph();
      if (wasPlaying) await this.play(offset);
    }

    createSource() {
      const Tone = getTone();
      const buffer = this.sourceBuffer();
      if (!buffer) throw new Error('Load an audio file first.');
      this.disposeSource();
      this.source = new Tone.Player(buffer);
      this.source.playbackRate = this.sourceSpeed();
      const loop = this.loopBounds();
      if (loop) {
        this.source.loop = true;
        this.source.loopStart = loop.start;
        this.source.loopEnd = loop.end;
      }
      this.sourceKind = 'single';
      this.source.connect(this.compareMode === 'original' ? this.graph.bypassInput : this.graph.input);
    }

    async play(offset) {
      const requestId = ++this.playRequestId;
      await this.ensureRunning();
      if (requestId !== this.playRequestId) return false;
      await this.ensureGraph();
      if (requestId !== this.playRequestId) return false;
      const buffer = this.sourceBuffer();
      if (!buffer) throw new Error('Load an audio file first.');
      const maxOffset = Math.max(0, buffer.duration - 1 / buffer.sampleRate);
      let safeOffset = clamp(offset, 0, maxOffset);
      const loop = this.loopBounds();
      if (loop && (safeOffset < loop.start || safeOffset >= loop.end - 0.005)) safeOffset = loop.start;
      this.createSource();
      const Tone = getTone();
      // A new graph gets a moment of silence first, so its limiter is at rest.
      this.startedAt = Math.max(Tone.now() + 0.01, this.settledAt || 0);
      this.startedOffset = safeOffset;
      this.speedAtStart = this.sourceSpeed();
      this.source.start(this.startedAt, safeOffset);
      this.playing = true;
      this.startMeter();
      return true;
    }

    pause() {
      if (!this.playing) return this.startedOffset;
      const offset = this.currentOffset();
      this.stop(false);
      this.startedOffset = offset;
      return offset;
    }

    stop(resetOffset) {
      this.playRequestId += 1;
      if (this.source) {
        try { this.source.stop(); } catch (error) {}
      }
      this.playing = false;
      this.disposeSource();
      this.stopMeter();
      if (resetOffset !== false) this.startedOffset = 0;
      return this.startedOffset;
    }

    disposeSource() {
      if (!this.source) return;
      try { this.source.disconnect(); } catch (error) {}
      try { this.source.dispose(); } catch (error) {}
      this.source = null;
      this.sourceKind = '';
    }

    startMeter() {
      this.stopMeter();
      if (!this.analyser || typeof this.options.onMeter !== 'function') return;
      const data = new Float32Array(this.analyser.fftSize);
      this.meterTimer = setInterval(() => {
        if (!this.analyser || (root.document && root.document.hidden)) return;
        this.analyser.getFloatTimeDomainData(data);
        let peak = 0;
        let sum = 0;
        for (let index = 0; index < data.length; index++) {
          const absolute = Math.abs(data[index]);
          peak = Math.max(peak, absolute);
          sum += data[index] * data[index];
        }
        const rms = Math.sqrt(sum / data.length);
        this.options.onMeter({
          peak,
          rms,
          peakDb: 20 * Math.log10(Math.max(peak, 1e-8)),
          rmsDb: 20 * Math.log10(Math.max(rms, 1e-8)),
          clipping: peak >= 0.999,
        });
      }, 80);
    }

    stopMeter() {
      if (this.meterTimer) clearInterval(this.meterTimer);
      this.meterTimer = null;
    }

    disposeGraph() {
      this.stop(false);
      if (this.graph) disposeToneGraph(this.graph);
      this.graph = null;
      try { if (this.analyser) this.analyser.disconnect(); } catch (error) {}
      try { if (this.monitorGain) this.monitorGain.disconnect(); } catch (error) {}
      this.analyser = null;
      this.monitorGain = null;
    }

    dispose() {
      this.disposeGraph();
      if (this.iosAudioUrl) URL.revokeObjectURL(this.iosAudioUrl);
      this.iosAudio = null;
      this.iosAudioUrl = '';
    }
  }

  return {
    AudioEngine,
    LIMITER_MODULE_URL,
    createImpulse,
    createToneEffectGraph,
    createPlainEffectGraph,
    disposeToneGraph,
    graphLatency,
    eqHeadroomDb,
    loadLimiterModule,
    playbackRateForState,
    pitchShiftOptions,
    isIOSDevice,
    mapFilterType,
    setSectionActive,
    updateGraphValues,
  };
});

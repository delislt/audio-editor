'use strict';

// Plays and renders a Studio project. `Mix` builds the whole console (clips,
// tracks, buses, master) in any audio context, so what you hear and what gets
// exported come from the same code. `Engine` drives one Mix live: transport,
// loop, metronome, meters and recording.
(function (root) {
  const M = root.StudioModel;
  const FX = root.StudioFx;
  const Assets = root.StudioAssets;
  const { RATE } = M;
  const base = document.currentScript.src;
  const WORKLETS = [new URL('worklets.js?v=20261230-38', base).href];
  const faderGain = (db) => M.dbToGain(db);

  async function loadWorklets(ctx) {
    if (ctx.addModules) { await ctx.addModules([...WORKLETS, root.AudioEditorEngine.LIMITER_MODULE_URL]); return true; }
    if (!ctx.audioWorklet || !root.AudioWorkletNode) return false;
    try { await Promise.all([...WORKLETS, root.AudioEditorEngine.LIMITER_MODULE_URL].map((url) => ctx.audioWorklet.addModule(url))); return true; } catch (error) { return false; }
  }

  const frozenClip = (track, asset) => ({ id: `frozen-${track.id}`, assetId: track.frozen.assetId, start: 0, offset: 0, length: asset.frames, gain: 0, fadeIn: 0, fadeOut: 0, speed: 1, pitch: 0, fineTune: 0, stretch: 1, reverse: false, muted: false, fx: [] });

  class Mix {
    // options: { assets, worklets, live, only (Set of track ids), clips (Set of
    // clip ids), master, preFader, seconds, onMeter(id, data), meterRate }
    constructor(ctx, project, options) {
      this.ctx = ctx; this.options = options; this.strips = new Map(); this.voices = new Set(); this.nodes = [];
      this.env = { worklets: options.worklets, impulse: root.AudioEditorEngine.createImpulse, seconds: options.seconds || 0 };
      this.build(project);
    }

    clipsOf(track) {
      const { clips, only } = this.options;
      if (only && !only.has(track.id)) return [];
      if (track.frozen) { const asset = this.project.assets[track.frozen.assetId]; return asset ? [frozenClip(track, asset)] : []; }
      return clips ? track.clips.filter((clip) => clips.has(clip.id)) : track.clips;
    }

    gain(value, stereo) {
      const node = this.ctx.createGain(); node.gain.value = value;
      if (stereo) { node.channelCount = 2; node.channelCountMode = 'explicit'; }
      this.nodes.push(node); return node;
    }

    meter(id, loudness) {
      if (!this.options.live || !this.env.worklets) return null;
      const node = new root.AudioWorkletNode(this.ctx, 'studio-meter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', processorOptions: { loudness, rate: this.options.meterRate } });
      node.port.onmessage = ({ data }) => this.options.onMeter(id, data);
      return node;
    }

    strip(item) {
      const { preFader } = this.options;
      const fx = FX.build(this.ctx, item.frozen ? [] : item.fx, this.env);
      const strip = { id: item.id, input: this.gain(1, true), fx, drawn: this.gain(1), fader: this.gain(1), pan: this.ctx.createStereoPanner(), mute: this.gain(1), out: null };
      strip.input.connect(fx.input);
      fx.output.connect(strip.drawn);
      strip.drawn.connect(strip.fader).connect(strip.pan).connect(strip.mute);
      strip.meter = item.id === 'master' ? null : this.meter(item.id, false);
      strip.out = strip.meter ? strip.mute.connect(strip.meter) : strip.mute;
      if (preFader && item.id !== 'master') strip.raw = fx.output;
      this.strips.set(item.id, strip);
      return strip;
    }

    // Some effects answer a few milliseconds late. Every path into a bus or the
    // master waits for the slowest one, so tracks stay in time.
    build(project) {
      this.project = project;
      const { ctx } = this;
      const master = this.options.master === false ? null : project.master;
      const console_ = this.strip(master || { id: 'master', fx: [], volume: 0 });
      const arrives = {};
      const feeds = { master: [] };
      project.tracks.forEach((track) => { this.strip(track); if (track.type === 'bus') feeds[track.id] = []; });
      project.tracks.filter((track) => track.type !== 'bus').forEach((track) => {
        const strip = this.strips.get(track.id);
        strip.clipLatency = track.frozen ? 0 : track.clips.reduce((most, clip) => Math.max(most, this.latencyOf(clip.fx)), 0);
        arrives[track.id] = strip.clipLatency + strip.fx.latency;
        (feeds[track.output] || feeds.master).push({ strip, at: arrives[track.id] });
        strip.sends = track.sends.filter((send) => feeds[send.to]).map((send) => {
          const node = this.gain(faderGain(send.level)); strip.out.connect(node);
          feeds[send.to].push({ strip: { out: node }, at: arrives[track.id] });
          return { to: send.to, node };
        });
      });
      const join = (list, input) => {
        const latest = list.reduce((most, { at }) => Math.max(most, at), 0);
        list.forEach(({ strip, at }) => {
          const from = strip.raw && input === console_.input ? strip.raw : strip.out;
          if (latest - at < 1e-6) { from.connect(input); return; }
          const wait = FX.delayOf(ctx, 1, latest - at); this.nodes.push(wait); from.connect(wait).connect(input);
        });
        return latest;
      };
      project.tracks.filter((track) => track.type === 'bus').forEach((track) => {
        const strip = this.strips.get(track.id);
        arrives[track.id] = join(feeds[track.id], strip.input) + strip.fx.latency;
        feeds.master.push({ strip, at: arrives[track.id] });
      });
      this.latency = join(feeds.master, console_.input) + console_.fx.latency;
      this.output = console_.out;
      if (master && master.limiter.enabled) {
        this.limiter = FX.build(ctx, [{ id: 'limiter', type: 'limiter', enabled: true, params: { ceiling: master.limiter.ceiling } }], this.env);
        this.output.connect(this.limiter.input); this.output = this.limiter.output; this.latency += this.limiter.latency;
      }
      console_.meter = this.meter('master', true);
      if (console_.meter) this.output = this.output.connect(console_.meter);
      console_.out = this.output;
      this.shape = Mix.shape(project);
      this.update(project, true);
    }

    latencyOf(list) { return this.env.worklets ? FX.latency(list) : FX.latency(list.filter((fx) => FX.EFFECTS[fx.type] && !FX.EFFECTS[fx.type].worklet)); }

    // What decides which nodes exist. When this changes, the mix is rebuilt.
    static shape(project) {
      const lanes = (item) => Object.entries(item.automation || {}).filter(([, lane]) => lane.on && lane.points.length).map(([key]) => key).join();
      return JSON.stringify([project.tracks.map((track) => [track.id, track.type, track.output, track.sends.map((send) => send.to), FX.shape(track.fx), track.frozen, lanes(track), Math.round(1e4 * (track.frozen ? 0 : track.clips.reduce((most, clip) => Math.max(most, FX.latency(clip.fx)), 0)))]), FX.shape(project.master.fx), lanes(project.master), project.master.limiter.enabled]);
    }

    // What decides when and how clips are played. Values that can change live
    // (gain, effect settings) are left out.
    static score(track) { return JSON.stringify([track.frozen, track.clips.map((clip) => [clip.id, clip.assetId, clip.start, clip.offset, clip.length, clip.fadeIn, clip.fadeOut, clip.fadeInCurve, clip.fadeOutCurve, clip.speed, clip.stretch, clip.reverse, clip.muted, FX.shape(clip.fx), Boolean(clip.sides), clip.envelope || 0])]); }

    // New values for nodes that already exist.
    update(project, now) {
      this.project = project;
      const { ctx } = this;
      const set = (param, value) => { if (now) { param.cancelScheduledValues(0); param.value = value; } else FX.glide(param, value, ctx); };
      const audible = this.options.only ? null : M.audible(project);
      project.tracks.forEach((track) => {
        const strip = this.strips.get(track.id);
        if (!strip) return;
        set(strip.input.gain, faderGain(track.gain));
        set(strip.fader.gain, faderGain(track.volume));
        if (!this.lane(track, 'pan')) set(strip.pan.pan, track.pan / 100);
        if (!this.lane(track, 'volume')) set(strip.drawn.gain, 1);
        set(strip.mute.gain, !audible || audible[track.id] ? 1 : 0);
        if (!now) strip.fx.set(track.fx);
        (strip.sends || []).forEach(({ to, node }) => { const send = track.sends.find((item) => item.to === to); if (send) set(node.gain, faderGain(send.level)); });
      });
      if (this.options.master !== false) {
        const strip = this.strips.get('master');
        set(strip.fader.gain, faderGain(project.master.volume));
        if (!this.lane(project.master, 'volume')) set(strip.drawn.gain, 1);
        if (!now) strip.fx.set(project.master.fx);
        if (this.limiter && !now) this.limiter.set([{ id: 'limiter', params: { ceiling: project.master.limiter.ceiling } }]);
      }
      this.voices.forEach((voice) => {
        const found = M.find(project, voice.clip.id);
        if (!found) return;
        FX.glide(voice.level.gain, M.dbToGain(found.clip.gain), ctx);
        voice.fx.set(found.clip.fx);
        if (voice.sides) M.matrix(found.clip).forEach((row, out) => row.forEach((value, from) => FX.glide(voice.sides[out][from].gain, value, ctx)));
      });
    }

    // An analyser for the Analysis panel, made the first time it is asked for.
    scope(id) {
      const strip = this.strips.get(id);
      if (!strip) return null;
      if (!strip.scope) {
        const { ctx } = this;
        strip.scope = ctx.createAnalyser(); strip.scope.fftSize = 4096; strip.scope.smoothingTimeConstant = 0.7;
        strip.split = ctx.createChannelSplitter(2); strip.sides = [0, 1].map((c) => { const side = ctx.createAnalyser(); side.fftSize = 2048; strip.split.connect(side, c); return side; });
        // Browsers only run what reaches the speakers, so it does, silently.
        strip.scopeEnd = this.gain(0); strip.out.connect(strip.scope).connect(strip.scopeEnd); strip.out.connect(strip.split); strip.sides.forEach((side) => side.connect(strip.scopeEnd)); strip.scopeEnd.connect(ctx.destination);
      }
      return strip;
    }

    lane(item, key) { const lane = item.automation && item.automation[key]; return lane && lane.on && lane.points.length ? lane : null; }

    // Every automated control: [lane, AudioParams, value -> param, log].
    automated() {
      const list = [];
      const add = (item, strip) => Object.keys(item.automation || {}).forEach((key) => {
        const lane = this.lane(item, key);
        if (!lane || !strip) return;
        // Volume lines are in dB and add to the fader.
        if (key === 'volume') { if (!this.options.preFader) list.push([lane, [strip.drawn.gain], (v) => Math.pow(10, v / 20), true]); return; }
        if (key === 'pan') { list.push([lane, [strip.pan.pan], (v) => v / 100, false]); return; }
        const [, id, name] = key.split(':');
        const unit = strip.fx.find(id);
        const target = unit && unit.automate && unit.automate[name];
        if (!target) return;
        list.push([lane, target.params, target.map, target.exp]);
      });
      this.project.tracks.forEach((track) => { if (!track.frozen) add(track, this.strips.get(track.id)); else add({ automation: { volume: track.automation.volume, pan: track.automation.pan }, fx: [] }, this.strips.get(track.id)); });
      if (this.options.master !== false) add(this.project.master, this.strips.get('master'));
      return list;
    }

    // Draws every automation line onto its control, from `from` to `to`.
    drawAutomation(from, to, when) {
      this.automated().forEach(([lane, params, map, log]) => {
        const points = lane.points;
        const value = (t) => { const v = M.automationAt(points, t); return map(v); };
        const between = (t) => {
          if (!log) return value(t);
          const next = points.findIndex((point) => point.t >= t);
          if (next <= 0) return value(t);
          const a = points[next - 1]; const b = points[next]; const x = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
          return map(a.v) * Math.pow(map(b.v) / map(a.v), x);
        };
        params.forEach((param) => {
          param.cancelScheduledValues(when);
          param.setValueAtTime(between(from), when);
          points.forEach((point) => {
            if (point.t <= from || point.t > to) return;
            const at = when + (point.t - from) / RATE;
            if (log) param.exponentialRampToValueAtTime(map(point.v), at); else param.linearRampToValueAtTime(map(point.v), at);
          });
          const last = points[points.length - 1];
          if (Number.isFinite(to) && last.t > to) { const at = when + (to - from) / RATE; if (log) param.exponentialRampToValueAtTime(between(to), at); else param.linearRampToValueAtTime(between(to), at); }
        });
      });
    }

    // Plays the part of a clip between two timeline frames, starting at `when`.
    startClip(track, clip, from, to, when) {
      if (clip.muted) return null;
      const { assets } = this.options; const { ctx } = this;
      // While the fine version of a new pitch is being made, the quick shifter
      // stands in for it, so a clip never goes quiet.
      let sound = assets.playable(clip); let shift = null;
      if (!sound && this.options.live && this.env.worklets) { sound = assets.nearly(clip); if (sound) { const { build, latency } = FX.EFFECTS.pitch; shift = build(ctx, { semitones: sound.missing }); when = Math.max(ctx.currentTime, when - latency); } }
      if (!sound) return null;
      const strip = this.strips.get(track.id);
      const length = (to - from) / RATE;
      const into = from - clip.start;
      const source = ctx.createBufferSource(); source.buffer = sound.buffer; source.playbackRate.value = sound.rate;
      const shape = ctx.createGain(); shape.channelCount = 2; shape.channelCountMode = 'explicit';
      const level = ctx.createGain(); level.gain.value = M.dbToGain(clip.gain);
      const fx = FX.build(ctx, clip.fx, { ...this.env, seconds: from / RATE });
      fx.restart(when, from / RATE);
      let line = null; if (clip.envelope) { line = ctx.createGain(); this.drawEnvelope(line.gain, clip, into, into + (to - from), when); }
      if (line) source.connect(line).connect(shape); else source.connect(shape); if (shift) shape.connect(shift.input); (shift ? shift.output : shape).connect(level);
      const sides = clip.sides ? this.route(level, clip, fx.input) : null; if (!sides) level.connect(fx.input);
      const wait = strip.clipLatency - fx.latency;
      let last = fx.output; let delay = null;
      if (wait > 1e-6) { delay = FX.delayOf(ctx, 1, wait); last = last.connect(delay); }
      last.connect(strip.input);
      this.drawFades(shape.gain, clip, into, into + (to - from), when);
      // Half a sample short: a length that lands a hair after its last sample
      // plays one more, on top of the next clip, and a cut would click.
      source.start(when, sound.offset + into / RATE * sound.rate, Math.max(0.5, to - from - 0.5) / RATE * sound.rate);
      const voice = { clip, trackId: track.id, source, level, shape, sides, shift, semitones: assets.semitones(clip), base: shift ? assets.semitones(clip) - sound.missing : 0, made: shift ? sound.stretch : clip.stretch, pace: shift ? sound.stretch / clip.stretch : 1, fx, delay, from: when, until: when + length, tail: FX.tail(clip.fx) + 0.2 };
      this.voices.add(voice);
      return voice;
    }

    // The volume line. Straight in dB, as it is drawn.
    drawEnvelope(param, clip, from, to, when) {
      const level = (t) => Math.pow(10, M.envelopeAt(clip, t) / 20); const at = (t) => when + (t - from) / RATE;
      param.setValueAtTime(level(from), when);
      clip.envelope.forEach((point) => { if (point.t > from && point.t < to) param.exponentialRampToValueAtTime(level(point.t), at(point.t)); });
      param.exponentialRampToValueAtTime(level(to), at(to));
    }

    // Which channel goes to which side, and how loud.
    route(from, clip, to) {
      const { ctx } = this; const wide = ctx.createGain(); wide.channelCount = 2; wide.channelCountMode = 'explicit';
      const split = ctx.createChannelSplitter(2); const merge = ctx.createChannelMerger(2); from.connect(wide).connect(split); merge.connect(to);
      return M.matrix(clip).map((row, out) => row.map((value, channel) => { const node = ctx.createGain(); node.gain.value = value; split.connect(node, channel); node.connect(merge, 0, out); return node; }));
    }

    drawFades(param, clip, from, to, when) {
      const part = (start, end, gainAt) => {
        const a = Math.max(from, start); const b = Math.min(to, end);
        if (b - a < 2) return;
        const steps = Math.max(2, Math.min(256, Math.ceil((b - a) / 96)));
        const curve = new Float32Array(steps + 1);
        for (let i = 0; i <= steps; i++) curve[i] = gainAt(a + (b - a) * i / steps);
        // A hair shorter, so two curves can never touch.
        try { param.setValueCurveAtTime(curve, when + (a - from) / RATE, (b - a) / RATE - 1e-5); param.setValueAtTime(curve[steps], when + (b - from) / RATE); } catch (error) {}
      };
      if (clip.fadeIn > 1) part(0, clip.fadeIn, (at) => M.fadeGain(clip.fadeInCurve, at / clip.fadeIn));
      if (clip.fadeOut > 1) part(clip.length - clip.fadeOut, clip.length, (at) => M.fadeGain(clip.fadeOutCurve, (clip.length - at) / clip.fadeOut));
    }

    end(voice) {
      this.voices.delete(voice);
      try { voice.source.disconnect(); } catch (error) {}
      voice.shape.disconnect(); voice.level.disconnect(); voice.fx.dispose(); if (voice.shift) { voice.shift.dispose(); voice.shift.output.disconnect(); } if (voice.delay) voice.delay.disconnect();
    }

    // Ends the clips of some tracks (or all) with a short fade. Echo and reverb
    // ring out by themselves.
    silence(trackIds, clipIds) {
      const now = this.ctx.currentTime;
      this.voices.forEach((voice) => {
        if (trackIds && !trackIds.includes(voice.trackId)) return;
        if (clipIds && !clipIds.has(voice.clip.id)) return;
        if (voice.stopped) return;
        voice.stopped = true;
        voice.level.gain.cancelScheduledValues(now); voice.level.gain.setTargetAtTime(0, now, 0.003);
        try { voice.source.stop(now + 0.02); } catch (error) {}
        voice.until = Math.min(voice.until, now + 0.02);
      });
    }

    sweep() { const now = this.ctx.currentTime; this.voices.forEach((voice) => { if (now > voice.until + voice.tail) this.end(voice); }); }

    dispose() {
      this.voices.forEach((voice) => this.end(voice));
      this.strips.forEach((strip) => {
        strip.fx.dispose();
        if (strip.meter) { strip.meter.port.onmessage = null; strip.meter.port.postMessage('stop'); strip.meter.disconnect(); }
        strip.pan.disconnect(); if (strip.scope) { strip.scope.disconnect(); strip.scopeEnd.disconnect(); }
      });
      if (this.limiter) this.limiter.dispose();
      this.nodes.forEach((node) => node.disconnect());
      try { this.output.disconnect(); } catch (error) {}
      this.strips.clear();
    }
  }

  // ---------------- Rendering ----------------
  const cancelled = () => Object.assign(new Error('Export cancelled.'), { cancelled: true });

  // Longest time effects can keep sounding after the last clip.
  function tailOf(project, options) {
    const clips = [];
    M.eachClip(project, (clip, track) => { if (!track.frozen && (!options.only || options.only.has(track.id))) clips.push(FX.tail(clip.fx) + (options.preFader ? 0 : 0)); });
    const tracks = project.tracks.filter((track) => !options.only || options.only.has(track.id) || track.type === 'bus').map((track) => (track.frozen ? 0 : FX.tail(track.fx)));
    return Math.min(30, Math.max(0, ...clips) + Math.max(0, ...tracks) + (options.master === false ? 0 : FX.tail(project.master.fx)));
  }

  // options: { assets, from, to, tail, only, clips, master, preFader, sampleRate, onProgress, signal }
  // Resolves to a stereo AudioBuffer that starts exactly at `from`.
  async function render(project, options) {
    const report = options.onProgress || (() => {});
    const check = () => { if (options.signal && options.signal.aborted) throw cancelled(); };
    const from = Math.round(options.from || 0);
    const to = Math.round(options.to === undefined ? M.projectEnd(project) : options.to);
    if (to - from < 1) throw new Error('There is no audio to export.');
    await options.assets.prepareAll(project, (value) => report(value * 0.2));
    check();
    const extra = options.tail === false ? 0 : tailOf(project, options);
    const probe = Math.ceil((to - from) + extra * RATE);
    // Safari adds noise to what it renders, so there we do it ourselves.
    const Clean = root.AudioEditorCleanRender; const own = Clean && await Clean.needed();
    const ctx = new (own ? Clean.Context : root.OfflineAudioContext)(2, probe + Math.round(RATE * 0.25), RATE);
    const worklets = await loadWorklets(ctx);
    const mix = new Mix(ctx, project, { ...options, live: false, worklets, seconds: from / RATE });
    let mixed;
    let abort;
    let timer = 0;
    try {
      mix.strips.forEach((strip) => strip.fx.restart(0, from / RATE));
      mix.drawAutomation(from, to, 0);
      project.tracks.forEach((track) => mix.clipsOf(track).forEach((clip) => {
        const a = Math.max(from, clip.start); const b = Math.min(to, M.clipEnd(clip));
        if (b > a) mix.startClip(track, clip, a, b, (a - from) / RATE);
      }));
      mix.output.connect(ctx.destination);
      timer = setInterval(() => report(0.2 + 0.75 * Math.min(1, ctx.currentTime * RATE / ctx.length)), 250);
      // A render cannot be stopped, but taking its nodes away makes the rest
      // silence, which is over at once.
      const stop = new Promise((resolve, reject) => { abort = () => reject(cancelled()); if (options.signal) options.signal.addEventListener('abort', abort); });
      mixed = await Promise.race([ctx.startRendering(), stop]);
    } finally {
      clearInterval(timer);
      if (options.signal) options.signal.removeEventListener('abort', abort);
      if (own) ctx.stop();
      mix.dispose();
    }
    // Drop the wait of slow effects at the start and the silence at the end.
    const skip = Math.round(mix.latency * RATE);
    const channels = [0, 1].map((c) => mixed.getChannelData(c).subarray(skip, skip + probe));
    let end = to - from;
    for (let i = probe - 1; i >= end; i--) if (Math.abs(channels[0][i]) > 3e-5 || Math.abs(channels[1][i]) > 3e-5) { end = i + 1; break; }
    let sampleRate = RATE;
    let data = channels.map((channel) => channel.subarray(0, end));
    if (options.sampleRate && options.sampleRate !== RATE) {
      sampleRate = options.sampleRate;
      const length = Math.round(end * sampleRate / RATE);
      const pieces = data.map((channel) => channel.slice());
      data = (await options.assets.workshop.run('resample', { channels: pieces, ratio: sampleRate / RATE, length }, pieces.map((piece) => piece.buffer))).channels;
      check();
    }
    const result = new root.AudioBuffer({ length: data[0].length, numberOfChannels: 2, sampleRate });
    data.forEach((channel, c) => result.copyToChannel(channel, c));
    report(1);
    return result;
  }

  // ---------------- Live ----------------
  class Engine {
    // options: { assets, onMeter(id, data), onState(), onClip, lite() }
    constructor(options) {
      this.options = options; this.assets = options.assets; this.playing = false; this.start = 0; this.segments = []; this.volume = 1; this.metronome = false; this.timer = 0; this.recording = null; this.tunes = new Map();
    }

    // 48 kHz whenever the browser allows it, so clips play sample for sample.
    async open() {
      if (this.ctx && this.ctx.state !== 'closed') return this.ctx;
      const Context = root.AudioContext || root.webkitAudioContext;
      if (!Context) throw new Error('This browser does not support Web Audio.');
      try { this.ctx = new Context({ sampleRate: RATE, latencyHint: 'interactive' }); } catch (error) { this.ctx = new Context(); }
      this.monitor = this.ctx.createGain(); this.monitor.gain.value = this.volume; this.monitor.connect(this.ctx.destination);
      this.worklets = await loadWorklets(this.ctx);
      return this.ctx;
    }

    async wake() {
      await this.open();
      if (this.ctx.state !== 'running') await Promise.race([this.ctx.resume(), new Promise((_, reject) => setTimeout(() => reject(new Error('Audio startup timed out. Tap Play again.')), 5000))]);
    }

    rest() { if (this.ctx && this.ctx.state === 'running' && !this.playing) this.ctx.suspend().catch(() => {}); }
    setVolume(value) { this.volume = value; if (this.monitor) FX.glide(this.monitor.gain, value, this.ctx); }

    makeMix(project, at) {
      const old = this.mix;
      const seconds = (at || 0) / RATE;
      this.mix = new Mix(this.ctx, project, { assets: this.assets, worklets: this.worklets, live: true, seconds, onMeter: this.options.onMeter, meterRate: this.options.lite() ? 12 : 30 });
      const gate = this.ctx.createGain(); this.mix.gate = gate;
      this.mix.output.connect(gate).connect(this.monitor);
      if (old) {
        old.gate.gain.setTargetAtTime(0, this.ctx.currentTime, 0.004);
        setTimeout(() => { old.dispose(); old.gate.disconnect(); }, 60);
      }
      this.scores = Object.fromEntries(project.tracks.map((track) => [track.id, Mix.score(track)]));
    }

    async play(project, from) {
      const request = this.request = (this.request || 0) + 1;
      await this.wake();
      if (request !== this.request) return false;
      this.stopTimer();
      if (!this.mix || this.mix.shape !== Mix.shape(project)) this.makeMix(project, from); else { this.mix.silence(); this.mix.update(project); this.scores = Object.fromEntries(project.tracks.map((track) => [track.id, Mix.score(track)])); }
      this.project = project;
      this.begin(from);
      return true;
    }

    begin(from) {
      const at = this.ctx.currentTime + 0.06;
      const loop = this.loop();
      this.playing = true; this.start = from;
      this.segments = [{ at, from, to: loop && from < loop.end ? loop.end : Infinity, played: new Set(), beat: null }];
      this.mix.strips.forEach((strip) => strip.fx.restart(at, from / RATE));
      this.mix.drawAutomation(from, this.segments[0].to, at);
      this.stopTimer();
      this.timer = setInterval(() => this.tick(), 90);
      this.tick();
      this.options.onState();
    }

    loop() { const { loop } = this.project; return loop.on && loop.end - loop.start > RATE / 50 && !this.recording ? loop : null; }

    stopTimer() { clearInterval(this.timer); this.timer = 0; }

    // Starts whatever begins in the next second or so. Browsers slow timers
    // down in background tabs, so it looks further ahead there.
    tick() {
      if (!this.playing) return;
      const now = this.ctx.currentTime;
      const horizon = now + (document.hidden ? 4 : 1.2);
      this.mix.sweep();
      const loop = this.loop();
      let last = this.segments[this.segments.length - 1];
      while (loop && Number.isFinite(last.to) && last.at + (last.to - last.from) / RATE < horizon) {
        const next = { at: last.at + (last.to - last.from) / RATE, from: loop.start, to: loop.end, played: new Set(), beat: null };
        this.segments.push(next); last = next;
        this.mix.drawAutomation(next.from, next.to, next.at);
      }
      this.segments = this.segments.filter((segment, index) => index === this.segments.length - 1 || segment.at + (segment.to - segment.from) / RATE > now - 1);
      this.segments.forEach((segment) => this.schedule(segment, horizon));
      if (!loop && !this.recording && this.position() > M.projectEnd(this.project) + RATE * 0.05) { this.options.onEnd(); }
    }

    schedule(segment, horizon) {
      const now = this.ctx.currentTime;
      this.project.tracks.forEach((track) => {
        this.mix.clipsOf(track).forEach((clip) => {
          if (segment.played.has(clip.id)) return;
          let from = Math.max(clip.start, segment.from); const to = Math.min(M.clipEnd(clip), segment.to);
          if (to - from < 1) return;
          let when = segment.at + (from - segment.from) / RATE;
          if (when > horizon) return;
          // Late, because it was moved or has just been made: join in now.
          if (when < now + 0.01) { from += Math.ceil((now + 0.015 - when) * RATE); when = segment.at + (from - segment.from) / RATE; if (to - from < 1) { segment.played.add(clip.id); return; } }
          if (this.assets.pending(clip)) { this.tune(clip.id); if (!this.mix.env.worklets || !this.assets.nearly(clip)) return; }
          if (!this.assets.buffer(clip.assetId)) return;
          this.mix.startClip(track, clip, from, to, when);
          segment.played.add(clip.id);
        });
      });
      if (this.metronome) this.click(segment, horizon);
    }

    click(segment, horizon) {
      const beat = M.beatFrames(this.project);
      if (segment.beat === null) segment.beat = Math.ceil(Math.max(segment.from, segment.from + (this.ctx.currentTime - segment.at) * RATE) / beat - 1e-9);
      for (;; segment.beat++) {
        const frame = segment.beat * beat; const when = segment.at + (frame - segment.from) / RATE + this.mix.latency;
        if (frame >= segment.to || when > horizon) return;
        const tone = this.ctx.createOscillator(); const level = this.ctx.createGain();
        tone.frequency.value = segment.beat % this.project.beatsPerBar === 0 ? 1600 : 1050;
        level.gain.setValueAtTime(0.0001, when); level.gain.exponentialRampToValueAtTime(0.4, when + 0.001); level.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
        tone.connect(level).connect(this.monitor); tone.start(when); tone.stop(when + 0.06);
        tone.onended = () => level.disconnect();
      }
    }

    // Timeline frame at a moment of the audio clock.
    frameAt(time) {
      let current = this.segments[0];
      if (!current) return this.start;
      for (const segment of this.segments) if (segment.at <= time) current = segment;
      return Math.max(current.from, Math.min(current.to, current.from + (time - current.at) * RATE));
    }

    // What is being heard right now.
    position() { return this.playing ? this.frameAt(this.ctx.currentTime - this.mix.latency - (this.ctx.outputLatency || 0)) : this.start; }

    stop(at) {
      this.request = (this.request || 0) + 1;
      const position = at === undefined ? this.position() : at;
      this.stopTimer();
      if (this.playing) { this.playing = false; this.mix.silence(); setTimeout(() => { if (!this.playing && this.mix) this.mix.update(this.project, true); }, 40); }
      this.start = position; this.segments = [];
      this.options.onState();
      return position;
    }

    // Works out the fine version of a clip once its controls rest for a moment,
    // then changes over to it.
    tune(id) {
      const find = () => { const found = M.find(this.project, id); return found && found.clip; };
      const clip = find(); if (!clip) return;
      const recipe = this.assets.recipe(clip); const key = `${recipe ? recipe.key : ''}|${clip.speed}`; const old = this.tunes.get(id);
      if (old && old.key === key) return;
      if (old) clearTimeout(old.timer);
      const job = { key }; this.tunes.set(id, job);
      const over = () => { if (this.tunes.get(id) === job) this.tunes.delete(id); };
      job.timer = setTimeout(() => {
        const now = find(); if (!now) { over(); return; }
        this.assets.tune(now).then(() => { over(); this.restart(new Set([id]), true); }, (error) => { over(); if (error && error.stopped) return; this.options.onProblem(error); });
      }, 220);
    }

    // Starts clips again from where they are.
    restart(ids, onlyShifted) {
      if (!this.playing || !this.mix) return;
      if (onlyShifted && ![...this.mix.voices].some((voice) => ids.has(voice.clip.id) && (voice.shift || voice.loose) && !voice.stopped)) { this.tick(); return; }
      this.mix.silence(null, ids);
      this.segments.forEach((segment) => ids.forEach((id) => segment.played.delete(id)));
      this.tick();
    }

    // The speed or the stretch of clips that are sounding: the source changes
    // pace where it is, and the shifter holds the pitch. Starting again at every
    // step of the slider would leave only silence. `tune` puts the clip back in
    // its exact place when the slider rests. False when that is not enough.
    glide(track, frame) {
      const [frozen, before] = JSON.parse(this.scores[track.id] || '[null,[]]'); const [still, after] = JSON.parse(Mix.score(track));
      if (JSON.stringify(frozen) !== JSON.stringify(still) || before.length !== after.length) return false;
      // Length, fades, speed, stretch and the volume line, which moves with them.
      const rest = (list) => JSON.stringify(list.map((value, i) => ([4, 5, 6, 9, 10, 14].includes(i) ? 0 : value)));
      const moved = [];
      for (let i = 0; i < after.length; i++) {
        if (JSON.stringify(before[i]) === JSON.stringify(after[i])) continue;
        if (rest(before[i]) !== rest(after[i]) || (before[i][9] === after[i][9] && before[i][10] === after[i][10])) return false;
        const clip = track.clips[i]; const voice = [...this.mix.voices].find((item) => item.clip.id === clip.id && !item.stopped && item.from <= this.ctx.currentTime);
        if (!voice || frame < clip.start || frame >= M.clipEnd(clip) || (!voice.shift && before[i][10] !== after[i][10])) return false;
        moved.push([voice, clip]);
      }
      const now = this.ctx.currentTime;
      moved.forEach(([voice, clip]) => {
        const pace = voice.shift ? voice.made / clip.stretch : 1;
        // A shifted voice keeps the pitch of the stretch; speed moves it, as a tape does.
        if (voice.shift) { voice.base += 12 * Math.log2(pace / voice.pace); voice.pace = pace; voice.shift.set({ semitones: this.assets.semitones(clip) - voice.base }); }
        voice.source.playbackRate.setTargetAtTime(clip.speed * pace, now, 0.01);
        voice.shape.gain.cancelScheduledValues(now); voice.shape.gain.setTargetAtTime(1, now, 0.01);
        voice.clip = clip; voice.loose = true; voice.semitones = this.assets.semitones(clip); voice.until = now + clip.length / RATE;
        this.tune(clip.id);
      });
      return true;
    }

    // Called after every edit. Only what changed is touched.
    sync(project) {
      this.project = project;
      if (!this.mix) return;
      const shape = Mix.shape(project);
      if (shape !== this.mix.shape) {
        const position = this.playing ? this.position() : this.start;
        this.makeMix(project, position);
        if (this.playing) this.begin(position);
        return;
      }
      this.mix.update(project);
      if (!this.playing) { this.scores = Object.fromEntries(project.tracks.map((track) => [track.id, Mix.score(track)])); return; }
      const now = this.ctx.currentTime;
      // A new pitch: the shifter follows the slider; without one, the clip
      // starts again with it.
      const again = new Set();
      this.mix.voices.forEach((voice) => {
        const found = M.find(project, voice.clip.id); if (!found || voice.stopped) return;
        const wanted = this.assets.semitones(found.clip); if (wanted === voice.semitones) return;
        voice.semitones = wanted; if (voice.shift) voice.shift.set({ semitones: wanted - voice.base }); else again.add(voice.clip.id);
        this.tune(voice.clip.id);
      });
      if (again.size) { this.mix.silence(null, again); this.segments.forEach((segment) => again.forEach((id) => segment.played.delete(id))); }
      const frame = this.frameAt(now);
      const changed = project.tracks.filter((track) => this.scores[track.id] !== Mix.score(track) && !this.glide(track, frame));
      project.tracks.forEach((track) => { this.scores[track.id] = Mix.score(track); });
      if (changed.length) {
        this.mix.silence(changed.map((track) => track.id));
        const ids = new Set(changed.flatMap((track) => this.mix.clipsOf(track).map((clip) => clip.id)));
        this.segments.forEach((segment) => ids.forEach((id) => segment.played.delete(id)));
      }
      const segment = [...this.segments].reverse().find((item) => item.at <= now) || this.segments[0];
      const from = this.frameAt(now);
      this.mix.drawAutomation(from, segment.to, now);
      // The loop may have moved.
      const loop = this.loop(); const end = loop && from < loop.end ? loop.end : Infinity;
      if (segment.to !== end) { this.segments = this.segments.filter((item) => item.at <= now); segment.to = end; }
      this.tick();
    }

    seek(frame) { if (this.playing) return this.play(this.project, frame); this.start = frame; this.options.onState(); return Promise.resolve(); }

    // ---------------- Recording ----------------
    // options: { device, channels }. Channels: '' as the device gives them,
    // 'stereo', 'mono' (mixed), 'left' or 'right' (one input of an interface).
    async openInput(options) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser cannot record audio. Use a recent Chrome, Edge, Firefox or Safari.');
      const { device, channels } = options || {};
      const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(device ? { deviceId: { exact: device } } : {}), ...(channels ? { channelCount: { ideal: channels === 'mono' ? 1 : 2 } } : {}) };
      try { return await navigator.mediaDevices.getUserMedia({ audio }); } catch (error) {
        if (device && /Overconstrained|NotFound/.test(error.name)) throw new Error('The chosen microphone is not connected. Choose another one in Recording options.');
        if (/NotFound/.test(error.name)) throw new Error('No microphone was found.');
        if (/NotReadable/.test(error.name)) throw new Error('The microphone is in use by another program.');
        throw new Error('Microphone access was blocked. Allow the microphone for this site and try again.');
      }
    }

    // The channels to keep, out of what the device gives.
    pickInput(ctx, source, channels) {
      if (channels === 'mono') { const mix = ctx.createGain(); mix.channelCount = 1; mix.channelCountMode = 'explicit'; return source.connect(mix); }
      if (channels === 'left' || channels === 'right') { const split = ctx.createChannelSplitter(2); const one = ctx.createGain(); source.connect(split); split.connect(one, channels === 'right' ? 1 : 0); return one; }
      return source;
    }

    // Resolves once the microphone is open and the transport is moving.
    async record(project, from, onData, options) {
      await this.wake();
      if (!this.worklets) throw new Error('This browser cannot record audio. Use a recent Chrome, Edge, Firefox or Safari.');
      const stream = await this.openInput(options);
      const session = { stream, chunks: [], first: null, frames: 0, stopped: false };
      // Firefox only takes a microphone at its own sample rate.
      let ctx = this.ctx;
      try { session.source = ctx.createMediaStreamSource(stream); } catch (error) {
        ctx = new root.AudioContext(); session.own = ctx; await loadWorklets(ctx); await ctx.resume();
        session.source = ctx.createMediaStreamSource(stream);
      }
      session.rate = ctx.sampleRate;
      session.shift = session.own ? this.ctx.currentTime - ctx.currentTime : 0;
      session.node = new root.AudioWorkletNode(ctx, 'studio-recorder', { numberOfInputs: 1, numberOfOutputs: 1 });
      const mute = ctx.createGain(); mute.gain.value = 0; this.pickInput(ctx, session.source, options && options.channels).connect(session.node).connect(mute).connect(ctx.destination);
      session.node.port.onmessage = ({ data }) => {
        if (data.done) { if (session.finish) session.finish(); return; }
        if (session.first === null) session.first = data.frame;
        session.chunks.push(data.channels); session.frames += data.channels[0].length;
        if (onData) onData(session, data.channels);
      };
      const settings = stream.getAudioTracks()[0].getSettings ? stream.getAudioTracks()[0].getSettings() : {};
      session.input = Number(settings.latency) || 0;
      this.recording = session;
      await this.play(project, from);
      session.began = this.segments[0].at; session.from = from;
      session.node.port.postMessage('start');
      return session;
    }

    // Timeline frame of the first recorded sample, as the player heard it.
    recordStart(session, adjust) {
      const time = session.first / session.rate + session.shift;
      return session.from + (time - session.began - this.mix.latency - (this.ctx.outputLatency || 0) - session.input - (adjust || 0) / 1000) * RATE;
    }

    // Resolves to { channels, rate, start } or null when nothing was recorded.
    async finishRecording(adjust) {
      const session = this.recording;
      if (!session || session.stopped) return null;
      session.stopped = true;
      await new Promise((resolve) => { session.finish = resolve; session.node.port.postMessage('stop'); setTimeout(resolve, 1500); });
      const start = session.first === null ? 0 : this.recordStart(session, adjust);
      this.recording = null;
      this.stop();
      session.node.port.postMessage('close'); session.source.disconnect(); session.stream.getTracks().forEach((track) => track.stop());
      if (session.own) session.own.close().catch(() => {});
      if (!session.frames) return null;
      const count = Math.max(...session.chunks.map((chunk) => chunk.length));
      const channels = Array.from({ length: count }, () => new Float32Array(session.frames));
      let at = 0;
      session.chunks.forEach((chunk) => { channels.forEach((channel, c) => channel.set(chunk[c] || chunk[0], at)); at += chunk[0].length; });
      session.chunks = [];
      return { channels, rate: session.rate, start };
    }

    resetLoudness() { const strip = this.mix && this.mix.strips.get('master'); if (strip && strip.meter) strip.meter.port.postMessage('reset'); }
    scope(id) { return this.mix ? this.mix.scope(id || 'master') : null; }
    // Gain reduction in dB of an effect that is running, for its meter.
    reduction(ownerId, fxId) {
      if (!this.mix) return 0;
      if (ownerId === 'master' && fxId === 'limiter') return this.mix.limiter ? this.mix.limiter.units[0].unit.reduction() : 0;
      const strip = this.mix.strips.get(ownerId);
      const unit = strip ? strip.fx.find(fxId) : [...this.mix.voices].map((voice) => (voice.clip.id === ownerId && !voice.stopped ? voice.fx.find(fxId) : null)).find(Boolean);
      return unit && unit.reduction ? unit.reduction() : 0;
    }

    close() { this.stop(); if (this.mix) { this.mix.dispose(); this.mix = null; } }
  }

  root.StudioEngine = { Engine, Mix, render, tailOf, loadWorklets };
})(window);

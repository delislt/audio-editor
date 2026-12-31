'use strict';

// The audio behind a project: decoded files, their waveforms, and versions with
// another pitch, length or direction. Decoded audio exists once, however many
// clips use it. Changed versions are temporary and can always be made again.
(function (root) {
  const M = root.StudioModel;
  const Dsp = root.StudioDsp;
  const base = document.currentScript.src;
  const WORKER_URL = new URL('dsp-worker.js?v=20261230-35', base).href;
  const BLOCK = 5 * M.RATE; // changed versions cover whole 5-second blocks
  const bytesOf = (buffer) => (buffer ? buffer.length * buffer.numberOfChannels * 4 : 0);
  const channelsOf = (buffer) => Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

  class Workshop {
    constructor() { this.jobs = new Map(); this.next = 1; this.idle = 0; }

    run(type, message, transfer, onProgress) {
      clearTimeout(this.idle);
      if (!this.worker) {
        this.worker = new Worker(WORKER_URL);
        this.worker.onmessage = ({ data }) => {
          const job = this.jobs.get(data.id);
          if (!job) return;
          if (data.progress !== undefined) { if (job.onProgress) job.onProgress(data.progress); return; }
          this.jobs.delete(data.id);
          if (data.error) job.reject(new Error(data.error)); else job.resolve(data.result);
          // An idle worker gives its memory back.
          if (!this.jobs.size) this.idle = setTimeout(() => this.close(), 15000);
        };
        this.worker.onerror = () => this.close(new Error('Audio processing stopped. Try again.'));
      }
      const id = this.next++;
      return new Promise((resolve, reject) => { this.jobs.set(id, { resolve, reject, onProgress }); this.worker.postMessage({ id, type, ...message }, transfer || []); });
    }

    close(error) { if (this.worker) this.worker.terminate(); this.worker = null; this.jobs.forEach((job) => job.reject(error || new Error('Stopped.'))); this.jobs.clear(); }
  }

  class AssetBank {
    // options: { context(), load(assetId) -> File, decode(file) -> AudioBuffer, limit(), onChange(assetId) }
    constructor(options) { this.options = options; this.items = new Map(); this.versions = []; this.workshop = new Workshop(); this.tuner = new Workshop(); this.line = []; this.tick = 0; }

    get(id) { return this.items.get(id) || null; }
    buffer(id) { const item = this.items.get(id); return item ? item.buffer : null; }

    add(id, buffer) {
      const item = { buffer, levels: null, error: '' };
      this.items.set(id, item);
      this.measure(id, item).catch(() => {});
      return item;
    }

    // Waveform peaks, in slices short enough not to be felt.
    async measure(id, item) {
      const channels = channelsOf(item.buffer);
      const count = Dsp.peakCount(item.buffer.length);
      const data = new Int8Array(count * 2);
      // A stereo file also keeps the peaks of each channel.
      const sides = channels.length > 1 ? [0, 1].map(() => new Int8Array(count * 2)) : [];
      const slice = 2048;
      for (let from = 0; from < count; from += slice) {
        const to = Math.min(count, from + slice);
        Dsp.peakBase(channels, data, from, to); sides.forEach((side, c) => Dsp.peakBase([channels[c]], side, from, to));
        if (from % (slice * 4) === 0) { await breathe(); if (this.items.get(id) !== item) return; }
      }
      item.levels = Dsp.peakLevels(data); item.sides = sides.map(Dsp.peakLevels);
      this.options.onChange(id);
    }

    // Loads files that the project needs and are not in memory yet.
    async ensure(ids, onProgress) {
      const wanted = [...ids].filter((id) => !this.items.has(id) || (!this.items.get(id).buffer && !this.items.get(id).loading));
      const failed = [];
      for (let i = 0; i < wanted.length; i++) {
        const id = wanted[i];
        if (onProgress) onProgress(i, wanted.length);
        this.items.set(id, { buffer: null, levels: null, loading: true, error: '' });
        try {
          const file = await this.options.load(id);
          if (!file) throw new Error('missing');
          this.add(id, await this.options.decode(file));
        } catch (error) { this.items.set(id, { buffer: null, levels: null, error: error.message || 'missing' }); failed.push(id); }
        this.options.onChange(id);
      }
      return failed;
    }

    drop(id) { this.items.delete(id); this.versions = this.versions.filter((version) => version.assetId !== id); }
    // Frees everything the project and its undo steps no longer mention.
    keep(ids) { [...this.items.keys()].forEach((id) => { if (!ids.has(id)) this.drop(id); }); }
    clear() { this.items.clear(); this.versions = []; this.line = []; this.workshop.close(); this.tuner.close(); }

    // ---------------- Pitch, stretch and reverse ----------------
    semitones(clip) { return Math.round((clip.pitch + clip.fineTune / 100) * 100) / 100; }
    recipe(clip) {
      const semitones = this.semitones(clip);
      if (!semitones && Math.abs(clip.stretch - 1) < 1e-6 && !clip.reverse) return null;
      return { semitones, stretch: clip.stretch, reverse: clip.reverse, key: `${clip.assetId}|${semitones}|${clip.stretch.toFixed(5)}|${clip.reverse ? 1 : 0}` };
    }

    version(clip, recipe) {
      const end = clip.offset + M.sourceLength(clip);
      const found = this.versions.find((item) => item.key === recipe.key && item.from <= clip.offset + 1 && item.to >= end - 1 && item.buffer);
      if (found) found.used = ++this.tick;
      return found || null;
    }

    // What to play for a clip: { buffer, offset (seconds), rate } or null while
    // it is loading or being made.
    playable(clip) {
      const item = this.items.get(clip.assetId);
      if (!item || !item.buffer) return null;
      const recipe = this.recipe(clip);
      if (!recipe) return { buffer: item.buffer, offset: clip.offset / M.RATE, rate: clip.speed };
      const version = this.version(clip, recipe);
      if (!version) return null;
      const from = recipe.reverse ? version.to - (clip.offset + M.sourceLength(clip)) : clip.offset - version.from;
      return { buffer: version.buffer, offset: Math.max(0, from) / M.RATE * recipe.stretch, rate: clip.speed };
    }

    // What can already sound for a clip that is still being worked out: the file,
    // or a version made for other settings, at the pace the clip needs now. The
    // pace moves the pitch too, so `missing` says how many semitones a live
    // shifter has to put back.
    nearly(clip) {
      const item = this.items.get(clip.assetId); const recipe = this.recipe(clip);
      if (!item || !item.buffer || !recipe) return null;
      const from = clip.offset; const to = clip.offset + M.sourceLength(clip); const same = (stretch) => Math.abs(stretch - clip.stretch) < 1e-6;
      const fits = this.versions.filter((other) => other.buffer && other.assetId === clip.assetId && other.reverse === Boolean(clip.reverse) && other.from <= from + 1 && other.to >= to - 1);
      const version = fits.find((other) => same(other.stretch)) || (clip.reverse ? fits[fits.length - 1] : null);
      if (!version && clip.reverse) return null;
      const made = version || { stretch: 1, semitones: 0, from: 0 };
      const pace = made.stretch / clip.stretch; const start = clip.reverse ? made.to - to : from - made.from;
      return { buffer: version ? version.buffer : item.buffer, offset: Math.max(0, start) / M.RATE * made.stretch, rate: clip.speed * pace, stretch: made.stretch, missing: Math.round((recipe.semitones - made.semitones - 12 * Math.log2(pace)) * 100) / 100 };
    }

    pending(clip) { const recipe = this.recipe(clip); return Boolean(recipe && !this.version(clip, recipe)); }

    // For playing: one version at a time, and only the latest one asked for a
    // clip. Moving a slider must not leave a queue of versions nobody wants.
    tune(clip) {
      if (!this.pending(clip)) return Promise.resolve();
      const { key } = this.recipe(clip);
      const old = this.line.find((job) => job.id === clip.id);
      if (old && old.key === key) return old.promise;
      if (old) this.stopTuning(old);
      const job = { id: clip.id, key, clip: M.copy(clip) };
      job.promise = new Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject; }); job.promise.catch(() => {});
      this.line.push(job); this.tuneNext();
      return job.promise;
    }
    stopTuning(job) {
      this.line = this.line.filter((other) => other !== job);
      if (this.tuning === job) this.tuner.close();
      job.reject(Object.assign(new Error('Stopped.'), { stopped: true }));
    }
    tuneNext() {
      if (this.tuning || !this.line.length) return;
      const job = this.tuning = this.line[0];
      const done = (settle) => (value) => { this.line = this.line.filter((other) => other !== job); this.tuning = null; settle(value); this.tuneNext(); };
      this.prepare(job.clip, null, this.tuner).then(done(job.resolve), done(job.reject));
    }

    prepare(clip, onProgress, workshop) {
      const recipe = this.recipe(clip);
      const item = this.items.get(clip.assetId);
      if (!recipe || !item || !item.buffer) return Promise.resolve();
      if (this.version(clip, recipe)) return Promise.resolve();
      const total = Math.round(item.buffer.duration * M.RATE);
      const from = Math.max(0, Math.floor((clip.offset - M.RATE / 4) / BLOCK) * BLOCK);
      const to = Math.min(total, Math.ceil((clip.offset + M.sourceLength(clip) + M.RATE / 4) / BLOCK) * BLOCK);
      const same = this.versions.find((version) => version.key === recipe.key && version.from <= from && version.to >= to && (version.buffer || workshop || !version.live));
      if (same) return same.promise;
      const rate = item.buffer.sampleRate;
      const first = Math.round(from / M.RATE * rate);
      const last = Math.min(item.buffer.length, Math.round(to / M.RATE * rate));
      const channels = channelsOf(item.buffer).map((channel) => channel.slice(first, last));
      const version = { key: recipe.key, semitones: recipe.semitones, stretch: recipe.stretch, reverse: Boolean(recipe.reverse), live: Boolean(workshop), assetId: clip.assetId, from, to, buffer: null, used: ++this.tick };
      version.promise = (workshop || this.workshop).run('process', { channels, options: { semitones: recipe.semitones, stretch: recipe.stretch, reverse: recipe.reverse, sampleRate: rate } }, channels.map((channel) => channel.buffer), onProgress)
        .then((result) => {
          const buffer = this.options.context().createBuffer(result.channels.length, result.channels[0].length, rate);
          result.channels.forEach((channel, c) => buffer.copyToChannel(channel, c));
          version.buffer = buffer;
          this.trimVersions();
          this.options.onChange(clip.assetId);
        })
        .catch((error) => { this.versions = this.versions.filter((other) => other !== version); throw error; });
      version.promise.catch(() => {});
      this.versions.push(version);
      return version.promise;
    }

    async prepareAll(project, onProgress) {
      const clips = [];
      M.eachClip(project, (clip, track) => { if (!track.frozen && this.pending(clip)) clips.push(clip); });
      for (let i = 0; i < clips.length; i++) await this.prepare(clips[i], (value) => { if (onProgress) onProgress((i + value) / clips.length); });
    }

    trimVersions() {
      const limit = this.options.limit();
      const total = () => this.versions.reduce((sum, version) => sum + bytesOf(version.buffer), 0);
      const old = this.versions.filter((version) => version.buffer).sort((a, b) => a.used - b.used);
      while (old.length > 1 && total() > limit) { const oldest = old.shift(); this.versions = this.versions.filter((version) => version !== oldest); }
    }

    memory() {
      let audio = 0; let made = 0;
      const seen = new Set();
      this.items.forEach((item) => { if (item.buffer && !seen.has(item.buffer)) { seen.add(item.buffer); audio += bytesOf(item.buffer); } });
      this.versions.forEach((version) => { made += bytesOf(version.buffer); });
      return { audio, made };
    }
  }

  root.StudioAssets = { AssetBank, channelsOf, bytesOf };
})(window);

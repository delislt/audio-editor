'use strict';

// Tools with a window of their own: clicks, noise, auto duck and generated
// sounds. The work happens in dsp-worker.js; nothing here changes the project
// before the person says so.
(function (root) {
  const M = root.StudioModel;
  const Ui = root.StudioUi;
  const { render } = root.StudioEngine;
  const { el, slider, select, button, press } = Ui;
  const { RATE } = M;
  const PREVIEW = 8; // seconds
  const db = (value) => `${value > 0 ? '+' : ''}${Math.round(value)} dB`;
  const secs = (value) => `${value.toFixed(2)} s`;
  const t = (text) => root.AudioEditorI18n.t(text);
  const toBuffer = (app, channels, rate) => { const buffer = (app.engine.ctx || app.decoder()).createBuffer(channels.length, channels[0].length, rate); channels.forEach((channel, c) => buffer.copyToChannel(channel, c)); return buffer; };
  const chosen = (app) => [...app.selection].map((id) => M.find(app.project, id)).filter((found) => found && !found.clip.locked && !found.track.locked && !found.track.frozen).map((found) => found.clip);

  // Plays short pieces in a loop. Changing the piece keeps the place.
  class Listener {
    constructor(app, onState) { this.app = app; this.onState = onState; this.source = null; this.began = 0; this.turn = 0; }
    async play(buffer) {
      const turn = ++this.turn; const { engine } = this.app; if (engine.playing) engine.stop(); await engine.wake(); if (turn !== this.turn || !buffer) return; const now = engine.ctx.currentTime; const place = this.source ? (now - this.began) % buffer.duration : 0; this.cut();
      const source = engine.ctx.createBufferSource(); const level = engine.ctx.createGain(); level.gain.setValueAtTime(0, now); level.gain.linearRampToValueAtTime(1, now + 0.01); source.buffer = buffer; source.loop = true; source.connect(level).connect(engine.monitor); source.start(now, place); this.source = source; this.level = level; this.began = now - place; this.onState();
    }
    cut() { if (!this.source) return; const now = this.app.engine.ctx.currentTime; this.level.gain.cancelScheduledValues(now); this.level.gain.setTargetAtTime(0, now, 0.004); this.source.stop(now + 0.03); this.source = null; }
    stop() { this.turn += 1; this.cut(); this.onState(); }
  }

  // The window both cleaning tools share: controls, and a piece of the clip to
  // hear before, after, or only what is taken away.
  // tool: { title, text, apply, controls, extra, message(app, clip) -> [type, message], done(result), doing }
  async function clean(app, tool) {
    const clips = chosen(app); if (!clips.length) { app.message('Select a clip first.', 'info'); return; }
    const [clip] = clips; const whole = app.clipAudio(clip); if (!whole) { app.message('The audio of this clip is still loading.', 'error'); return; }
    const rate = whole.sampleRate; const inside = app.position() - clip.start; const speed = M.clipRate(clip); const total = whole.channels[0].length; const wanted = inside > 0 && inside < clip.length && !clip.reverse ? Math.floor(inside * speed * rate / RATE) : 0;
    const from = Math.max(0, Math.min(wanted, total - PREVIEW * rate)); const piece = whole.channels.map((channel) => channel.slice(from, from + PREVIEW * rate)); const sounds = { before: toBuffer(app, piece, rate), after: null, out: null };
    let which = 'after'; let busy = 0; let timer = 0; let open = true; const status = el('p.st-hint', { role: 'status' }); const views = {};
    const sync = () => { Object.entries(views).forEach(([id, node]) => press(node, which === id)); playButton.querySelector('span').textContent = t(listener.source ? 'Stop' : 'Listen'); };
    const listener = new Listener(app, () => sync()); const playButton = button('Listen', () => { if (listener.source) listener.stop(); else listener.play(sounds[which]); }, { icon: 'headphones' });
    [['before', 'Original'], ['after', 'Result'], ['out', 'Only what is removed']].forEach(([id, label]) => { views[id] = button(label, () => { which = id; sync(); if (listener.source) listener.play(sounds[id]); }); });
    const work = (channels, onProgress) => { const [type, message] = tool.message(rate); return app.bank.workshop.run(type, { ...message, channels }, channels.map((channel) => channel.buffer), onProgress); };
    const refresh = () => {
      clearTimeout(timer); timer = setTimeout(async () => {
        const mine = ++busy; status.textContent = t('Working on the preview...');
        try { const result = await work(piece.map((channel) => channel.slice())); if (!open || mine !== busy) return; sounds.after = toBuffer(app, result.channels, rate); sounds.out = toBuffer(app, piece.map((channel, c) => channel.map((value, i) => value - result.channels[c][i])), rate); status.textContent = tool.result ? tool.result(result) : t('Listen to the first seconds, or to the part under the playhead.'); if (listener.source) listener.play(sounds[which]); } catch (error) { if (open && mine === busy) status.textContent = t(error.message); }
      }, 160);
    };
    const box = Ui.dialog({ title: tool.title, text: tool.text, body: el('div.st-tool-form', {}, tool.extra ? tool.extra(whole, refresh) : null, tool.controls(refresh), el('div.st-row', {}, playButton, el('span.st-sep'), Object.values(views)), status), actions: [['', 'Cancel'], ['ok', clips.length > 1 ? 'Apply to the selected clips' : 'Apply to the clip', true]] });
    sync(); refresh(); const answer = await box; open = false; clearTimeout(timer); listener.stop(); if (answer !== 'ok') return;
    try {
      const made = await app.task(tool.doing, async (report, signal) => {
        const list = []; for (let i = 0; i < clips.length; i++) { const audio = i ? app.clipAudio(clips[i]) : whole; if (!audio || (tool.fits && !tool.fits(audio.sampleRate))) continue; const result = await work(audio.channels, (share) => report((i + share) / clips.length)); if (signal.aborted) throw Object.assign(new Error('Cancelled.'), { cancelled: true }); list.push({ id: clips[i].id, audio, result, buffer: toBuffer(app, result.channels, audio.sampleRate) }); } return list;
      });
      app.edit(tool.title, (project) => made.forEach(({ id, audio, buffer }) => { const found = M.find(project, id); if (!found) return; const asset = app.addAsset(buffer, { name: `${found.clip.name} (${t(tool.mark)})`, kind: 'bounce' }); found.clip.assetId = asset.id; found.clip.offset = Math.max(0, found.clip.offset - audio.from / audio.sampleRate * RATE); }));
      app.message(tool.done(made.map((item) => item.result)), 'success', 4000);
    } catch (error) { app.fail(error); }
  }

  function declick(app) {
    const values = { sensitivity: 50, width: 1.5 };
    return clean(app, {
      title: 'Remove clicks', text: 'Finds clicks and pops, such as those of vinyl, mouths and bad cables, and redraws the sound under them.', mark: 'no clicks', doing: 'Removing clicks',
      controls: (refresh) => [slider({ label: 'Sensitivity', min: 0, max: 100, step: 1, value: values.sensitivity, reset: 50, format: (v) => `${Math.round(v)}%`, onInput: (v) => { values.sensitivity = v; refresh(); } }), slider({ label: 'Longest click', min: 0.2, max: 4, step: 0.1, value: values.width, reset: 1.5, format: (v) => `${v.toFixed(1)} ms`, onInput: (v) => { values.width = v; refresh(); } })],
      message: (sampleRate) => ['declick', { options: { ...values, sampleRate } }],
      result: ({ count }) => (count ? `${count} ${t('clicks in this part. If the sound gets dull, lower the sensitivity.')}` : t('No clicks in this part. Raise the sensitivity if you hear some.')),
      done: (list) => { const count = list.reduce((sum, item) => sum + item.count, 0); return count === 1 ? '1 click removed.' : `${count} clicks removed.`; },
    });
  }

  // ---------------- Noise ----------------
  // The sample lives as long as the page. { profile, rate, note }
  let sample = null;
  async function learn(app, channels, rate, note) { const copies = channels.map((channel) => channel.slice()); const profile = await app.bank.workshop.run('noise', { channels: copies }, copies.map((channel) => channel.buffer)); sample = { profile, rate, note }; return sample; }

  async function takeSample(app) {
    const { range } = app; if (!range) return; const track = app.project.tracks.find((item) => range.tracks.includes(item.id) && item.clips.some((clip) => clip.start < range.to && M.clipEnd(clip) > range.from)); const clip = track && track.clips.find((item) => item.start < range.to && M.clipEnd(item) > range.from);
    if (!clip) { app.message('Select a time over a clip.', 'info'); return; } const audio = app.clipAudio(clip); if (!audio) { app.message('The audio of this clip is still loading.', 'error'); return; }
    const speed = M.clipRate(clip) * audio.sampleRate / RATE; const size = audio.channels[0].length; let [a, b] = [Math.max(range.from, clip.start) - clip.start, Math.min(range.to, M.clipEnd(clip)) - clip.start].map((value) => Math.round(value * speed)); if (clip.reverse) [a, b] = [size - b, size - a];
    if (b - a < audio.sampleRate * 0.1) { app.message('Select at least a tenth of a second with only the noise.', 'info', 5000); return; }
    try { await learn(app, audio.channels.map((channel) => channel.slice(a, b)), audio.sampleRate, `${clip.name}, ${secs((b - a) / audio.sampleRate)}`); app.message('Noise sample saved. Now select the clips and use Reduce noise from a sample.', 'success', 6000); } catch (error) { app.fail(error); }
  }

  function denoise(app) {
    const values = { reduction: 12, sensitivity: 6, smoothing: 3 };
    return clean(app, {
      title: 'Reduce noise', text: 'Learns a noise that never stops, such as hiss, hum or a fan, and lowers it everywhere. It also works on music.', mark: 'less noise', doing: 'Reducing the noise',
      extra: (whole, refresh) => {
        const rate = whole.sampleRate; const text = el('p.st-hint'); const say = () => { text.replaceChildren(el('span', { text: sample ? 'Noise sample:' : 'Looking for a quiet part of the clip...' }), ' ', sample ? el('strong', { text: sample.note, translate: 'no' }) : ''); };
        const find = async () => { const part = root.StudioDsp.quietPart(whole.channels, rate, 0.5); if (!part) { text.textContent = 'This clip has no part with only noise. Select one on the timeline first.'; return; } await learn(app, whole.channels.map((channel) => channel.slice(...part)), rate, `${t('quietest part of the clip')}, ${secs(part[0] / rate)}`); say(); refresh(); };
        if (sample && sample.rate !== rate) sample = null; say(); if (!sample) find().catch(() => {});
        return el('div', {}, text, el('div.st-row', {}, button('Use the quietest part of this clip', () => find().catch((error) => app.fail(error)))), el('p.st-hint', { text: 'For a better sample, select a time with only the noise (T) and choose Tools, Use the selected time as the noise sample.' }));
      },
      controls: (refresh) => [slider({ label: 'Reduction', min: 3, max: 40, step: 1, value: values.reduction, reset: 12, format: (v) => `${Math.round(v)} dB`, onInput: (v) => { values.reduction = v; refresh(); } }), slider({ label: 'Sensitivity', min: 0, max: 18, step: 0.5, value: values.sensitivity, reset: 6, format: (v) => `${v.toFixed(1)} dB`, onInput: (v) => { values.sensitivity = v; refresh(); } }), slider({ label: 'Smoothing', min: 0, max: 12, step: 1, value: values.smoothing, reset: 3, format: (v) => String(Math.round(v)), onInput: (v) => { values.smoothing = v; refresh(); } })],
      fits: (rate) => sample && sample.rate === rate,
      message: (sampleRate) => { if (!sample) throw new Error('There is no noise sample yet.'); return ['denoise', { profile: sample.profile, options: { ...values, sampleRate } }]; },
      done: () => 'Noise reduced. Undo brings the original back.',
    });
  }

  // ---------------- Auto duck ----------------
  async function duck(app) {
    const tracks = app.project.tracks.filter((track) => track.type !== 'bus' && (track.clips.length || track.frozen)); if (tracks.length < 2) return; const own = tracks.some((track) => track.id === app.selectedTrack) ? app.selectedTrack : tracks[tracks.length - 1].id;
    const values = { music: own, voice: tracks.find((track) => track.id !== own).id, amount: -12, threshold: -36, down: 0.3, up: 0.6, pause: 0.6 }; const names = tracks.map((track) => [track.id, track.name, true]); const heard = new Map(); let parts = null; let turn = 0; const status = el('p.st-hint', { role: 'status' });
    const listen = async () => {
      const mine = ++turn; parts = null; if (values.music === values.voice) { status.textContent = t('Choose two different tracks.'); return; } status.textContent = t('Listening to the voice...');
      try {
        if (!heard.has(values.voice)) { const project = M.copy(app.project); project.tracks.forEach((track) => { track.mute = false; track.solo = false; }); const end = M.projectEnd(project) || project.assets[M.trackOf(project, values.voice).frozen.assetId].frames; const { voice } = values; heard.set(voice, render(project, { assets: app.bank, only: new Set([voice]), master: false, from: 0, to: end, tail: false })); }
        const buffer = await heard.get(values.voice); if (mine !== turn) return; const channels = [0, 1].map((c) => buffer.getChannelData(c).slice());
        const found = await app.bank.workshop.run('loud', { channels, sampleRate: buffer.sampleRate, options: { threshold: values.threshold, pause: values.pause } }, channels.map((channel) => channel.buffer)); if (mine !== turn) return;
        parts = found; const total = found.reduce((sum, [a, b]) => sum + b - a, 0); status.textContent = found.length ? `${t('Time with voice:')} ${secs(total)} (${found.length})` : t('No voice found. Lower the threshold.');
      } catch (error) { if (mine === turn) status.textContent = t(error.message); heard.delete(values.voice); }
    };
    let timer = 0; const later = () => { clearTimeout(timer); timer = setTimeout(listen, 200); };
    const box = Ui.dialog({ title: 'Auto duck', text: 'Lowers the music by itself whenever someone speaks. It draws the volume automation of the track, which you can change afterwards.', body: el('div.st-tool-form', {}, el('div.st-pair', {}, select({ label: 'Lower this track', options: names, value: values.music, onChange: (value) => { values.music = value; later(); } }), select({ label: 'When this one speaks', options: names, value: values.voice, onChange: (value) => { values.voice = value; later(); } })),
      slider({ label: 'Lower by', min: -36, max: -2, step: 1, value: values.amount, reset: -12, format: db, onInput: (v) => { values.amount = v; } }), slider({ label: 'Voice louder than', min: -60, max: -12, step: 1, value: values.threshold, reset: -36, format: db, onInput: (v) => { values.threshold = v; later(); } }),
      el('div.st-pair', {}, slider({ label: 'Going down', min: 0.05, max: 2, step: 0.05, value: values.down, reset: 0.3, format: secs, onInput: (v) => { values.down = v; } }), slider({ label: 'Coming back', min: 0.05, max: 4, step: 0.05, value: values.up, reset: 0.6, format: secs, onInput: (v) => { values.up = v; } })), slider({ label: 'Ignore pauses shorter than', min: 0.1, max: 3, step: 0.1, value: values.pause, reset: 0.6, format: secs, onInput: (v) => { values.pause = v; later(); } }), status, el('p.st-hint', { text: 'It takes the place of the volume automation this track already has. If you move the voice later, run it again.' })), actions: [['', 'Cancel'], ['ok', 'Apply', true]] });
    listen(); if (await box !== 'ok') { turn += 1; return; } clearTimeout(timer); if (!parts) await listen(); if (!parts || !parts.length) { app.message('No voice found. Lower the threshold.', 'info', 5000); return; }
    const points = M.duckPoints(parts.map((part) => part.map((value) => value * RATE)), { amount: values.amount, down: values.down * RATE, up: values.up * RATE });
    app.edit('Auto duck', (project) => { M.trackOf(project, values.music).automation.volume = { on: true, points }; }); app.selectTrack(values.music); app.view.lane = 'volume'; app.showPanel('automation'); app.message('Done. The line in the Automation panel shows where the music goes down.', 'success', 5000);
  }

  // ---------------- Generated sounds ----------------
  const NAMES = { tone: 'Test tone', noise: 'Noise', click: 'Click track', silence: 'Silence' };
  async function generate(app, kind) {
    const { range, project } = app; const values = { kind, wave: 'sine', frequency: 440, end: 440, sweep: false, color: 'pink', level: kind === 'click' ? -6 : -12, bpm: project.bpm, beats: project.beatsPerBar, everywhere: 'all' }; let seconds = range ? (range.to - range.from) / RATE : kind === 'click' ? Math.max(8, M.projectEnd(project) / RATE) : kind === 'silence' ? 2 : 5;
    const length = Ui.field({ label: 'Length', value: M.formatTime(seconds * RATE), parse: (text) => { const value = M.parseTime(text); return value > RATE / 100 && value <= RATE * 3600 ? value : null; }, onCommit: (value) => { seconds = value / RATE; length.set(M.formatTime(value)); } });
    const hertz = (label, key) => { const node = Ui.field({ label, value: `${values[key]} Hz`, inputmode: 'decimal', parse: (text) => { const value = parseFloat(text.replace(',', '.')); return value >= 1 && value <= 20000 ? Math.round(value * 100) / 100 : null; }, onCommit: (value) => { values[key] = value; node.set(`${value} Hz`); if (key === 'frequency' && !values.sweep) { values.end = value; } } }); return node; };
    const options = () => ({ kind, seconds, sampleRate: RATE, level: values.level, wave: values.wave, frequency: values.frequency, end: values.sweep ? values.end : values.frequency, color: values.color, bpm: values.bpm, beats: values.beats });
    const listener = new Listener(app, () => { hear.querySelector('span').textContent = t(listener.source ? 'Stop' : 'Listen'); }); const hear = button('Listen', async () => { if (listener.source) { listener.stop(); return; } try { const { channels } = await app.bank.workshop.run('generate', { options: { ...options(), seconds: Math.min(seconds, 8) } }); listener.play(toBuffer(app, channels, RATE)); } catch (error) { app.fail(error); } }, { icon: 'headphones' });
    const end = hertz('Ends at', 'end'); end.hidden = true; const loud = () => slider({ label: 'Level', min: -48, max: 0, step: 1, value: values.level, reset: -12, format: db, onInput: (v) => { values.level = v; } });
    const fields = {
      tone: () => [select({ label: 'Wave', options: [['sine', 'Sine'], ['triangle', 'Triangle'], ['square', 'Square'], ['saw', 'Sawtooth']], value: values.wave, onChange: (value) => { values.wave = value; } }), el('div.st-pair', {}, hertz('Frequency', 'frequency'), end), Ui.toggle('Glide to another frequency', (on) => { values.sweep = on; end.hidden = !on; }), loud()],
      noise: () => [select({ label: 'Color', options: [['white', 'White, bright'], ['pink', 'Pink, balanced'], ['brown', 'Brown, deep']], value: values.color, onChange: (value) => { values.color = value; } }), loud()],
      click: () => [el('p.st-hint', { text: `${Math.round(values.bpm * 100) / 100} BPM, ${values.beats}/4` }), loud()],
      silence: () => [select({ label: 'Where', options: [['all', 'On every track, keeping them in time'], ['one', 'Only on the selected track']], value: 'all', onChange: (value) => { values.everywhere = value; } }), el('p.st-hint', { text: 'What comes after this moment moves to the right.' })],
    }[kind]();
    const title = { tone: 'Generate a tone', noise: 'Generate noise', click: 'Generate a click track', silence: 'Insert silence' }[kind];
    const answer = await Ui.dialog({ title, body: el('div.st-tool-form', {}, length, fields, kind === 'silence' ? null : el('div.st-row', {}, hear)), actions: [['', 'Cancel'], ['ok', kind === 'silence' ? 'Insert' : 'Generate', true]] }); listener.stop(); if (answer !== 'ok') return;
    const at = range ? range.from : Math.round(app.position());
    if (kind === 'silence') { const ids = app.project.tracks.filter((track) => track.type !== 'bus' && (values.everywhere === 'all' || track.id === app.selectedTrack)).map((track) => track.id); app.edit('Insert silence', (own) => M.insertTime(own, ids, at, seconds * RATE)); app.setRange(null); return; }
    try {
      const { channels } = await app.task(title, () => app.bank.workshop.run('generate', { options: options() })); const buffer = toBuffer(app, channels, RATE); const name = t(NAMES[kind]);
      const made = app.edit(title, (own) => { const asset = app.addAsset(buffer, { name, kind: 'made' }); const track = app.freeTrack(own, name, at, asset.frames); const clip = M.createClip(asset, at); app.roomFor(track, asset); track.clips.push(clip); M.sortClips(track); return { clip: clip.id, track: track.id }; }); if (made) { app.setRange(null); app.selectClips([made.clip]); app.selectTrack(made.track, true); app.refresh(); }
    } catch (error) { app.fail(error); }
  }

  root.StudioTools = { declick, denoise, sample: takeSample, duck, generate };
})(window);

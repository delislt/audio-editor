'use strict';

// Studio Mode: puts the project, the engine, the timeline and the panels
// together. Loaded by loader.js the first time someone enters the studio.
// Every change to the project goes through edit() or a drag, which take the
// undo snapshot, tell the engine and queue the autosave.
(function (root) {
  const M = root.StudioModel;
  const FX = root.StudioFx;
  const Ui = root.StudioUi;
  const Store = root.StudioStore;
  const Panels = root.StudioPanels;
  const { AssetBank, channelsOf } = root.StudioAssets;
  const { Engine, render } = root.StudioEngine;
  const { el, icon, iconButton, press, field, dialog } = Ui;
  const { RATE } = M;
  const { document } = root;
  const Device = root.AudioEditorDevice;
  const VIEW_KEY = 'audio-editor-studio-view';
  const CHAIN_KEY = 'audio-editor-effect-chains';
  const LATENCY_KEY = 'audio-editor-record-latency';
  const INPUT_KEY = 'audio-editor-record-input'; // { device, channels }
  const SLIVER = RATE * 0.03; // silence this close to the edge of a clip reaches it
  const LAST_KEY = 'audio-editor-studio-last';
  const worth = (item) => Boolean(item.clips || (item.assets || []).length); // a saved project with something in it
  const mac = /Mac|iPhone|iPad/.test(root.navigator.platform || '');
  const CTRL = mac ? '\u2318' : 'Ctrl ';
  const read = (key, fallback) => { try { const value = JSON.parse(root.localStorage.getItem(key)); return value === null || value === undefined ? fallback : value; } catch (error) { return fallback; } };
  const write = (key, value) => { try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (error) {} };
  const shareDb = (peak) => 20 * Math.log10(Math.max(peak, 1e-6));
  const PANELS = [['mixer', 'Mixer', 'sliders-horizontal'], ['effects', 'Effects Rack', 'audio-waveform'], ['analysis', 'Audio Analysis', 'activity'], ['automation', 'Automation', 'spline'], ['clip', 'Clip Editor', 'scissors'], ['ai', 'AI Tools', 'bot']];

  class Studio {
    constructor(host) {
      this.host = host;
      const wide = root.innerWidth >= 1100;
      const saved = read(VIEW_KEY, {});
      this.view = { browser: wide, inspector: wide, bottom: root.innerWidth >= 700 ? 'mixer' : '', browserWidth: 236, inspectorWidth: 272, bottomHeight: 264, zoomY: 1, musical: false, follow: true, stereo: true, ripple: false, sections: {}, ...saved, snap: { on: true, grid: true, clips: true, playhead: true, ...(saved.snap || {}) }, lane: 'volume', max: false };
      if (root.innerWidth < 900) { this.view.browser = false; this.view.inspector = false; }
      const { t } = root.AudioEditorI18n; const name = () => { M.NAMES.audio = t('Track'); }; name(); root.AudioEditorI18n.onChange(name);
      this.project = M.createProject(t('Untitled project'));
      this.history = new M.History(Device.profile.mobile ? 4e6 : 24e6);
      this.selection = new Set(); this.selectedTrack = 'master'; this.range = null; this.clipboard = null; this.dragged = null; this.recording = null;
      this.levels = new Map(); this.frames = []; this.recent = []; this.queue = Promise.resolve(); this.jobs = []; this.ai = { version: 0, running: null }; this.saved = new Set(); this.active = false;
      this.bank = new AssetBank({ context: () => this.engine.ctx || this.decoder(), load: (id) => (this.files && this.files.get(id)) || Store.loadAsset(id), decode: (file) => this.decode(file), limit: () => Device.budgets.history, onChange: () => { this.timeline.redraw(); this.refreshPanel(); } });
      this.engine = new Engine({ assets: this.bank, lite: () => Device.lite, onMeter: (id, data) => this.meter(id, data), onProblem: (error) => this.fail(error), onState: () => { this.showPlaying(); if (this.wake) this.wake(); }, onEnd: () => { this.engine.stop(0); this.engine.start = this.startedAt || 0; this.timeline.moveHead(true); } });
      this.touchedAt = 0; ['pointerdown', 'pointermove', 'keydown', 'wheel', 'input'].forEach((name) => root.addEventListener(name, () => { this.touchedAt = root.performance.now(); if (this.wake) this.wake(); }, { passive: true, capture: true }));
      this.build(); this.bindKeys(); this.commands();
      Device.onChange(() => { this.timeline.redraw(); });
      root.addEventListener('beforeunload', (event) => { if (this.dirty && this.active && this.hasWork) { this.saveNow(); event.preventDefault(); } });
      document.addEventListener('visibilitychange', () => { if (document.hidden && this.dirty) this.saveNow(); });
    }

    get lite() { return Device.lite; }
    get playing() { return this.engine.playing; }
    // Something to hear, and something to keep: files stay in the project when
    // their clips leave the timeline.
    get hasWork() { return this.hasContent || Object.values(this.project.assets).some((asset) => asset.kind !== 'freeze'); }
    get hasContent() { return this.project.tracks.some((track) => track.clips.length || track.frozen); }
    position() { return this.engine.position(); }
    formatDb(value) { return Panels.db(value); }

    // ------------------------------------------------------------------
    // Page
    // ------------------------------------------------------------------
    build() {
      const top = (label, items) => { const node = el('button.st-menu-button', { text: label, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => Ui.menu(items(), { anchor: node }) }); return node; };
      this.nameButton = el('button.st-project', { translate: 'no', title: 'Rename project', onclick: () => this.run('rename') }); this.saveState = el('small.st-save', { role: 'status' });
      this.undoButton = iconButton('undo-2', 'Undo', () => this.run('undo'), { className: 'st-icon st-history' }); this.redoButton = iconButton('redo-2', 'Redo', () => this.run('redo'), { className: 'st-icon st-history' });
      this.taskNode = el('div.st-task', { role: 'status', hidden: true }); this.toast = el('div.st-toast', { role: 'status', 'aria-live': 'polite', hidden: true }); this.live = el('div.sr-only', { 'aria-live': 'polite' });
      const modes = el('div.editor-mode-toggle', { role: 'group', 'aria-label': 'Editor mode' }, el('button', { 'aria-label': 'Simple mode', 'aria-pressed': 'false', onclick: () => this.leave() }, icon('layout-template'), el('span', { text: 'Simple' })), el('button', { 'aria-label': 'Studio mode', 'aria-pressed': 'true' }, icon('sliders-horizontal'), el('span', { text: 'Studio' })));
      // One button on a phone, where three do not fit.
      const allMenus = iconButton('menu', 'Menu', () => Ui.menu([{ title: 'File' }, ...this.fileMenu(), { title: 'Edit' }, ...this.editMenu(), { title: 'Tools' }, ...this.toolsMenu(), { title: 'View' }, ...this.viewMenu()], { anchor: allMenus }), { className: 'st-icon st-all-menus' });
      const header = el('header.st-top', {}, el('a.st-home', { href: '../', 'aria-label': 'Audio Editor home' }, el('img', { src: '../favicon.svg?v=2', alt: '', width: 28, height: 28 })), allMenus,
        el('div.st-title', {}, this.nameButton, this.saveState), el('nav.st-menus', { 'aria-label': 'Menus' }, top('File', () => this.fileMenu()), top('Edit', () => this.editMenu()), top('Tools', () => this.toolsMenu()), top('View', () => this.viewMenu())), this.undoButton, this.redoButton, el('span.st-space'), this.taskNode, modes, iconButton('settings', 'Settings', () => document.getElementById('settingsBtn').click()), el('button.st-export', { 'aria-label': 'Export', onclick: () => this.run('export') }, icon('download'), el('span', { text: 'Export' })));
      const transportButton = (name, label, command, className) => { const node = el(`button.st-transport-btn${className || ''}`, { title: label, 'aria-label': label, data: { command }, onclick: () => this.run(command) }, icon(name)); return node; };
      this.playButton = el('button.st-transport-btn.play.solid.tinted', { 'aria-label': 'Play', onclick: () => this.run('play') }, el('span.icon-swap', { data: { show: 'play' } }, icon('play'), icon('pause')));
      this.recordButton = transportButton('circle', 'Record', 'record', '.record'); this.recordMore = iconButton('chevron-down', 'Recording options', () => this.run('recordOptions'), { className: 'st-icon narrow st-record-more' }); this.loopButton = transportButton('repeat', 'Loop', 'loop'); this.clickButton = transportButton('metronome', 'Metronome', 'metronome'); press(this.clickButton, false);
      this.clock = el('button.st-clock', { title: 'Go to a time', 'aria-label': 'Position. Press to go to a time.', onclick: () => this.run('goto') }); this.clockSmall = el('small', { translate: 'no' }); this.clockMain = el('strong', { translate: 'no' }); this.clock.append(this.clockMain, this.clockSmall);
      this.bpm = field({ label: 'BPM', inputmode: 'decimal', maxlength: 6, parse: (text) => { const value = parseFloat(text.replace(',', '.')); return value >= 20 && value <= 400 ? Math.round(value * 100) / 100 : null; }, onCommit: (value) => this.edit('Tempo', (project) => { project.bpm = value; }) }); this.bpm.classList.add('st-bpm');
      this.monitor = Ui.slider({ label: 'Monitor Volume', hideLabel: true, min: 0, max: 150, step: 1, value: read('audio-editor-studio-monitor', 100), reset: 100, format: (v) => `${Math.round(v)}%`, onInput: (v, done) => { this.engine.setVolume(v / 100); if (done) write('audio-editor-studio-monitor', v); } }); this.engine.setVolume(read('audio-editor-studio-monitor', 100) / 100); this.monitor.title = 'How loud you hear the project. It does not change the export.';
      const side = (name, label, key) => { const node = iconButton(name, label, () => this.togglePane(key)); this.paneButtons = { ...this.paneButtons, [key]: node }; return node; };
      const transport = el('div.st-transport', {}, side('panel-left', 'Media browser', 'browser'), el('div.st-transport-main.solid', {}, transportButton('skip-back', 'Go to the start', 'start'), transportButton('square', 'Stop', 'stop'), this.playButton, this.recordButton, this.recordMore, transportButton('skip-forward', 'Go to the end', 'end'), this.loopButton, this.clock, this.clickButton, this.bpm, el('span.st-monitor', {}, icon('headphones'), this.monitor)), el('div.st-row.st-sides', {}, side('panel-bottom', 'Bottom panel', 'bottom'), side('panel-right', 'Inspector', 'inspector')));
      const tool = (id, name, label) => { const node = iconButton(name, label, () => this.run(id)); return node; };
      this.selectTool = tool('toolSelect', 'mouse-pointer-2', 'Select and move (V)'); this.timeTool = tool('toolTime', 'text-cursor', 'Select time (T)'); this.splitTool = tool('toolSplit', 'scissors', 'Split tool (C)'); this.lineTool = tool('toolEnvelope', 'spline', 'Draw the volume on the clip (E)');
      this.snapButton = tool('snap', 'magnet', 'Snap (N)'); this.rippleButton = tool('ripple', 'fold-horizontal', 'Ripple edit: closing gaps when deleting (R)');
      const snapMore = iconButton('chevron-down', 'Snap options', () => Ui.menu([['grid', 'Snap to grid'], ['clips', 'Snap to clips and markers'], ['playhead', 'Snap to playhead']].map(([key, label]) => ({ label, checked: this.view.snap[key], run: () => { this.view.snap[key] = !this.view.snap[key]; this.saveView(); } })), { anchor: snapMore }), { className: 'st-icon narrow' });
      this.rulerButton = el('button.st-btn', { onclick: () => this.run('ruler') }); this.maxButton = tool('maximize', 'maximize', 'Maximize the timeline');
      this.tools = el('div.st-tools', { role: 'toolbar', 'aria-label': 'Timeline tools' }, Ui.button('Track', () => this.run('addTrack'), { icon: 'plus', title: 'Add track' }), Ui.button('Import', () => this.run('import'), { icon: 'file-music', title: 'Import audio' }), el('span.st-sep'), this.selectTool, this.timeTool, this.splitTool, this.lineTool, el('span.st-sep'), this.snapButton, snapMore, this.rippleButton, el('span.st-sep'), tool('split', 'split', 'Split at the playhead (S)'), tool('delete', 'trash-2', 'Delete'), tool('addMarker', 'flag', 'Add marker, or a region over the selected time (M)'), el('span.st-space'), this.rulerButton, tool('zoomOut', 'zoom-out', 'Zoom out'), tool('zoomIn', 'zoom-in', 'Zoom in'), Ui.button('Fit', () => this.run('fit'), { title: 'Show the whole project' }), this.maxButton);
      this.browserNode = el('aside.st-pane.st-browser', { 'aria-label': 'Media browser' }); this.inspectorNode = el('aside.st-pane.st-inspector', { 'aria-label': 'Inspector' }); this.timelineNode = el('div.st-timeline'); this.panelNode = el('div.st-panel-body', { role: 'tabpanel' });
      this.panelTabs = el('div.st-panel-tabs', { role: 'tablist', 'aria-label': 'Bottom panel' }, PANELS.map(([id, label, name]) => el('button', { role: 'tab', 'aria-label': label, title: label, data: { panel: id }, onclick: () => this.showPanel(this.view.bottom === id ? '' : id) }, icon(name), el('span', { text: label }))), el('span.st-space'), iconButton('chevron-down', 'Hide the panel', () => this.showPanel('')));
      const divider = (key, axis, sign, min, max) => { const node = el(`div.st-divider.${axis}`, { role: 'separator', tabIndex: 0, 'aria-orientation': axis === 'x' ? 'vertical' : 'horizontal', 'aria-label': 'Resize panel' }); const set = (value) => { this.view[key] = Math.round(M.clamp(value, min, Math.min(max, (axis === 'x' ? root.innerWidth : root.innerHeight) * 0.6))); this.layout(); }; node.addEventListener('pointerdown', (event) => { event.preventDefault(); const start = axis === 'x' ? event.clientX : event.clientY; const before = this.view[key]; Ui.drag(event, (next) => set(before + sign * ((axis === 'x' ? next.clientX : next.clientY) - start)), () => this.saveView()); }); node.addEventListener('keydown', (event) => { const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]; if (!by) return; event.preventDefault(); event.stopPropagation(); set(this.view[key] + by * sign * 16); this.saveView(); }); return node; };
      this.bottomNode = el('section.st-bottom', { 'aria-label': 'Bottom panel' }, divider('bottomHeight', 'y', -1, 150, 640), this.panelTabs, this.panelNode);
      this.node = el('div.studio', { id: 'studio' }, header, transport, el('main.st-main', {}, this.browserNode, divider('browserWidth', 'x', 1, 180, 460), el('section.st-center', { 'aria-label': 'Timeline' }, this.tools, this.timelineNode), divider('inspectorWidth', 'x', -1, 220, 460), this.inspectorNode), this.bottomNode, this.toast, this.live);
      this.filePicker = el('input', { type: 'file', hidden: true, multiple: true, accept: 'audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,video/*,.mkv,.mov,.m4v,.webm,.ts,.aepj', onchange: () => { const files = [...this.filePicker.files]; this.filePicker.value = ''; if (files.length) this.importFiles(files); } });
      this.node.append(this.filePicker); document.body.append(this.node);
      this.timeline = new root.StudioTimeline(this, this.timelineNode); this.browser = new Panels.Browser(this, this.browserNode); this.inspector = new Panels.Inspector(this, this.inspectorNode);
      const bodies = { mixer: Panels.Mixer, effects: Panels.Rack, analysis: Panels.Analysis, automation: Panels.Automation, clip: Panels.ClipEditor, ai: Panels.AiPanel };
      this.panels = Object.fromEntries(Object.entries(bodies).map(([id, Body]) => { const node = el(`div.st-panel.${id}`, { hidden: true }); this.panelNode.append(node); return [id, new Body(this, node)]; }));
      this.fillEmpty(); this.layout();
    }

    layout() {
      const { view, node } = this; const narrow = root.innerWidth < 900;
      node.style.setProperty('--browser', `${view.browserWidth}px`); node.style.setProperty('--inspector', `${view.inspectorWidth}px`); node.style.setProperty('--bottom', `${view.bottomHeight}px`);
      node.classList.toggle('no-browser', !view.browser || (view.max && !narrow)); node.classList.toggle('no-inspector', !view.inspector || (view.max && !narrow)); node.classList.toggle('no-bottom', !view.bottom || view.max);
      press(this.paneButtons.browser, view.browser && !view.max); press(this.paneButtons.inspector, view.inspector && !view.max); press(this.paneButtons.bottom, view.bottom && !view.max); press(this.maxButton, view.max);
      this.panelTabs.querySelectorAll('[data-panel]').forEach((tab) => { const on = tab.dataset.panel === view.bottom && !view.max; tab.setAttribute('aria-selected', String(on)); });
      Object.entries(this.panels).forEach(([id, panel]) => { panel.node.hidden = id !== view.bottom; });
      press(this.snapButton, view.snap.on); press(this.rippleButton, view.ripple); [['select', this.selectTool], ['time', this.timeTool], ['split', this.splitTool], ['envelope', this.lineTool]].forEach(([id, node]) => press(node, this.timeline.tool === id)); this.rulerButton.textContent = view.musical ? 'Bars' : 'Time'; this.rulerButton.title = 'Show time or bars and beats';
      this.timeline.redraw();
    }
    saveView() { const { max, lane, ...rest } = this.view; if (root.innerWidth < 900) { delete rest.browser; delete rest.inspector; } write(VIEW_KEY, rest); }
    viewChanged() { if (this.view.bottom === 'automation') this.panels.automation.draw(); }
    togglePane(key) {
      if (this.view.max) this.view.max = false; else if (key === 'bottom') this.view.bottom = this.view.bottom ? '' : this.lastPanel || 'mixer'; else { this.view[key] = !this.view[key]; if (root.innerWidth < 900 && this.view[key]) this.view[key === 'browser' ? 'inspector' : 'browser'] = false; }
      this.layout(); this.saveView(); this.refresh();
    }
    showPanel(id, focus) { if (id) this.lastPanel = id; this.view.bottom = id; if (id) this.view.max = false; this.layout(); this.saveView(); this.refreshPanel(); if (id && focus) { const tab = this.panelTabs.querySelector(`[data-panel="${id}"]`); if (tab) tab.focus(); } }
    setZoomY(value) { this.view.zoomY = M.clamp(value, 0.45, 3); this.timeline.refresh(); this.saveView(); }

    // What the timeline shows before there is any audio.
    fillEmpty() {
      const song = this.host.simpleSong(); const { empty } = this.timeline;
      empty.replaceChildren(icon('audio-waveform'), el('h2', { text: 'Drop your audio here' }), el('p', { text: 'Several files at once, on as many tracks as you need. Free, open source and 100% local, AI included.' }),
        el('div.st-row', {}, el('button.st-primary', { text: 'Choose audio', onclick: () => this.run('import') }), song ? Ui.button(`Bring ${song.name} from Simple Mode`, () => this.bringSong()) : null, Ui.button('Try it with a demo', () => this.demo()), Ui.button('Record', () => this.run('record'), { icon: 'mic' })),
        !this.project.tracks.length && !Object.keys(this.project.assets).length && this.recent.filter((item) => item.id !== this.project.id && worth(item)).length ? el('div.st-recent', {}, el('h3', { text: 'Continue a project' }), this.recent.filter((item) => item.id !== this.project.id && worth(item)).slice(0, 4).map((item) => el('button', { onclick: () => this.openProject(item.id) }, el('strong', { text: item.name, translate: 'no' }), el('small', { text: `${new Date(item.savedAt).toLocaleString(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' })}, ${M.formatTime(item.length, false)}`, translate: 'no' })))) : '');
    }

    // ------------------------------------------------------------------
    // Coming and going
    // ------------------------------------------------------------------
    async enter() {
      this.active = true; this.node.hidden = false; document.body.classList.add('studio-mode');
      this.loop(); this.fillEmpty(); this.refresh(); this.timeline.fit();
      await this.loadRecent();
      // Reloading the page goes on where it stopped, unless heavy work is what
      // closed it: then the project waits in the list.
      if (!this.entered) { this.entered = true; const last = read(LAST_KEY); if (last && !this.hasWork && !root.AudioEditorDevice.crashed && this.recent.some((item) => item.id === last && worth(item))) await this.openProject(last); }
    }
    exit() { this.engine.stop(); this.engine.rest(); this.active = false; root.cancelAnimationFrame(this.loopFrame); root.clearTimeout(this.resting); this.resting = 0; this.node.hidden = true; document.body.classList.remove('studio-mode'); if (this.dirty) this.saveNow(); }

    async leave() {
      if (this.engine.recording) return;
      if (this.jobs.length) { this.message('Wait for the current task to finish, or cancel it.', 'error'); return; }
      if (!this.hasContent) { this.host.setMode('simple'); return; }
      const one = this.selection.size === 1;
      const answer = await dialog({ title: 'Switch to Simple Mode', text: 'Your project stays saved here, with all its tracks. Simple Mode edits one file at a time, so you can also take something with you.', actions: [['', 'Cancel'], ...(one ? [['clip', 'Take the selected clip']] : []), ['mix', 'Take a copy of the mix'], ['only', 'Just switch', true]] });
      if (answer === 'only') this.host.setMode('simple'); else if (answer === 'clip') this.run('clipToSimple'); else if (answer === 'mix') this.mixToSimple();
    }

    // ------------------------------------------------------------------
    // Drawing loop
    // ------------------------------------------------------------------
    onFrame(listener) { this.frames.push(listener); }
    loop() {
      let last = 0;
      const step = (now) => {
        const gap = now - last; if (gap < (this.lite ? 60 : 15)) { this.loopFrame = root.requestAnimationFrame(step); return; }
        // Stopped, nothing falling on the meters and nobody touching anything:
        // four looks a second are enough.
        const quiet = !this.playing && !this.recording && !this.stale && !this.timeline.dirty && now - this.touchedAt > 1500;
        this.asleep = quiet; this.resting = quiet || this.lite ? root.setTimeout(wake, quiet ? 250 : 50) : 0; if (!this.resting) this.loopFrame = root.requestAnimationFrame(step);
        last = now;
        if (this.stale) { this.stale = false; this.refresh(); }
        this.levels.forEach((level) => { const drop = Math.min(100, gap) * 0.032; for (let i = 0; i < 2; i++) { level.shown[i] = Math.max(-90, level.shown[i] - drop); level.rmsShown[i] = Math.max(-90, level.rmsShown[i] - drop); } });
        this.frames.forEach((listener) => listener());
        this.timeline.meters(this.levels); this.showClock();
        const panel = this.view.bottom && !this.view.max && this.panels[this.view.bottom]; if (panel) panel.frame();
      };
      const wake = () => { this.resting = 0; root.cancelAnimationFrame(this.loopFrame); this.loopFrame = root.requestAnimationFrame(step); };
      this.wake = () => { if (this.resting && this.active && this.asleep) { root.clearTimeout(this.resting); wake(); } };
      root.clearTimeout(this.resting); wake();
    }
    showClock() {
      const at = this.position(); const time = M.formatTime(at); const bars = M.formatBars(this.project, at); const [main, small] = this.view.musical ? [bars, time] : [time, bars];
      if (this.clockMain.textContent !== main) { this.clockMain.textContent = main; this.clockSmall.textContent = small; }
    }
    meter(id, data) {
      const old = this.levels.get(id) || { shown: [-90, -90], rmsShown: [-90, -90], top: -Infinity }; for (let i = 0; i < 2; i++) { const peak = shareDb(data.peak[i]); old.shown[i] = Math.max(old.shown[i], peak); old.rmsShown[i] = Math.max(old.rmsShown[i], shareDb(data.rms[i])); if (peak > old.top) old.top = peak > -110 ? peak : old.top; }
      if (data.loudness) Object.assign(old, data.loudness, { truePeak: data.loudness.truePeak > 0 ? 20 * Math.log10(data.loudness.truePeak) : -Infinity });
      this.levels.set(id, old);
      if (id === 'master' && this.playing && Math.max(data.peak[0], data.peak[1]) > 1.001 && !this.clipWarned && !this.project.master.limiter.enabled) { this.clipWarned = true; this.message('The mix is clipping. Lower some tracks, or turn on the master limiter.', 'error', 9000, { label: 'Turn on', run: () => this.edit('Master limiter', (project) => { project.master.limiter.enabled = true; }) }); }
    }
    resetPeak(id) { const level = this.levels.get(id); if (level) level.top = -Infinity; }
    resetLoudness() { this.engine.resetLoudness(); const level = this.levels.get('master'); if (level) { level.integrated = level.short = level.momentary = level.truePeak = -Infinity; } }

    message(text, type, timeout, action) {
      root.clearTimeout(this.toastTimer); this.toast.dataset.type = type || 'info'; this.toast.replaceChildren(el('span', { text }), action ? el('button', { text: action.label, onclick: () => { this.toast.hidden = true; action.run(); } }) : '', iconButton('x', 'Close', () => { this.toast.hidden = true; })); this.toast.hidden = false;
      if (type === 'error') Device.logError(text);
      if (timeout !== 0) this.toastTimer = root.setTimeout(() => { this.toast.hidden = true; }, timeout || (type === 'error' ? 7000 : 3500));
    }
    announce(text) { this.live.textContent = text; }
    fail(error, fallback) { if (error && error.cancelled) return; const text = String((error && error.message) || ''); if (error instanceof RangeError || /allocation|out of memory|not enough memory/i.test(`${error && error.name} ${text}`)) { Device.forceLite(); this.message('This device ran out of memory for this step. Your project is still open. Freeze tracks, remove unused files or close other tabs.', 'error', 0); } else this.message(text || fallback || 'Something went wrong. Try again.', 'error', 9000); }

    // ------------------------------------------------------------------
    // Tasks: one at a time, with progress and Cancel
    // ------------------------------------------------------------------
    task(label, work) {
      const controller = new AbortController(); const job = { label, controller, share: null, text: '' };
      this.jobs.push(job); this.showTask();
      const go = async () => {
        if (controller.signal.aborted) throw Object.assign(new Error('Cancelled.'), { cancelled: true });
        this.host.mark('studio');
        return work((share, text) => { job.share = share; if (text !== undefined) job.text = text; this.showTask(); }, controller.signal);
      };
      const result = this.queue.then(go, go);
      this.queue = result.catch(() => {});
      return result.finally(() => { this.jobs = this.jobs.filter((item) => item !== job); if (!this.jobs.length) this.host.mark(''); this.showTask(); });
    }
    showTask() {
      const [job] = this.jobs; this.taskNode.hidden = !job; if (!job) { this.taskNode.replaceChildren(); this.taskShown = null; return; }
      if (this.taskShown !== job) { this.taskShown = job; this.taskText = el('span'); this.taskBar = el('progress', { max: 1, 'aria-label': 'Progress' }); this.taskMore = el('small', { translate: 'no' }); this.taskNode.replaceChildren(this.taskText, this.taskMore, this.taskBar, iconButton('x', 'Cancel', () => { job.controller.abort(); if (job.cancel) job.cancel(); job.text = 'Cancelling...'; this.showTask(); })); }
      const text = job.text || job.label; if (this.taskText.textContent !== text) this.taskText.textContent = text; this.taskMore.textContent = this.jobs.length > 1 ? `+${this.jobs.length - 1}` : ''; if (Number.isFinite(job.share)) this.taskBar.value = job.share; else this.taskBar.removeAttribute('value');
    }

    // ------------------------------------------------------------------
    // Changing the project
    // ------------------------------------------------------------------
    // `key` joins quick changes of the same control into one undo step.
    edit(label, change, key) {
      if (this.engine.recording) { this.message('Stop the recording first.', 'error'); return undefined; }
      this.history.push(this.project, label, key);
      let result;
      try { result = change(this.project); } catch (error) { const back = this.history.undo(this.project); if (back) this.project = back.project; this.fail(error); return undefined; }
      this.changed(); return result;
    }
    beginDrag(label) { this.dragState = { label, base: JSON.stringify(this.project), selection: new Set(this.selection) }; }
    // Every step starts again from the project as it was, so nothing adds up.
    dragTo(change) { if (!this.dragState) return; this.project = JSON.parse(this.dragState.base); change(this.project); this.timeline.refresh(); this.stale = true; }
    endDrag(keep) {
      const state = this.dragState; this.dragState = null; if (!state) return;
      if (!keep) { this.project = JSON.parse(state.base); this.selection = state.selection; this.refresh(); return; }
      const after = this.project; this.project = JSON.parse(state.base); this.history.push(this.project, state.label); this.project = after; this.changed();
    }
    changed() { this.dirty = true; this.project.updatedAt = Date.now(); this.engine.sync(this.project); this.stale = true; this.prune(); this.queueSave(); }
    // Forgets selected things that are gone.
    prune() {
      [...this.selection].forEach((id) => { if (!M.find(this.project, id)) this.selection.delete(id); });
      if (this.selectedTrack !== 'master' && !M.trackOf(this.project, this.selectedTrack)) this.selectedTrack = this.project.tracks.length ? this.project.tracks[0].id : 'master';
      if (this.range) { this.range.tracks = this.range.tracks.filter((id) => M.trackOf(this.project, id)); if (!this.range.tracks.length) this.range = null; }
    }
    travel(way) {
      if (this.engine.recording || this.dragState) return; const step = this.history[way](this.project); if (!step) return;
      this.project = step.project; this.dirty = true; this.engine.sync(this.project); this.prune(); this.refresh(); this.queueSave();
      this.bank.ensure(M.usedAssets(this.project)).then(() => this.refresh());
      this.announce(way === 'undo' ? 'Undone' : 'Redone');
    }

    refresh() {
      const bare = !this.project.tracks.length && !Object.keys(this.project.assets).length; if (bare !== this.bare) { this.bare = bare; this.fillEmpty(); }
      if (!this.active || !this.timeline) return;
      const { project } = this; if (this.nameButton.textContent !== project.name) this.nameButton.textContent = project.name;
      document.title = `${project.name} - Audio Editor`; this.undoButton.disabled = !this.history.past.length; this.redoButton.disabled = !this.history.future.length;
      press(this.loopButton, project.loop.on && project.loop.end > project.loop.start); this.bpm.set(String(project.bpm));
      this.timeline.refresh(); if (!this.node.classList.contains('no-browser')) this.browser.refresh(); if (!this.node.classList.contains('no-inspector')) this.inspector.refresh(); this.refreshPanel();
    }
    refreshPanel() { if (this.active && this.view.bottom && !this.view.max) this.panels[this.view.bottom].refresh(); }

    // ---------------- Selection ----------------
    selectClips(ids) { this.selection = new Set(ids); this.stale = true; this.timeline.redraw(); }
    toggleClip(id) { if (this.selection.has(id)) this.selection.delete(id); else this.selection.add(id); this.stale = true; this.timeline.redraw(); }
    selectTrack(id, keep) { if (!keep) { this.selection.clear(); this.range = null; } this.selectedTrack = id; this.stale = true; this.timeline.redraw(); }
    setRange(range) { this.range = range; this.timeline.redraw(); }

    // What the inspector and the rack are about: a clip, a track or the master.
    owner(project) {
      const own = project || this.project;
      if (this.selection.size) { const found = M.find(own, [...this.selection][0]); if (found) return { kind: 'clip', id: found.clip.id, name: found.clip.name, item: found.clip }; }
      return this.stripOwner(own);
    }
    stripOwner(project) { const own = project || this.project; const track = M.trackOf(own, this.selectedTrack); return track ? { kind: 'track', id: track.id, name: track.name, item: track } : { kind: 'master', id: 'master', name: 'Master', item: own.master }; }
    editOwner(label, change, key) { return this.edit(label, (project) => change(this.owner(project).item, project), key); }

    // ---------------- Automation lanes ----------------
    laneTargets(owner) { const list = [['volume', 'Volume']]; if (owner.id !== 'master') list.push(['pan', 'Pan']); owner.item.fx.forEach((fx) => (FX.AUTOMATABLE[fx.type] || []).forEach((name) => list.push([`fx:${fx.id}:${name}`, `${FX.EFFECTS[fx.type].name}: ${FX.EFFECTS[fx.type].controls[name].label}`]))); return list; }
    laneInfo(item, key) {
      const straight = (min, max, rest, format, step) => ({ rest, format, toShare: (v) => (v - min) / (max - min), fromShare: (s) => min + s * (max - min), round: (v) => M.clamp(Math.round(v / step) * step, min, max) });
      if (key === 'volume') return straight(-60, 12, 0, Panels.db, 0.1); if (key === 'pan') return straight(-100, 100, item.pan || 0, Panels.pan, 1);
      const [, id, name] = key.split(':'); const fx = item.fx.find((other) => other.id === id); const control = fx && FX.EFFECTS[fx.type] && FX.EFFECTS[fx.type].controls[name]; if (!control) return null; const rest = FX.sanitize(fx.type, fx.params)[name];
      if (control.curve !== 'log') return straight(control.min, control.max, rest, control.format, control.step);
      return { rest, format: control.format, toShare: (v) => Math.log(v / control.min) / Math.log(control.max / control.min), fromShare: (s) => control.min * (control.max / control.min) ** s, round: (v) => M.clamp(Math.round(v), control.min, control.max) };
    }
    laneShown(track) { if (this.view.bottom === 'automation' && !this.view.max && track.id === this.selectedTrack) return this.view.lane; return Object.keys(track.automation).find((key) => track.automation[key].on && track.automation[key].points.length) || ''; }

    // ---------------- Tracks ----------------
    addTrack(type) { const track = this.edit(type === 'bus' ? 'Add bus' : 'Add track', (project) => { const made = M.createTrack(project, type || 'audio'); const at = project.tracks.findIndex((item) => item.type === 'bus'); if (type !== 'bus' && at >= 0) project.tracks.splice(at, 0, made); else project.tracks.push(made); return made; }); if (track) { this.selectTrack(track.id); this.refresh(); this.timeline.revealTrack(track.id); } return track; }
    async renameTrack(id) { const track = M.trackOf(this.project, id); const name = await Ui.ask('Rename track', track.name); if (name) this.edit('Rename track', (project) => { M.trackOf(project, id).name = name; }); }
    moveTrack(id, index) { this.edit('Move track', (project) => { const from = project.tracks.findIndex((track) => track.id === id); const [track] = project.tracks.splice(from, 1); project.tracks.splice(index > from ? index - 1 : index, 0, track); }); }
    flagTrack(id, key) { this.edit({ mute: 'Mute', solo: 'Solo', arm: 'Record on this track' }[key], (project) => { const track = M.trackOf(project, id); const value = !track[key]; M.groupOf(project, track).forEach((item) => { if (key !== 'arm' || item.type !== 'bus') item[key] = value; }); }); }
    // Faders of a group move by the same number of decibels.
    setFader(id, value) { this.edit('Volume', (project) => { if (id === 'master') { project.master.volume = value; return; } const track = M.trackOf(project, id); const by = value - track.volume; M.groupOf(project, track).forEach((item) => { item.volume = item === track ? value : M.clamp(item.volume + by, -60, 12); }); }, `volume:${id}`); }
    setTrackSpeed(id, value) { this.edit('Speed of the track', (project) => { const track = M.trackOf(project, id); const factor = value / (track.speed || 1); M.scaleSpeed(project, [id], factor); track.speed = value; }, `speed:${id}`); }
    setProjectSpeed(value) {
      this.edit('Speed of the project', (project) => { const factor = value / (project.speed || 1); M.scaleSpeed(project, project.tracks.map((track) => track.id), factor); project.markers.forEach((marker) => { marker.t = Math.round(marker.t / factor); if (marker.end) marker.end = Math.round(marker.end / factor); }); Object.values(project.master.automation).forEach((lane) => lane.points.forEach((point) => { point.t = Math.round(point.t / factor); })); project.loop.start = Math.round(project.loop.start / factor); project.loop.end = Math.round(project.loop.end / factor); project.bpm = M.clamp(Math.round(project.bpm * factor * 100) / 100, 20, 400); project.speed = value; }, 'speed:project');
    }

    // ---------------- Effects and presets ----------------
    addEffect(type) { this.editOwner('Add effect', (item) => { item.fx.push(FX.create(type)); }); if (this.view.bottom !== 'effects' && root.innerHeight > 620) this.showPanel('effects'); }
    removeEffect(id) { this.editOwner('Remove effect', (item) => { item.fx = item.fx.filter((fx) => fx.id !== id); if (item.automation) Object.keys(item.automation).forEach((key) => { if (key.startsWith(`fx:${id}:`)) delete item.automation[key]; }); }); }
    moveEffect(id, by) { this.editOwner('Move effect', (item) => { const from = item.fx.findIndex((fx) => fx.id === id); const [fx] = item.fx.splice(from, 1); item.fx.splice(M.clamp(from + by, 0, item.fx.length), 0, fx); }); }
    effectMenu(anchor) { Ui.menu(Object.entries(FX.GROUPS).flatMap(([group, title]) => [{ title }, ...Object.entries(FX.EFFECTS).filter(([, effect]) => effect.group === group).map(([type, effect]) => ({ label: effect.name, run: () => this.addEffect(type) }))]), { anchor }); }
    presetMenu(anchor) { const own = this.host.userPresets(); Ui.menu([...(own.length ? [{ title: 'My Presets' }, ...own.map((preset) => ({ label: preset.name, own: true, run: () => this.applyPreset(`own:${preset.id}`) })), { title: 'Factory presets' }] : []), ...Object.entries(this.host.presets).map(([id, preset]) => ({ label: preset.label, run: () => this.applyPreset(id) }))], { anchor }); }

    // Presets of the simple editor. On a clip, speed and pitch belong to the
    // clip. On a track they become the speed of the track and a live pitch.
    applyPreset(id, targetId) {
      const mine = id.startsWith('own:') && this.host.userPresets().find((preset) => preset.id === id.slice(4)); const preset = mine ? mine.effects : this.host.presets[id]; if (!preset) return; const name = mine ? mine.name : preset.label;
      const fresh = () => FX.fromEffects(preset);
      const clips = targetId ? (M.find(this.project, targetId) ? [targetId] : []) : [...this.selection]; const strip = targetId && M.trackOf(this.project, targetId) ? targetId : this.selectedTrack;
      this.edit(`Preset: ${name}`, (project) => {
        if (clips.length) { clips.forEach((clipId) => { const found = M.find(project, clipId); if (!found || found.track.locked || found.clip.locked) return; const sound = fresh(); found.clip.fx = sound.chain; found.clip.pitch = Math.round(sound.pitch); found.clip.fineTune = M.clamp(Math.round((sound.pitch - Math.round(sound.pitch)) * 100 + sound.fineTune), -100, 100); M.setTiming(found.clip, { speed: sound.speed }); }); return; }
        const sound = fresh(); const item = M.trackOf(project, strip) || project.master; item.fx = sound.chain; const pitch = sound.pitch + sound.fineTune / 100; if (Math.abs(pitch) > 0.01) item.fx.unshift(FX.create('pitch', { semitones: pitch }));
        if (item === project.master) return; item.pan = sound.pan; const factor = sound.speed / (item.speed || 1); if (item.type !== 'bus' && Math.abs(factor - 1) > 0.001) { M.scaleSpeed(project, [item.id], factor); item.speed = sound.speed; }
      });
      if (!mine && preset.colors) this.host.setColors(preset.colors);
      this.message(`${name} applied.`, 'success', 2200);
    }
    dropOn(effect, preset, targetId) { const found = M.find(this.project, targetId); if (found) { this.selectClips([targetId]); this.selectTrack(found.track.id, true); } else if (targetId) this.selectTrack(targetId); if (effect && FX.EFFECTS[effect]) this.addEffect(effect); else if (preset) this.applyPreset(preset); }
    chainMenu(anchor) {
      const chains = read(CHAIN_KEY, []); const { item } = this.owner(); const use = (chain) => this.editOwner(`Chain: ${chain.name}`, (own) => { own.fx = chain.fx.filter((fx) => FX.EFFECTS[fx.type]).map((fx) => ({ ...FX.create(fx.type, fx.params), enabled: fx.enabled !== false })); });
      Ui.menu([{ label: 'Save these effects as a chain', enabled: item.fx.length > 0, run: async () => { const name = await Ui.ask('Name of the chain', ''); if (!name) return; write(CHAIN_KEY, [...read(CHAIN_KEY, []).filter((chain) => chain.name !== name), { name, fx: this.owner().item.fx.map(({ type, enabled, params }) => ({ type, enabled, params })) }]); this.message('Effect chain saved on this device.', 'success'); } }, { label: 'Copy to all selected clips', enabled: this.selection.size > 1, run: () => this.run('spreadEffects') }, { label: 'Import presets', run: () => this.host.importPresets() }, { label: 'Export presets', run: () => this.host.exportPresets() }, { label: 'Remove all effects', enabled: item.fx.length > 0, danger: true, run: () => this.editOwner('Remove all effects', (own) => { own.fx = []; }) },
        ...(chains.length ? ['-', { title: 'My chains' }, ...chains.map((chain) => ({ label: chain.name, own: true, run: () => use(chain) })), '-', { label: 'Delete a chain', danger: true, run: () => Ui.menu(chains.map((chain) => ({ label: chain.name, own: true, danger: true, run: () => write(CHAIN_KEY, read(CHAIN_KEY, []).filter((other) => other.name !== chain.name)) })), { anchor, replace: true }) }] : [])], { anchor });
    }

    // ------------------------------------------------------------------
    // Audio coming in
    // ------------------------------------------------------------------
    // Decodes at 48 kHz without needing permission to make sound.
    decoder() { if (!this.offline) this.offline = new root.OfflineAudioContext(2, 1, RATE); return this.offline; }
    async decode(file) {
      const bytes = await file.arrayBuffer();
      try { return await new root.OfflineAudioContext(2, 1, RATE).decodeAudioData(bytes); } catch (error) {
        if (error instanceof RangeError) throw error;
        if (/flac/i.test(file.type) || /\.flac$/i.test(file.name)) return this.host.decodeFlac(await file.arrayBuffer());
        throw new Error(`${file.name} could not be opened. The file may be damaged, or this browser does not support its format.`);
      }
    }
    addAsset(buffer, values) { const id = M.uid('a'); this.bank.add(id, buffer); const asset = { id, name: 'Audio', kind: 'file', frames: Math.round(buffer.duration * RATE), channels: buffer.numberOfChannels, ...values }; this.project.assets[id] = asset; return asset; }

    async importFiles(files, options) {
      const project = files.find((file) => /\.aepj$/i.test(file.name)); if (project) { this.host.openProjectFile(project); return; }
      const songs = files.filter((file) => (file.type || '').startsWith('audio/') || /\.(mp3|wav|wave|ogg|oga|m4a|aac|flac)$/i.test(file.name) || this.host.core.isVideoFile(file)); if (!songs.length) { this.message('Choose an audio file (MP3, WAV, FLAC, M4A, AAC or OGG) or a video (MP4, MOV, MKV or WebM).', 'error'); return; }
      const where = options || {}; let chain = false;
      if (songs.length > 1) { const answer = await dialog({ title: `Import ${songs.length} files`, text: 'How should they go on the timeline?', actions: [['', 'Cancel'], ['chain', 'One after another'], ['stack', 'One track each', true]] }); if (!answer) return; chain = answer === 'chain'; }
      const made = []; const failed = [];
      if (songs.some((file) => this.host.core.isVideoFile(file))) {
        try {
          await this.task('Taking the sound out of the video', async (report, signal) => {
            const all = songs.splice(0); let done = 0;
            for (const file of all) {
              if (!this.host.core.isVideoFile(file)) { songs.push(file); continue; }
              try { songs.push(await this.host.extractSound(file, { signal, onProgress: (share) => report((done + share) / all.length) })); } catch (error) { if (error.cancelled) throw error; failed.push(error.message); }
              done += 1;
            }
          });
        } catch (error) { this.fail(error); return; }
        if (!songs.length) { this.message(failed[0], 'error', 9000); return; }
      }
      if (!(await this.enoughMemory(songs))) return;
      await this.task(songs.length > 1 ? 'Importing audio' : `Importing ${songs[0].name}`, async (report, signal) => {
        for (let i = 0; i < songs.length && !signal.aborted; i++) {
          report(i / songs.length);
          try { const buffer = await this.decode(songs[i]); if (!buffer.length) throw new Error('empty'); made.push([songs[i], buffer]); } catch (error) { if (error instanceof RangeError) throw error; failed.push(error.message); }
        }
      }).catch((error) => this.fail(error));
      if (failed.length) this.message(failed[0], 'error', 9000);
      if (!made.length) return;
      const first = !this.hasContent; const at = where.at === undefined ? Math.round(this.position()) : where.at; const ids = [];
      this.edit('Import audio', (target) => {
        let track = where.track && M.trackOf(target, where.track); if (track && (track.type === 'bus' || track.locked || track.frozen)) track = null; let cursor = at; let row = track ? target.tracks.indexOf(track) : -1;
        made.forEach(([file, buffer], index) => {
          const asset = this.addAsset(buffer, { name: file.name.replace(/\.[^.]+$/, '') || file.name, fileName: file.name }); this.files = this.files || new Map(); this.files.set(asset.id, file);
          if (!track || (!chain && index)) { track = null; const next = row >= 0 && !chain ? target.tracks[row] : null; track = next && next.type !== 'bus' && !next.locked && !next.frozen && !next.clips.length ? next : this.freeTrack(target, chain ? '' : asset.name, cursor, asset.frames, index > 0); }
          const clip = M.createClip(asset, cursor); this.roomFor(track, asset); track.clips.push(clip); M.sortClips(track); ids.push(clip.id); if (chain) cursor += clip.length; else { row = target.tracks.indexOf(track) + 1; if (row >= target.tracks.length) row = -1; }
        });
      });
      this.selectClips(ids); const found = M.find(this.project, ids[0]); if (found) this.selectTrack(found.track.id, true); this.refresh(); if (first) this.timeline.fit(); Store.protect();
    }

    // An empty audio track, or a new one named after the file.
    // Two channels need more room than one, unless someone already chose a height.
    roomFor(track, asset) { if (asset.channels > 1 && track.height === 92) track.height = 128; }
    freeTrack(project, name, at, length, fresh) {
      const selected = !fresh && M.trackOf(project, this.selectedTrack); const free = (track) => track.type !== 'bus' && !track.locked && !track.frozen && !track.clips.some((clip) => clip.start < at + length && M.clipEnd(clip) > at);
      if (selected && free(selected)) { if (!selected.clips.length && /^(?:Track|Faixa) \d+$/.test(selected.name) && name) selected.name = name.slice(0, 60); return selected; }
      const empty = project.tracks.find((track) => track.type !== 'bus' && !track.clips.length && !track.locked && !track.frozen); const track = empty || M.createTrack(project, 'audio');
      if (!empty) { const bus = project.tracks.findIndex((item) => item.type === 'bus'); if (bus >= 0) project.tracks.splice(bus, 0, track); else project.tracks.push(track); } if (name) track.name = name.slice(0, 60); return track;
    }

    // Decoded audio takes about 23 MB per stereo minute.
    async enoughMemory(files) {
      let seconds = 0; for (const file of files) seconds += await this.host.readDuration(file); const now = this.bank.memory().audio; const bytes = seconds * RATE * 8; if ((now + bytes) * 1.4 < Device.budgets.audioWarning) return true;
      return this.host.confirm({ title: 'This is a lot of audio for this device', text: `These files need about ${Math.round(bytes / 1e6)} MB of memory once open, on top of the ${Math.round(now / 1e6)} MB in use. The page may become slow or close.`, confirm: 'Import anyway' });
    }

    // A file without clips is only read when someone asks for it.
    async fetchAudio(id) {
      const failed = await this.bank.ensure([id]); this.refresh(); if (failed.length) this.message('This audio file is missing. Its clips stay silent.', 'error', 0); return !failed.length;
    }

    placeAsset(id, at, trackId) {
      const asset = this.project.assets[id]; if (!asset) return; const start = at === undefined ? Math.round(this.position()) : at;
      const made = this.edit('Add to the timeline', (project) => { let track = trackId && M.trackOf(project, trackId); if (!track || track.type === 'bus' || track.locked || track.frozen) track = this.freeTrack(project, asset.name, start, asset.frames, Boolean(trackId === '')); const clip = M.createClip(asset, start); this.roomFor(track, asset); track.clips.push(clip); M.sortClips(track); return { clip: clip.id, track: track.id }; });
      if (made) { this.selectClips([made.clip]); this.selectTrack(made.track, true); this.fetchAudio(id); }
    }
    async renameAsset(id) { const name = await Ui.ask('Rename file', this.project.assets[id].name); if (name) this.edit('Rename file', (project) => { project.assets[id].name = name; }); }
    selectAssetClips(id) { const ids = []; M.eachClip(this.project, (clip) => { if (clip.assetId === id) ids.push(clip.id); }); this.selectClips(ids); if (ids.length) this.timeline.reveal(M.find(this.project, ids[0]).clip.start); }
    async saveAsset(id) { if (!(await this.fetchAudio(id))) return; const buffer = this.bank.buffer(id); if (buffer) this.host.download(this.host.exporter.encodeWav(buffer, 24, null), `${this.project.assets[id].name}.wav`); }
    async removeAsset(id) {
      const used = M.usedAssets(this.project).has(id); if (used && !(await this.host.confirm({ title: 'Remove this file?', text: 'Its clips leave the timeline too. You can undo this.', confirm: 'Remove' }))) return;
      this.edit('Remove file', (project) => { project.tracks.forEach((track) => { track.clips = track.clips.filter((clip) => clip.assetId !== id); if (track.frozen && track.frozen.assetId === id) track.frozen = null; }); delete project.assets[id]; });
    }

    async bringSong() {
      const song = this.host.simpleSong(); if (!song) return; const at = Math.round(this.position()); const sound = FX.fromEffects(song.effects);
      const made = this.edit('Bring the song', (project) => { const asset = this.addAsset(song.buffer, { name: song.name }); const track = this.freeTrack(project, song.name, at, asset.frames); const clip = M.createClip(asset, at, { fx: sound.chain, pitch: Math.round(sound.pitch), fineTune: M.clamp(Math.round((sound.pitch - Math.round(sound.pitch)) * 100 + sound.fineTune), -100, 100) }); M.setTiming(clip, { speed: sound.speed }); this.roomFor(track, asset); track.clips.push(clip); return { clip: clip.id, track: track.id }; });
      if (made) { this.selectClips([made.clip]); this.selectTrack(made.track, true); this.refresh(); this.timeline.fit(); }
    }
    async demo() {
      try {
        const response = await root.fetch('../demo/normal.mp3?v=2'); if (!response.ok) throw new Error();
        await this.importFiles([new File([await response.blob()], 'Okie Dokie.mp3', { type: 'audio/mpeg' })], { at: 0 });
      } catch (error) { this.message('The demo song could not be loaded.', 'error'); }
    }

    // ------------------------------------------------------------------
    // Transport and recording
    // ------------------------------------------------------------------
    async play() {
      if (this.engine.recording) { this.stopRecording(); return; }
      if (this.playing) { this.engine.stop(); return; }
      if (!this.hasContent && !this.engine.metronome) { this.message('Import or record some audio first.', 'info'); return; }
      let from = Math.round(this.position()); const end = M.projectEnd(this.project); const { loop } = this.project; if (from >= end - 10 && !this.engine.metronome) from = loop.on && loop.end > loop.start ? loop.start : 0;
      this.startedAt = from; this.levels.forEach((level) => { level.top = -Infinity; }); this.resetLoudness(); this.clipWarned = false;
      try { await this.engine.play(this.project, from); } catch (error) { this.fail(error, 'Audio playback could not start.'); }
    }
    seek(frame, quick) { const at = Math.max(0, Math.round(frame)); if (this.engine.recording) return; if (quick && this.playing) { this.engine.stop(at); this.resume = true; } else if (this.resume && !quick) { this.resume = false; this.engine.start = at; this.engine.play(this.project, at).catch((error) => this.fail(error)); } else this.engine.seek(at).catch((error) => this.fail(error)); this.timeline.moveHead(true); }
    showPlaying() { const playing = this.playing; const swap = this.playButton.querySelector('.icon-swap'); root.AudioEditorMotion.swapIcon(swap, playing ? 'pause' : 'play'); this.playButton.setAttribute('aria-label', playing ? 'Pause' : 'Play'); if (!playing) this.timeline.moveHead(true); }

    async record() {
      if (this.engine.recording) { this.stopRecording(); return; } if (this.starting) return; this.starting = true;
      let targets = this.project.tracks.filter((track) => track.arm && track.type !== 'bus' && !track.locked && !track.frozen).map((track) => track.id);
      if (!targets.length) { const selected = M.trackOf(this.project, this.selectedTrack); const track = selected && selected.type !== 'bus' && !selected.locked && !selected.frozen ? selected : this.addTrack(); if (!track) { this.starting = false; return; } targets = [track.id]; this.edit('Record on this track', (project) => { M.trackOf(project, track.id).arm = true; }); }
      const from = Math.round(this.playing ? this.engine.stop() : this.position()); this.startedAt = from;
      try {
        await this.engine.record(this.project, from, (session, channels) => {
          const take = this.recording; if (!take) return; const step = session.rate / 100; const begun = take.count;
          channels.forEach((channel, c) => { const peaks = take.peaks[c] = take.peaks[c] || []; let peak = take.peak[c] || 0; let count = begun; for (let i = 0; i < channel.length; i++) { const size = Math.abs(channel[i]); if (size > peak) peak = size; if (++count >= step) { peaks.push(peak); peak = 0; count = 0; } } take.peak[c] = peak; take.count = count; }); take.frames = session.frames / session.rate * RATE; this.timeline.redraw();
        }, read(INPUT_KEY, {}));
        this.recording = { from, frames: 0, step: RATE / 100, count: 0, peak: [], peaks: [], tracks: targets }; press(this.recordButton, true); this.node.classList.add('recording'); this.announce('Recording'); this.refresh();
      } catch (error) { this.fail(error); } finally { this.starting = false; }
    }
    // Microphone, channels and a level to look at before recording.
    async recordOptions() {
      if (this.engine.recording) { this.message('Stop the recording first.', 'error'); return; }
      const saved = { device: '', channels: '', ...read(INPUT_KEY, {}) }; let input = null; let timer = 0; let turn = 0; let open = true;
      const bars = [0, 1].map((i) => { const bar = el('b'); const value = el('output', { translate: 'no' }); return { bar, value, top: -Infinity, node: el('div.st-input-level', {}, el('span', { text: i ? 'R' : 'L', translate: 'no' }), el('span.st-input-bar', { 'aria-hidden': 'true' }, bar), value) }; });
      const status = el('p.st-hint', { role: 'status' }); const say = (text) => { if (status.textContent !== text) status.textContent = text; };
      const stop = () => { clearInterval(timer); if (input) { input.stream.getTracks().forEach((track) => track.stop()); input.nodes.forEach((node) => node.disconnect()); if (input.own) input.own.close().catch(() => {}); } input = null; };
      const microphone = Ui.select({ label: 'Microphone', options: [['', 'The one the browser uses']], onChange: (value) => { saved.device = value; change(); } });
      const channels = Ui.select({ label: 'Channels', options: [['', 'As the microphone gives them'], ['mono', 'Mono'], ['stereo', 'Stereo'], ['left', 'Only input 1 (left)'], ['right', 'Only input 2 (right)']], onChange: (value) => { saved.channels = value; change(); } }); channels.set(saved.channels);
      const list = async () => { try { const found = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default' && device.deviceId !== 'communications'); if (saved.device && !found.some((device) => device.deviceId === saved.device)) found.push({ deviceId: saved.device, label: root.AudioEditorI18n.t('Not connected') }); microphone.fill([['', 'The one the browser uses'], ...found.map((device, i) => [device.deviceId, device.label || `${root.AudioEditorI18n.t('Microphone')} ${i + 1}`, true])]); microphone.set(saved.device); } catch (error) {} };
      const listen = async () => {
        const mine = ++turn; stop(); bars.forEach((bar) => { bar.top = -Infinity; }); say('Opening the microphone...');
        try {
          const stream = await this.engine.openInput(saved); if (!open || mine !== turn) { stream.getTracks().forEach((track) => track.stop()); return; }
          const next = { stream, nodes: [], own: null }; input = next; await this.engine.wake(); let ctx = this.engine.ctx; let source;
          try { source = ctx.createMediaStreamSource(stream); } catch (error) { ctx = next.own = new root.AudioContext(); source = ctx.createMediaStreamSource(stream); }
          if (input !== next) return; const wide = ctx.createGain(); const split = ctx.createChannelSplitter(2); const mute = ctx.createGain(); mute.gain.value = 0; wide.channelCount = 2; wide.channelCountMode = 'explicit';
          const ears = [0, 1].map((c) => { const ear = ctx.createAnalyser(); ear.fftSize = 2048; split.connect(ear, c); ear.connect(mute); return ear; }); const chosen = this.engine.pickInput(ctx, source, saved.channels); chosen.connect(wide).connect(split); mute.connect(ctx.destination); next.nodes.push(source, chosen, wide, split, mute, ...ears);
          const settings = stream.getAudioTracks()[0].getSettings ? stream.getAudioTracks()[0].getSettings() : {}; const one = settings.channelCount === 1; const data = new Float32Array(2048); let loud = 0; await list();
          timer = setInterval(() => {
            let most = -Infinity; bars.forEach((bar, c) => { ears[c].getFloatTimeDomainData(data); let peak = 0; for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i])); const db = 20 * Math.log10(peak + 1e-9); bar.top = Math.max(db, bar.top - 1.2); most = Math.max(most, db); bar.bar.style.setProperty('--level', Math.max(0, Math.min(1, (bar.top + 60) / 60)).toFixed(3)); bar.bar.classList.toggle('hot', bar.top > -3); const text = bar.top > -60 ? `${bar.top.toFixed(0)} dB` : '-\u221E dB'; if (bar.value.textContent !== text) bar.value.textContent = text; });
            loud = most > -0.5 ? 40 : Math.max(0, loud - 1); say(loud ? 'Too loud: turn the microphone down, or move away from it.' : one && saved.channels === 'stereo' ? 'This microphone has one channel, so the recording will be mono.' : 'Speak or play. Aim for peaks between -18 and -6 dB.');
          }, 50);
        } catch (error) { if (mine === turn) { stop(); say(error.message); } }
      };
      const change = () => { write(INPUT_KEY, saved); listen(); };
      listen().then(list);
      const answer = await dialog({ title: 'Recording options', body: el('div.st-input', {}, microphone, channels, el('div', { role: 'group', 'aria-label': 'Input level' }, bars.map((bar) => bar.node)), status), actions: [['', 'Close'], ['record', 'Record now', true]] });
      open = false; stop(); if (!this.playing) this.engine.rest(); if (answer === 'record') await this.record();
    }

    async stopRecording() {
      const { recording } = this; if (!recording) return; this.recording = null;
      const take = await this.engine.finishRecording(Number(read(LATENCY_KEY, 0))); press(this.recordButton, false); this.node.classList.remove('recording');
      if (!take || take.channels[0].length < take.rate / 20) { this.refresh(); this.message('Nothing was recorded.', 'error'); return; }
      // What came in before the starting point is trimmed, not thrown away.
      const context = this.engine.ctx; const buffer = context.createBuffer(take.channels.length, take.channels[0].length, take.rate); take.channels.forEach((channel, c) => buffer.copyToChannel(channel, c));
      const early = Math.max(0, recording.from - take.start); const stamp = new Date().toLocaleTimeString(document.documentElement.lang, { hour: '2-digit', minute: '2-digit' });
      const ids = this.edit('Record', (project) => { const asset = this.addAsset(buffer, { name: `${root.AudioEditorI18n.t('Recording')} ${stamp}`, kind: 'recording' }); if (early >= asset.frames - 100) return []; return recording.tracks.map((id) => { const track = M.trackOf(project, id); const clip = M.createClip(asset, Math.max(recording.from, take.start), { offset: early, length: Math.round(asset.frames - early) }); this.roomFor(track, asset); track.clips.push(clip); M.sortClips(track); return clip.id; }); });
      this.selectClips(ids || []); this.engine.start = recording.from; this.timeline.moveHead(true); Store.protect();
    }

    // ------------------------------------------------------------------
    // Making new audio from the project
    // ------------------------------------------------------------------
    renderPart(label, options, project) { return this.task(label, (report, signal) => render(project || M.copy(this.project), { assets: this.bank, tail: true, onProgress: report, signal, ...options })); }
    async freeze() {
      const track = M.trackOf(this.project, this.selectedTrack); if (!track || track.type === 'bus') { this.message('Select an audio track first.', 'info'); return; }
      if (track.frozen) { this.edit('Unfreeze', (project) => { M.trackOf(project, track.id).frozen = null; }); return; } if (!track.clips.length) { this.message('This track is empty.', 'info'); return; }
      try { const buffer = await this.renderPart(`Freezing ${track.name}`, { only: new Set([track.id]), master: false, preFader: true, to: Math.max(...track.clips.map(M.clipEnd)) }); this.edit('Freeze', (project) => { const own = M.trackOf(project, track.id); if (!own) return; const asset = this.addAsset(buffer, { name: own.name, kind: 'freeze' }); own.frozen = { assetId: asset.id }; }); } catch (error) { this.fail(error); }
    }
    async bounce() {
      const track = M.trackOf(this.project, this.selectedTrack); if (!track || track.type === 'bus' || (!track.clips.length && !track.frozen)) { this.message('Select an audio track first.', 'info'); return; } const from = track.frozen ? 0 : Math.min(...track.clips.map((clip) => clip.start)); const to = track.frozen ? this.project.assets[track.frozen.assetId].frames : Math.max(...track.clips.map(M.clipEnd));
      try { const buffer = await this.renderPart(`Rendering ${track.name}`, { only: new Set([track.id]), master: false, from, to }); this.edit('Render to a new track', (project) => { const own = M.trackOf(project, track.id); if (!own) return; const asset = this.addAsset(buffer, { name: own.name, kind: 'bounce' }); const next = M.createTrack(project, 'audio', own.name); next.clips.push(M.createClip(asset, from)); project.tracks.splice(project.tracks.indexOf(own) + 1, 0, next); own.mute = true; own.solo = false; }); } catch (error) { this.fail(error); }
    }
    // ---------------- Stereo ----------------
    // The selected clips, or every clip of the selected track.
    stereoClips() { if (this.selection.size) return [...this.selection]; const track = M.trackOf(this.project, this.selectedTrack); return track ? track.clips.map((clip) => clip.id) : []; }
    eachSide(label, change) { const ids = this.stereoClips(); this.edit(label, (project) => ids.forEach((id) => { const found = M.find(project, id); if (found && !found.track.locked && !found.track.frozen && !found.clip.locked) change(found.clip); })); }
    splitStereo(mono) { const ids = this.stereoClips(); const made = this.edit(mono ? 'Split into two mono tracks' : 'Split stereo into two tracks', (project) => M.splitSides(project, ids, mono)); if (made && made.length) this.selectClips(made); else if (made) { this.dropStep(); this.message('These clips are locked.', 'info'); } }
    // An edit that changed nothing leaves no step to undo.
    dropStep() { this.travel('undo'); this.history.future = []; }
    muteSide(side) { const { range } = this; const ids = this.stereoClips(); this.edit('Mute a channel', (project) => M.muteSide(project, ids, side, range)); this.range = null; }
    evenSides() {
      const Dsp = root.StudioDsp;
      this.eachSide('Normalize each channel', (clip) => {
        const audio = this.clipAudio(clip); if (!audio) return; const flat = { ...clip, sides: M.sidesOf(clip).map((side) => ({ ...side, gain: 0, off: false })) };
        const peaks = M.heard(flat, audio.channels).map((channel) => Dsp.peakOf([channel])); clip.gain = 0;
        M.setSides(clip, (sides) => sides.forEach((side, i) => { if (peaks[i] > 1e-5) side.gain = Math.round(M.clamp(-1 - 20 * Math.log10(peaks[i]), -60, 24) * 10) / 10; }));
      });
    }
    // Two tracks become the left and the right of one: those of the selected
    // clips, or the selected one and the next.
    stereoPair() {
      const lanes = this.project.tracks.filter((track) => track.type === 'audio' && !track.frozen && !track.locked); const chosen = lanes.filter((track) => track.clips.some((clip) => this.selection.has(clip.id)));
      if (chosen.length === 2) return { tracks: chosen, ids: [...this.selection] };
      const at = lanes.findIndex((track) => track.id === (chosen[0] ? chosen[0].id : this.selectedTrack)); if (chosen.length > 2 || at < 0 || at + 1 >= lanes.length) return null;
      const tracks = [lanes[at], lanes[at + 1]]; return tracks.every((track) => track.clips.length) ? { tracks, ids: tracks.flatMap((track) => track.clips.map((clip) => clip.id)) } : null;
    }
    async joinStereo() {
      const pair = this.stereoPair(); if (!pair) { this.message('Select two tracks with audio, or a track that has another one below it.', 'info', 6000); return; }
      const [first, second] = pair.tracks; const keep = first.clips.filter((clip) => pair.ids.includes(clip.id)).map((clip) => clip.id);
      const trial = M.copy(this.project); if (M.joinSides(trial, first.id, second.id, pair.ids)) { this.edit('Make a stereo track', (project) => M.joinSides(project, first.id, second.id, pair.ids)); this.selectClips(keep); this.selectTrack(first.id, true); return; }
      try {
        const clips = pair.tracks.flatMap((track) => track.clips.filter((clip) => pair.ids.includes(clip.id))); const from = Math.min(...clips.map((clip) => clip.start)); const to = Math.max(...clips.map(M.clipEnd)); const parts = [];
        for (const track of pair.tracks) {
          const project = M.copy(this.project); const own = M.trackOf(project, track.id); own.pan = 0; delete own.automation.pan;
          const buffer = await this.renderPart('Making a stereo track', { only: new Set([track.id]), clips: new Set(pair.ids), master: false, from, to, tail: false }, project); const [a, b] = channelsOf(buffer);
          // One side alone keeps its level; two are mixed.
          const [x, y] = [a, b].map((channel) => root.StudioDsp.peakOf([channel])); parts.push(y < 1e-5 ? a : x < 1e-5 ? b : a.map((value, i) => (value + b[i]) / 2));
        }
        const buffer = (this.engine.ctx || this.decoder()).createBuffer(2, Math.max(parts[0].length, parts[1].length), RATE); parts.forEach((part, c) => buffer.copyToChannel(part, c));
        const made = this.edit('Make a stereo track', (project) => {
          const [left, right] = pair.tracks.map((track) => M.trackOf(project, track.id)); if (!left || !right) return null; const name = left.name.replace(/ L$/, '') || left.name; const asset = this.addAsset(buffer, { name, kind: 'bounce' }); const track = M.createTrack(project, 'audio', name); const clip = M.createClip(asset, from); this.roomFor(track, asset); track.clips.push(clip); track.output = left.output; track.color = left.color;
          project.tracks.splice(project.tracks.indexOf(left), 0, track); [left, right].forEach((own) => { own.clips = own.clips.filter((item) => !pair.ids.includes(item.id)); if (!own.clips.length) M.deleteTrack(project, own.id); }); return { clip: clip.id, track: track.id };
        });
        if (made) { this.selectClips([made.clip]); this.selectTrack(made.track, true); }
      } catch (error) { this.fail(error); }
    }
    stereoMenu(at) { Ui.menu([...this.items('swapSides', 'monoSides', 'evenSides', 'muteLeft', 'muteRight', '-', 'splitStereo', 'splitMono', 'joinStereo', '-', 'stereoView')], { replace: true, ...at }); }

    async consolidate() {
      const chosen = [...this.selection].map((id) => M.find(this.project, id)).filter((found) => found && !found.track.locked && !found.track.frozen && !found.clip.locked); if (!chosen.length) { this.message('Select some clips first.', 'info'); return; } const tracks = [...new Set(chosen.map((found) => found.track.id))]; const results = [];
      try {
        for (const id of tracks) { const clips = chosen.filter((found) => found.track.id === id).map((found) => found.clip); const project = M.copy(this.project); const own = M.trackOf(project, id); own.fx = []; own.automation = {}; own.gain = 0; const from = Math.min(...clips.map((clip) => clip.start)); const buffer = await this.renderPart('Making one clip', { only: new Set([id]), clips: new Set(clips.map((clip) => clip.id)), master: false, preFader: true, from, to: Math.max(...clips.map(M.clipEnd)) }, project); results.push({ id, from, buffer, clips }); }
        const ids = this.edit('Make one clip', (project) => results.map(({ id, from, buffer, clips }) => { const track = M.trackOf(project, id); const gone = clips.map((clip) => clip.id); const asset = this.addAsset(buffer, { name: clips[0].name, kind: 'bounce' }); track.clips = track.clips.filter((clip) => !gone.includes(clip.id)); const clip = M.createClip(asset, from); track.clips.push(clip); M.sortClips(track); return clip.id; })); this.selectClips(ids || []);
      } catch (error) { this.fail(error); }
    }

    // The samples a clip uses, at the rate of its file.
    clipAudio(clip) { const buffer = this.bank.buffer(clip.assetId); if (!buffer) return null; const scale = buffer.sampleRate / RATE; const from = Math.floor(clip.offset * scale); const to = Math.min(buffer.length, Math.ceil((clip.offset + M.sourceLength(clip)) * scale)); return { from, sampleRate: buffer.sampleRate, channels: channelsOf(buffer).map((channel) => channel.slice(from, to)) }; }
    normalize() {
      const Dsp = root.StudioDsp; const ids = [...this.selection]; if (!ids.length) { this.message('Select some clips first.', 'info'); return; }
      this.edit('Normalize', (project) => ids.forEach((id) => { const found = M.find(project, id); if (!found || found.clip.locked || found.track.locked) return; const buffer = this.bank.buffer(found.clip.assetId); if (!buffer) return; const scale = buffer.sampleRate / RATE; const from = Math.floor(found.clip.offset * scale); const to = Math.ceil((found.clip.offset + M.sourceLength(found.clip)) * scale); const peak = Dsp.peakOf(M.heard(found.clip, channelsOf(buffer).map((channel) => channel.subarray(from, to)))); if (peak > 1e-5) found.clip.gain = Math.round(M.clamp(-1 - 20 * Math.log10(peak), -60, 24) * 10) / 10; }));
    }
    async findSilence(clip, options) {
      const audio = this.clipAudio(clip); if (!audio) return []; audio.channels = M.heard(clip, audio.channels); const rate = M.clipRate(clip); const total = M.sourceLength(clip);
      try { const { intervals } = await this.bank.workshop.run('silence', { channels: audio.channels, sampleRate: audio.sampleRate, options: { thresholdDb: options.threshold, minimumDuration: options.minimum * rate } }, audio.channels.map((channel) => channel.buffer)); return intervals.map(({ start, end }) => { const a = start / audio.sampleRate * RATE; const b = end / audio.sampleRate * RATE; return (clip.reverse ? [total - b, total - a] : [a, b]).map((value) => value / rate).map((value) => (value < SLIVER ? 0 : value > clip.length - SLIVER ? clip.length : Math.round(value))); }).filter(([from, to]) => to - from > 48).sort((a, b) => a[0] - b[0]); } catch (error) { this.fail(error); return []; }
    }
    async detect() {
      const { item, kind } = this.owner(); if (kind !== 'clip') return; const audio = this.clipAudio(item); if (!audio) return; audio.channels = M.heard(item, audio.channels);
      try {
        const result = await this.task('Listening to the clip', () => this.bank.workshop.run('music', { excerpt: this.host.core.analysisExcerpt(audio, 11025, 90) })); const bpm = result.tempo ? result.tempo * item.speed / item.stretch : 0; const number = Math.round(bpm * 10) / 10;
        const answer = await dialog({ title: 'Tempo and key', text: 'These are estimates from the sound.', body: el('dl.st-facts', {}, el('dt', { text: 'Tempo' }), el('dd', { text: bpm ? `${number} BPM` : 'Unclear' }), el('dt', { text: 'Key' }), el('dd', { text: result.key ? result.key.name : 'Unclear' })), actions: [['', 'Close'], ...(bpm ? [['use', 'Use this tempo in the project', true]] : [])] });
        if (answer === 'use') this.edit('Tempo', (project) => { project.bpm = M.clamp(number, 20, 400); });
      } catch (error) { this.fail(error); }
    }

    async clipToSimple() {
      const { item, kind } = this.owner(); if (kind !== 'clip') { this.message('Select a clip first.', 'info'); return; } const project = M.copy(this.project); const found = M.find(project, item.id); found.track.fx = []; found.track.automation = {}; found.track.gain = 0;
      try { const buffer = await this.renderPart('Preparing the clip', { only: new Set([found.track.id]), clips: new Set([item.id]), master: false, preFader: true, from: item.start, to: M.clipEnd(item) }, project); await this.host.openInSimple(this.host.exporter.encodeWav(buffer, 24, null), item.name); } catch (error) { this.fail(error); }
    }
    async mixToSimple() { try { const buffer = await this.renderPart('Preparing the mix', {}); await this.host.openInSimple(this.host.exporter.encodeWav(buffer, 24, null), this.project.name); } catch (error) { this.fail(error); } }

    // ------------------------------------------------------------------
    // AI
    // ------------------------------------------------------------------
    async withAi(label, clip, work) {
      const audio = this.clipAudio(clip); if (!audio) { this.message('The audio of this clip is still loading.', 'error'); return; }
      await this.saveNow(); this.ai.running = label;
      try { await this.task(label, async (report, signal) => work(audio, { report: (text, percent) => report(Number.isFinite(percent) ? percent / 100 : null, text), signal })); } catch (error) { this.fail(error); } finally { this.ai.running = null; this.ai.version += 1; this.refreshPanel(); }
    }
    aiSplit() { this.toTracks('Splitting into parts', 'Split into parts', 'Song split. Each part is on its own track.', (audio, ui) => this.host.ai.split(audio, ui)); }
    aiVoices() { const only = this.panels.ai.only; this.toTracks('Separating the voices', 'Separate voices', 'Voices separated. Each one is on its own track.', (audio, ui) => this.host.ai.voices(audio, only, ui)); }
    // Puts what a model separated on tracks of their own, under the original.
    toTracks(doing, name, done, separate) {
      const { item: clip, kind } = this.owner(); if (kind !== 'clip') { this.message('Select a clip first.', 'info'); return; }
      this.withAi(doing, clip, async (audio, ui) => {
        const { stems, labels } = await separate(audio, ui); if (!stems) return; const context = this.engine.ctx || this.decoder(); const names = Object.keys(stems);
        const buffers = names.map((name) => { const buffer = context.createBuffer(stems[name].length, stems[name][0].length, audio.sampleRate); stems[name].forEach((channel, c) => buffer.copyToChannel(channel, c)); stems[name] = null; return buffer; }); const start = audio.from / audio.sampleRate * RATE;
        const ids = this.edit(name, (project) => { const found = M.find(project, clip.id); if (!found) return []; const at = project.tracks.indexOf(found.track); const made = names.map((name, index) => { const label = root.AudioEditorI18n.t(labels[name]); const asset = this.addAsset(buffers[index], { name: `${clip.name} - ${label}`, kind: 'stem' }); const track = M.createTrack(project, 'audio', label); const next = M.cloneClip(found.clip); next.assetId = asset.id; next.name = label; next.color = ''; next.offset = Math.max(0, found.clip.offset - start); next.muted = false; track.clips.push(next); track.volume = found.track.volume; track.pan = found.track.pan; track.output = found.track.output; project.tracks.splice(at + 1 + index, 0, track); return next.id; }); found.clip.muted = true; return made; }); this.selectClips(ids || []); this.message(done, 'success', 5000);
      });
    }
    aiClean() {
      const { item: clip, kind } = this.owner(); if (kind !== 'clip') { this.message('Select a clip first.', 'info'); return; } const amount = this.panels.ai.amount / 100;
      this.withAi('Removing noise', clip, async (audio, ui) => { const channels = await this.host.ai.clean(audio, amount, ui); if (!channels) return; const buffer = (this.engine.ctx || this.decoder()).createBuffer(channels.length, channels[0].length, audio.sampleRate); channels.forEach((channel, c) => buffer.copyToChannel(channel, c)); const start = audio.from / audio.sampleRate * RATE; this.edit('Remove noise', (project) => { const found = M.find(project, clip.id); if (!found) return; const asset = this.addAsset(buffer, { name: `${clip.name} (clean)`, kind: 'bounce' }); found.clip.assetId = asset.id; found.clip.offset = Math.max(0, found.clip.offset - start); }); this.message('Noise removed. Undo brings the original back.', 'success'); });
    }

    // The windows shared with Simple Mode (ai-lab.js).
    async openLab(tool) {
      if (this.jobs.length || this.ai.running) { this.message('Wait for the current task to finish, or cancel it.', 'info'); return; }
      try { const Lab = await root.AudioEditorLoader.needLab(); const stage = root.StudioLab.stage(this, tool); if (stage) await Lab.open(tool, this.host.ai.lab, stage); } catch (error) { this.fail(error); }
    }

    // ------------------------------------------------------------------
    // Projects
    // ------------------------------------------------------------------
    queueSave() { if (!this.hasWork && !this.saved.size) return; this.saveState.textContent = 'Saving...'; root.clearTimeout(this.saveTimer); this.saveTimer = root.setTimeout(() => this.saveNow(), 1500); }
    // Audio first, then the project that points to it, so a crash in between
    // never leaves a project without its files.
    saveNow() {
      root.clearTimeout(this.saveTimer); if (!this.host.autosave() && !this.forceSave) { this.saveState.textContent = 'Not saved'; return Promise.resolve(false); }
      this.saving = (this.saving || Promise.resolve()).then(async () => {
        if (!this.dirty) return true; const { project } = this; const stamp = project.updatedAt;
        try {
          const wanted = Object.values(project.assets);
          for (const asset of wanted) { if (this.saved.has(asset.id)) continue; const blob = await this.assetFile(asset.id, true); if (!blob) continue; await Store.saveAsset(asset.id, blob); this.saved.add(asset.id); if (this.files) this.files.delete(asset.id); }
          await Store.saveProject(project); write(LAST_KEY, project.id);
          if (this.project === project ? project.updatedAt === stamp : this.project.id === project.id && this.project.updatedAt === stamp) { this.dirty = false; this.saveState.textContent = 'Saved on this device'; } return true;
        } catch (error) { this.saveState.textContent = 'Not saved'; if (!this.saveWarned) { this.saveWarned = true; this.message(`${error.message || 'The project could not be saved.'} Keep a copy with File, Save project file.`, 'error', 0); } return false; }
      });
      return this.saving;
    }
    // The file behind an asset: the original one, or an exact WAV of made audio.
    async assetFile(id, fresh) { if (this.files && this.files.has(id)) return this.files.get(id); if (!fresh || this.saved.has(id)) { const stored = await Store.loadAsset(id).catch(() => null); if (stored) return stored; } const buffer = this.bank.buffer(id); return buffer ? Store.floatWav(buffer) : null; }

    async loadRecent() { try { this.recent = await Store.listProjects(); } catch (error) { this.recent = []; } if (!this.hasContent) this.fillEmpty(); this.stale = true; }
    // Puts another project on screen.
    show(project) {
      this.engine.close(); this.levels.clear(); this.bank.clear(); this.history.clear(); this.selection.clear(); this.range = null; this.project = project; this.files = new Map(); this.saved = new Set(); this.dirty = false; this.saveWarned = false; this.engine.start = 0; this.engine.project = project;
      this.selectedTrack = project.tracks.length ? project.tracks[0].id : 'master'; this.saveState.textContent = ''; this.fillEmpty(); this.refresh(); this.timeline.fit();
    }
    async closeCurrent() { if (this.engine.recording) await this.stopRecording(); if (this.jobs.length) { this.message('Wait for the current task to finish, or cancel it.', 'error'); return false; } if (this.dirty && this.hasWork && !(await this.saveNow())) return this.host.confirm({ title: 'This project is not saved', text: 'If you go on, its changes are lost.', confirm: 'Go on without saving' }); return true; }
    async newProject() { if (!(await this.closeCurrent())) return; write(LAST_KEY, ''); this.show(M.createProject(root.AudioEditorI18n.t('Untitled project'))); this.loadRecent(); }
    async openProject(id) {
      if (!(await this.closeCurrent())) return;
      try { const project = await Store.loadProject(id); this.show(project); Object.keys(project.assets).forEach((asset) => this.saved.add(asset)); this.saveState.textContent = 'Saved on this device'; write(LAST_KEY, id); await this.loadAudio(); } catch (error) { this.fail(error, 'This project could not be opened.'); }
    }
    async loadAudio() { const ids = M.usedAssets(this.project); const failed = await this.task('Opening the audio', (report) => this.bank.ensure(ids, (done, all) => report(done / Math.max(1, all)))); this.refresh(); if (failed.length) this.message(`${failed.length} audio files of this project are missing. Their clips stay silent.`, 'error', 0); }
    // Resolves to the id the project got here, or '' when it was not opened.
    async openFile(file, name) {
      if (!(await this.closeCurrent())) return '';
      try { const { project, audio } = await this.task('Opening the project', () => Store.unpack(file)); project.id = M.uid('p'); if (name) project.name = name; this.show(project); this.files = audio; this.dirty = true;
        const failed = await this.task('Opening the audio', async (report) => { const lost = []; const ids = [...M.usedAssets(project)]; for (let i = 0; i < ids.length; i++) { report(i / ids.length); const blob = audio.get(ids[i]); try { if (!blob) throw new Error('missing'); this.bank.add(ids[i], await this.decode(blob)); } catch (error) { lost.push(ids[i]); } } return lost; }); this.refresh(); if (failed.length) this.message(`${failed.length} audio files of this project are missing. Their clips stay silent.`, 'error', 0); this.queueSave(); return project.id; } catch (error) { this.fail(error, 'This project could not be opened.'); return ''; }
    }
    pack(report) { return Store.pack(this.project, (id) => this.assetFile(id), report); }
    async saveFile() { try { const { project } = this; const blob = await this.task('Making the project file', (report) => this.pack(report)); this.host.download(blob, `${this.host.core.sanitizeBaseName(project.name)}.aepj`); this.message('Project file saved. It opens on any device, with all the audio.', 'success', 5000); } catch (error) { this.fail(error); } }
    async saveAs() { const name = await Ui.ask('Save as a new project', `${this.project.name} 2`); if (!name) return; if (this.dirty) await this.saveNow(); this.project.id = M.uid('p'); this.project.name = name; this.project.createdAt = Date.now(); this.changed(); await this.forced(); this.loadRecent(); this.message('You are now working on the copy.', 'success'); }
    async forced() { this.forceSave = true; this.dirty = true; const done = await this.saveNow(); this.forceSave = false; return done; }
    projectMenu(item) {
      const open = item.id === this.project.id;
      return [{ label: 'Rename', run: async () => { if (open) { this.run('rename'); return; } const name = await Ui.ask('Rename project', item.name); if (!name) return; const project = await Store.loadProject(item.id); project.name = name; await Store.saveProject(project); this.loadRecent(); } }, { label: 'Duplicate', run: async () => { if (open && this.dirty) await this.saveNow(); const project = await Store.loadProject(item.id); project.id = M.uid('p'); project.name = `${project.name} 2`; project.createdAt = Date.now(); await Store.saveProject(project); this.loadRecent(); } }, '-',
        { label: 'Delete from this device', danger: true, enabled: !open, run: async () => { if (!(await this.host.confirm({ title: `Delete ${item.name}?`, text: 'The project and the audio only it uses are erased from this device. This cannot be undone.', confirm: 'Delete' }))) return; await Store.removeProject(item.id, Object.keys(this.project.assets)); this.loadRecent(); } }];
    }

    async metadata() {
      const values = { ...this.project.metadata }; const fields = [['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['albumArtist', 'Album artist'], ['genre', 'Genre'], ['year', 'Year'], ['trackNumber', 'Track'], ['comment', 'Comment']]; const inputs = {};
      const image = el('img', { alt: 'Cover art', hidden: !values.cover, src: values.cover || '' }); const picker = el('input', { type: 'file', hidden: true, accept: 'image/jpeg,image/png,image/webp', onchange: async () => { const [file] = picker.files; if (!file) return; try { values.cover = await shrinkImage(file); image.src = values.cover; image.hidden = false; } catch (error) { this.message('This image could not be read. Choose another file.', 'error'); } } });
      const body = el('div.st-tags', {}, el('div.st-cover', {}, image, picker, Ui.button('Choose cover', () => picker.click()), Ui.button('Remove cover', () => { values.cover = ''; image.hidden = true; })), el('div.st-tag-fields', {}, fields.map(([key, label]) => { inputs[key] = el('input', { type: 'text', value: values[key] || '', maxlength: 300, autocomplete: 'off' }); return el('label.st-field', {}, el('span', { text: label }), inputs[key]); })));
      if (await dialog({ title: 'Tags and cover', body, wide: true, actions: [['', 'Cancel'], ['ok', 'Save', true]] }) === 'ok') this.edit('Tags', (project) => { project.metadata = { ...Object.fromEntries(fields.map(([key]) => [key, inputs[key].value.trim()]).filter(([, value]) => value)), ...(values.cover ? { cover: values.cover } : {}) }; });
    }

    // ------------------------------------------------------------------
    // Menus and commands
    // ------------------------------------------------------------------
    // With some time selected, the marker becomes a region over it.
    addMarker(at, point) { if (this.range && !point && at === undefined) { this.addRegion(); return; } this.edit('Add marker', (project) => { project.markers.push({ id: M.uid('m'), t: Math.round(at === undefined ? this.position() : at), name: String(project.markers.filter((marker) => !marker.end).length + 1) }); M.sortMarkers(project); }); }
    addRegion() { const { from, to } = this.span(); this.edit('Add region', (project) => M.addRegion(project, from, to)); this.timeline.redraw(); }
    // One region for each selected clip, named after it.
    regionsFromClips() { const ids = [...this.selection]; const count = ids.length; this.edit('Make regions from clips', (project) => ids.map((id) => M.find(project, id)).filter(Boolean).forEach(({ clip }) => { if (!M.regionsOf(project).some((region) => region.t === clip.start && region.end === M.clipEnd(clip))) M.addRegion(project, clip.start, M.clipEnd(clip), clip.name); })); this.message(count === 1 ? '1 region made.' : `${count} regions made.`, 'success', 3000); }
    marker(id) { return this.project.markers.find((item) => item.id === id) || null; }
    async renameMarker(id) { const marker = this.marker(id); if (!marker) return; const title = marker.end ? 'Rename region' : 'Rename marker'; const name = await Ui.ask(title, marker.name); if (name) this.edit(title, (project) => { project.markers.find((item) => item.id === id).name = name.slice(0, 60); }); }
    deleteMarker(id) { const marker = this.marker(id); if (marker) this.edit(marker.end ? 'Delete region' : 'Delete marker', (project) => { project.markers = project.markers.filter((item) => item.id !== id); }); }
    selectRegion(id) {
      const region = this.marker(id); if (!region) return; if (!region.end) { this.seek(region.t); this.timeline.reveal(region.t); return; }
      const tracks = this.project.tracks.filter((track) => track.type !== 'bus').map((track) => track.id); this.selectClips(this.project.tracks.flatMap((track) => track.clips.filter((clip) => clip.start < region.end && M.clipEnd(clip) > region.t).map((clip) => clip.id))); this.setRange(tracks.length ? { from: region.t, to: region.end, tracks } : null); this.seek(region.t); this.timeline.reveal(region.t);
    }
    exportRegion(id) { const region = this.marker(id); if (!region) return; this.selectRegion(id); root.StudioExport.open(this, { name: region.name }); }

    // Every marker and region in a list, to name them before exporting.
    async markerList() {
      const list = el('div.st-marker-list'); let close = null;
      const draw = () => {
        const { markers } = this.project;
        list.replaceChildren(...(markers.length ? markers.map((marker) => el('div.st-marker', {}, el(`span.st-marker-kind${marker.end ? '.region' : ''}`, { 'aria-hidden': 'true' }),
          field({ label: 'Name', hideLabel: true, value: marker.name, maxlength: 60, onCommit: (value) => { const name = value.trim(); if (name && this.marker(marker.id) && name !== this.marker(marker.id).name) this.edit(marker.end ? 'Rename region' : 'Rename marker', (project) => { project.markers.find((item) => item.id === marker.id).name = name; }); } }),
          el('span.st-marker-time', { translate: 'no', text: marker.end ? `${M.formatTime(marker.t, false)} - ${M.formatTime(marker.end, false)}` : M.formatTime(marker.t, false) }),
          iconButton('arrow-right', 'Go there', () => { this.selectRegion(marker.id); if (close) close(); }), iconButton('trash-2', 'Delete', () => { this.deleteMarker(marker.id); draw(); }))) : [el('p.st-hint', { text: 'Select some time and press M to make a region, or press M alone to leave a marker.' })]));
      };
      draw();
      const count = M.regionsOf(this.project).length; const box = dialog({ title: 'Markers and regions', wide: true, body: list, actions: [['', 'Close'], ...(count ? [['export', 'Export the regions', true]] : [])] }); close = () => box.close(''); const answer = await box;
      if (answer === 'export') root.StudioExport.open(this, { scope: 'regions' });
    }
    rulerMenu(marker, t, at) {
      const { loop } = this.project; const own = !marker ? [] : marker.end ? [{ label: 'Rename region', run: () => this.renameMarker(marker.id) }, { label: 'Select its time', run: () => this.selectRegion(marker.id) }, { label: 'Loop this region', run: () => this.edit('Loop region', (project) => { project.loop = { on: true, start: marker.t, end: marker.end }; }) }, { label: 'Export this region', run: () => this.exportRegion(marker.id) }, { label: 'Delete region', danger: true, run: () => this.deleteMarker(marker.id) }, '-'] : [{ label: 'Rename marker', run: () => this.renameMarker(marker.id) }, { label: 'Delete marker', danger: true, run: () => this.deleteMarker(marker.id) }, '-'];
      Ui.menu([...own, { label: 'Add marker here', run: () => this.addMarker(t) }, this.item('addRegion'), this.item('markerList'), '-', { label: 'Loop the selection', enabled: Boolean(this.range || this.selection.size), run: () => this.run('loopSelection') }, { label: 'Clear loop region', enabled: loop.end > loop.start, run: () => this.edit('Loop region', (project) => { project.loop = { on: false, start: 0, end: 0 }; }) }, '-', { label: 'Time', checked: !this.view.musical, run: () => { if (this.view.musical) this.run('ruler'); } }, { label: 'Bars and beats', checked: this.view.musical, run: () => { if (!this.view.musical) this.run('ruler'); } }], at);
    }
    item(id, label) { const command = this.list[id]; return { label: label || command.label, key: command.key, enabled: command.enabled ? Boolean(command.enabled()) : true, checked: command.checked ? Boolean(command.checked()) : undefined, danger: command.danger, icon: /^ai[A-Z]/.test(id) ? 'sparkles' : /^drive/.test(id) ? 'google-drive' : null, run: () => this.run(id) }; }
    items(...ids) { return ids.map((id) => (id === '-' ? '-' : this.item(id))); }
    fileMenu() { return this.items('new', 'open', 'openFile', '-', 'save', 'saveAs', 'saveFile', ...(this.host.hasDrive ? ['drive'] : []), 'rename', '-', 'import', ...(this.host.hasDrive ? ['driveImport'] : []), 'metadata', 'export'); }
    editMenu() { return [{ ...this.item('undo'), label: this.history.past.length ? `Undo: ${this.history.past[this.history.past.length - 1].label}` : 'Undo' }, { ...this.item('redo'), label: this.history.future.length ? `Redo: ${this.history.future[this.history.future.length - 1].label}` : 'Redo' }, '-', ...this.items('cut', 'copy', 'paste', 'pasteInsert', 'duplicate', 'delete', 'rippleDelete', '-', 'selectAll', 'split', 'keepRange', 'crossfade', 'normalize', 'reverse', 'consolidate', 'stereo', 'clearVolume', '-', 'toolSelect', 'toolTime', 'toolSplit', 'toolEnvelope', 'recordOptions', '-', 'addMarker', 'addRegion', 'clipRegions', 'markerList', '-', 'addTrack', 'addBus', 'duplicateTrack', 'deleteTrack')]; }
    toolsMenu() { return this.items('declick', 'denoise', 'noiseSample', '-', 'duck', '-', 'genTone', 'genNoise', 'genClick', 'genSilence'); }
    viewMenu() { return [...this.items('browser', 'inspector', 'bottom', 'maximize', '-', 'zoomIn', 'zoomOut', 'fit', 'fitSelection', 'taller', 'shorter', 'stereoView', 'spectrogram', '-', 'ruler', 'follow', 'snap', 'ripple', '-', 'tutorials', 'shortcuts')]; }
    clipMenu(at) { Ui.menu([...this.items('cut', 'copy', 'duplicate', 'delete', 'rippleDelete', '-', 'split', 'crossfade', 'normalize', 'reverse', 'muteClips', 'lockClips', 'consolidate', 'toolEnvelope', 'clearVolume', 'clipRegions', 'spectrogram'), { label: 'Stereo channels', run: () => this.stereoMenu(at) }, '-', ...this.items('declick', 'denoise', '-', 'aiSplit', 'aiVoices', 'aiClean', 'aiTranscript', 'aiNotes', 'aiRoom', 'aiHighs', 'detect', '-', 'clipToSimple'), { label: 'Open in the Clip Editor', run: () => this.showPanel('clip') }], at); }
    laneMenu(track, t, at) { Ui.menu([{ label: 'Paste here', enabled: Boolean(this.clipboard), run: () => this.paste(t) }, { label: 'Import audio here', run: () => { this.engine.seek(t); this.run('import'); } }, ...(this.range ? ['-', this.item('split', 'Split at both ends'), ...this.items('cut', 'copy', 'delete', 'rippleDelete', 'keepRange', 'muteLeft', 'muteRight', 'addRegion', 'noiseSample', 'loopSelection')] : []), '-', ...this.items('addTrack', 'addBus')], at); }
    trackMenu(id, at) { this.selectTrack(id); const track = M.trackOf(this.project, id); const bus = track.type === 'bus'; Ui.menu([{ label: 'Rename', run: () => this.renameTrack(id) }, this.item('duplicateTrack'), { label: 'Track effects', run: () => this.showPanel('effects') }, { label: 'Automation', run: () => this.showPanel('automation') }, '-', ...(bus ? [] : [{ label: track.frozen ? 'Unfreeze' : 'Freeze', run: () => this.run('freeze') }, this.item('bounce'), { label: 'Select all its clips', run: () => { this.selectClips(track.clips.map((clip) => clip.id)); } }, { label: 'Stereo channels', enabled: track.clips.length > 0 && !track.frozen && !track.locked, run: () => this.stereoMenu(at) }, this.item('spectrogram'), '-']), { label: track.locked ? 'Unlock track' : 'Lock track', run: () => this.edit('Lock track', (project) => { const own = M.trackOf(project, id); own.locked = !own.locked; }) }, this.item('deleteTrack')], at); }

    targets() { return this.range ? this.range.tracks : []; }
    copy() { this.clipboard = this.range ? M.copyRange(this.project, this.range.tracks, this.range.from, this.range.to) : M.copyClips(this.project, [...this.selection]); if (this.clipboard) this.announce('Copied'); return Boolean(this.clipboard); }
    paste(at, ripple) { if (!this.clipboard) return; const start = at === undefined ? Math.round(this.position()) : at; const length = this.clipboard.length; const ids = this.edit('Paste', (project) => M.paste(project, this.clipboard, start, this.selectedTrack, ripple)); if (ids) { this.selectClips(ids); this.range = null; if (!this.playing) this.engine.seek(start + length); } }
    remove(ripple) { if (this.range) { const { from, to, tracks } = this.range; this.edit('Delete', (project) => M.removeRange(project, tracks, from, to, ripple)); this.range = null; } else if (this.selection.size) this.edit('Delete', (project) => M.remove(project, [...this.selection], ripple)); this.timeline.redraw(); }

    commands() {
      const some = () => this.selection.size > 0; const part = () => some() || this.range; const each = (label, change) => this.edit(label, (project) => [...this.selection].forEach((id) => { const found = M.find(project, id); if (found && !found.track.locked) change(found.clip); })); const track = () => M.trackOf(this.project, this.selectedTrack); const sides = () => this.stereoClips().length > 0;
      // Pressing a tool again goes back to selecting and moving.
      const tool = (id) => { this.timeline.tool = this.timeline.tool === id ? 'select' : id; this.layout(); this.stale = true; };
      const view = (change) => { change(this.view); this.layout(); this.saveView(); this.refresh(); };
      this.list = {
        new: { label: 'New project', run: () => this.newProject() }, open: { label: 'Open project', key: `${CTRL}O`, run: () => { this.browser.tab = 'projects'; this.view.browser = true; this.view.max = false; this.layout(); this.loadRecent().then(() => this.refresh()); } }, openFile: { label: 'Open project file (.aepj)', run: () => { const input = el('input', { type: 'file', accept: '.aepj', onchange: () => { if (input.files[0]) this.host.openProjectFile(input.files[0]); } }); input.click(); } },
        save: { label: 'Save', key: `${CTRL}S`, run: async () => { if (await this.forced()) { this.message('Project saved on this device.', 'success', 2500); this.loadRecent(); } } }, saveAs: { label: 'Save as', key: `${CTRL}Shift S`, run: () => this.saveAs() }, saveFile: { label: 'Save project file (.aepj)', run: () => this.saveFile() }, drive: { label: 'Google Drive', run: () => this.host.openProjects() }, driveImport: { label: 'Import from Google Drive', run: () => this.host.importFromDrive() }, rename: { label: 'Rename project', run: async () => { const name = await Ui.ask('Rename project', this.project.name); if (name) this.edit('Rename project', (project) => { project.name = name; }); } },
        import: { label: 'Import audio', key: `${CTRL}I`, run: () => this.filePicker.click() }, metadata: { label: 'Tags and cover', run: () => this.metadata() }, export: { label: 'Export', key: `${CTRL}E`, run: () => root.StudioExport.open(this) },
        undo: { label: 'Undo', key: `${CTRL}Z`, enabled: () => this.history.past.length, run: () => this.travel('undo') }, redo: { label: 'Redo', key: `${CTRL}Shift Z`, enabled: () => this.history.future.length, run: () => this.travel('redo') },
        cut: { label: 'Cut', key: `${CTRL}X`, enabled: part, run: () => { if (this.copy()) this.remove(this.view.ripple); } }, copy: { label: 'Copy', key: `${CTRL}C`, enabled: part, run: () => this.copy() }, paste: { label: 'Paste', key: `${CTRL}V`, enabled: () => this.clipboard, run: () => this.paste() }, pasteInsert: { label: 'Paste and push the rest', key: `${CTRL}Shift V`, enabled: () => this.clipboard, run: () => this.paste(undefined, true) },
        duplicate: { label: 'Duplicate', key: `${CTRL}D`, enabled: some, run: () => { const ids = this.edit('Duplicate', (project) => M.duplicate(project, [...this.selection])); if (ids) this.selectClips(ids); } }, delete: { label: 'Delete', key: 'Delete', enabled: part, run: () => this.remove(this.view.ripple) }, rippleDelete: { label: 'Delete and close the gap', key: 'Shift Delete', enabled: part, run: () => this.remove(true) },
        selectAll: { label: 'Select all', key: `${CTRL}A`, run: () => this.selectClips(this.project.tracks.flatMap((item) => item.clips.map((clip) => clip.id))) }, split: { label: 'Split at the playhead', key: 'S', run: () => { const cuts = this.range ? [this.range.from, this.range.to] : [Math.round(this.position())]; const ids = this.range ? null : [...this.selection]; this.edit('Split', (project) => cuts.forEach((at) => M.split(project, at, ids && ids.length ? ids : this.range ? project.tracks.filter((item) => this.range.tracks.includes(item.id)).flatMap((item) => item.clips.map((clip) => clip.id)) : null))); } },
        keepRange: { label: 'Keep only the selected time', enabled: () => this.range, run: () => { const { from, to, tracks } = this.range; this.edit('Keep only the selected time', (project) => { M.removeRange(project, tracks, to, Math.max(to + 1, M.projectEnd(project)), false); M.removeRange(project, tracks, 0, from, false); }); } },
        crossfade: { label: 'Crossfade', key: 'X', enabled: () => this.selection.size > 1, run: () => { const count = this.edit('Crossfade', (project) => M.crossfade(project, [...this.selection], RATE / 10)); if (!count) { this.travel('undo'); this.history.future = []; this.message('Select neighbouring clips on one track that touch or overlap.', 'info', 5000); } } },
        normalize: { label: 'Normalize', enabled: some, run: () => this.normalize() }, reverse: { label: 'Reverse', enabled: some, run: () => each('Reverse', (clip) => { clip.reverse = !clip.reverse; }) }, muteClips: { label: 'Mute or unmute clips', key: 'Shift M', enabled: some, run: () => { const on = [...this.selection].some((id) => !M.find(this.project, id).clip.muted); each('Mute clips', (clip) => { clip.muted = on; }); } }, lockClips: { label: 'Lock or unlock clips', enabled: some, run: () => { const on = [...this.selection].some((id) => !M.find(this.project, id).clip.locked); each('Lock clips', (clip) => { clip.locked = on; }); } },
        stereo: { label: 'Stereo channels', enabled: sides, run: () => this.stereoMenu({ x: root.innerWidth / 2 - 130, y: 120 }) }, swapSides: { label: 'Swap left and right', enabled: sides, run: () => this.eachSide('Swap left and right', M.swapSides) }, monoSides: { label: 'Make mono', enabled: sides, run: () => this.eachSide('Make mono', (clip) => M.setMode(clip, 'mono')) }, evenSides: { label: 'Normalize each channel', enabled: sides, run: () => this.evenSides() }, muteLeft: { label: 'Mute or unmute the left channel', enabled: () => sides() || this.range, run: () => this.muteSide(0) }, muteRight: { label: 'Mute or unmute the right channel', enabled: () => sides() || this.range, run: () => this.muteSide(1) }, splitStereo: { label: 'Split stereo into two tracks', enabled: sides, run: () => this.splitStereo(false) }, splitMono: { label: 'Split into two mono tracks', enabled: sides, run: () => this.splitStereo(true) }, joinStereo: { label: 'Join two tracks into one stereo track', enabled: () => Boolean(this.stereoPair()), run: () => this.joinStereo() }, stereoView: { label: 'Show stereo channels', checked: () => this.view.stereo, run: () => view((v) => { v.stereo = !v.stereo; }) },
        consolidate: { label: 'Make one clip', enabled: some, run: () => this.consolidate() }, spreadEffects: { label: 'Copy effects to all', enabled: () => this.selection.size > 1, run: () => { const chain = this.owner().item.fx; each('Copy effects', (clip) => { clip.fx = chain.map((fx) => ({ ...FX.create(fx.type, M.copy(fx.params)), enabled: fx.enabled })); }); } }, detect: { label: 'Find tempo and key', enabled: some, run: () => this.detect() }, clipToSimple: { label: 'Edit in Simple Mode', enabled: () => this.selection.size === 1, run: () => this.clipToSimple() },
        addTrack: { label: 'Add track', key: `${CTRL}Shift T`, run: () => this.addTrack() }, addBus: { label: 'Add bus', run: () => this.addTrack('bus') }, duplicateTrack: { label: 'Duplicate track', enabled: track, run: () => { const made = this.edit('Duplicate track', (project) => M.duplicateTrack(project, this.selectedTrack)); if (made) this.selectTrack(made.id); } }, deleteTrack: { label: 'Delete track', danger: true, enabled: track, run: () => this.edit('Delete track', (project) => M.deleteTrack(project, this.selectedTrack)) },
        freeze: { label: 'Freeze or unfreeze track', enabled: track, run: () => this.freeze() }, bounce: { label: 'Render to a new track', enabled: track, run: () => this.bounce() }, aiSplit: { label: 'Split into parts with AI', enabled: some, run: () => this.aiSplit() }, aiVoices: { label: 'Remove backing vocals with AI', enabled: some, run: () => this.aiVoices() }, aiClean: { label: 'Remove noise with AI', enabled: some, run: () => this.aiClean() }, aiTranscript: { label: 'Edit by text', enabled: some, run: () => this.openLab('transcript') }, aiNotes: { label: 'Audio to MIDI', enabled: some, run: () => this.openLab('notes') }, aiSpeech: { label: 'Text to speech', run: () => this.openLab('speech') }, aiRoom: { label: 'Remove echo with AI', enabled: some, run: () => this.openLab('room') }, aiHighs: { label: 'Rebuild the highs with AI', enabled: some, run: () => this.openLab('highs') }, models: { label: 'Model manager', run: () => this.host.ai.manage().then(() => { this.ai.version += 1; this.refreshPanel(); }) },
        play: { label: 'Play or pause', key: 'Space', run: () => this.play() }, stop: { label: 'Stop', run: () => { if (this.engine.recording) { this.stopRecording(); return; } const back = this.playing ? this.startedAt || 0 : 0; this.engine.stop(back); this.engine.start = back; this.timeline.moveHead(true); this.timeline.reveal(back); } }, record: { label: 'Record', key: 'Shift R', run: () => this.record() }, loop: { label: 'Loop', key: 'L', run: () => this.edit('Loop', (project) => { const { loop } = project; if (loop.end <= loop.start) { const box = this.span(); project.loop = { on: true, start: box.from, end: box.to }; } else loop.on = !loop.on; }) },
        loopSelection: { label: 'Loop the selection', enabled: part, run: () => { const box = this.span(); this.edit('Loop region', (project) => { project.loop = { on: true, start: box.from, end: box.to }; }); } }, start: { label: 'Go to the start', key: 'Home', run: () => { this.seek(0); this.timeline.scrollTo(0); } }, end: { label: 'Go to the end', key: 'End', run: () => { const end = M.projectEnd(this.project); this.seek(end); this.timeline.reveal(end); } }, metronome: { label: 'Metronome', key: 'K', run: () => { this.engine.metronome = !this.engine.metronome; press(this.clickButton, this.engine.metronome); } },
        goto: { label: 'Go to a time', key: 'G', run: async () => { const text = await Ui.ask('Go to a time', M.formatTime(this.position()), 'Go'); const t = text && M.parseTime(text); if (t !== null && t !== undefined && text) { this.seek(t); this.timeline.reveal(t); } else if (text) this.message('Write a time such as 1:23.5', 'error'); } }, addMarker: { label: 'Add marker', key: 'M', run: () => this.addMarker() }, addRegion: { label: 'Add region from the selection', enabled: part, run: () => this.addRegion() }, clipRegions: { label: 'Make a region of each clip', enabled: some, run: () => this.regionsFromClips() }, markerList: { label: 'Markers and regions', run: () => this.markerList() }, spectrogram: { label: 'Show as spectrogram', enabled: () => { const own = track(); return own && own.type !== 'bus'; }, checked: () => { const own = track(); return own && own.spectral; }, run: () => this.edit('Display', (project) => { const own = M.trackOf(project, this.selectedTrack); own.spectral = !own.spectral; }) },
        browser: { label: 'Media browser', key: 'B', checked: () => this.view.browser, run: () => this.togglePane('browser') }, inspector: { label: 'Inspector', key: 'I', checked: () => this.view.inspector, run: () => this.togglePane('inspector') }, bottom: { label: 'Bottom panel', key: 'P', checked: () => this.view.bottom, run: () => this.togglePane('bottom') }, maximize: { label: 'Maximize the timeline', key: 'F', checked: () => this.view.max, run: () => view((v) => { v.max = !v.max; }) },
        zoomIn: { label: 'Zoom in', key: '+', run: () => this.timeline.zoomBy(1.5) }, zoomOut: { label: 'Zoom out', key: '-', run: () => this.timeline.zoomBy(1 / 1.5) }, fit: { label: 'Show the whole project', key: '0', run: () => this.timeline.fit() }, fitSelection: { label: 'Zoom to the selection', key: 'Z', enabled: part, run: () => { const box = this.span(); this.timeline.fit(box.from, box.to); } }, taller: { label: 'Taller tracks', run: () => this.setZoomY(this.view.zoomY * 1.25) }, shorter: { label: 'Shorter tracks', run: () => this.setZoomY(this.view.zoomY / 1.25) },
        ruler: { label: 'Bars and beats', checked: () => this.view.musical, run: () => view((v) => { v.musical = !v.musical; }) }, follow: { label: 'Follow the playhead', checked: () => this.view.follow, run: () => view((v) => { v.follow = !v.follow; }) }, snap: { label: 'Snap', key: 'N', checked: () => this.view.snap.on, run: () => view((v) => { v.snap.on = !v.snap.on; }) }, ripple: { label: 'Ripple edit', key: 'R', checked: () => this.view.ripple, run: () => view((v) => { v.ripple = !v.ripple; }) },
        declick: { label: 'Remove clicks', enabled: some, run: () => root.StudioTools.declick(this) }, denoise: { label: 'Reduce noise from a sample', enabled: some, run: () => root.StudioTools.denoise(this) }, noiseSample: { label: 'Use the selected time as the noise sample', enabled: () => this.range, run: () => root.StudioTools.sample(this) }, duck: { label: 'Auto duck', enabled: () => this.project.tracks.filter((own) => own.type !== 'bus' && (own.clips.length || own.frozen)).length > 1, run: () => root.StudioTools.duck(this) },
        genTone: { label: 'Generate a tone', run: () => root.StudioTools.generate(this, 'tone') }, genNoise: { label: 'Generate noise', run: () => root.StudioTools.generate(this, 'noise') }, genClick: { label: 'Generate a click track', run: () => root.StudioTools.generate(this, 'click') }, genSilence: { label: 'Insert silence', run: () => root.StudioTools.generate(this, 'silence') },
        toolTime: { label: 'Select time', key: 'T', run: () => tool('time') }, toolEnvelope: { label: 'Draw the volume on the clip', key: 'E', run: () => tool('envelope') }, clearVolume: { label: 'Erase the volume line', enabled: () => [...this.selection].some((id) => { const found = M.find(this.project, id); return found && found.clip.envelope; }), run: () => each('Erase the volume line', (clip) => { clip.envelope = null; }) }, recordOptions: { label: 'Recording options', run: () => this.recordOptions() },
        toolSelect: { label: 'Select tool', key: 'V', run: () => { this.timeline.tool = 'select'; this.layout(); } }, toolSplit: { label: 'Split tool', key: 'C', run: () => tool('split') }, tutorials: { label: 'Tutorials', run: () => this.host.tutorials() }, shortcuts: { label: 'Keyboard shortcuts', key: '?', run: () => this.shortcuts() },
      };
    }
    // The time the selection covers, or the whole project.
    span() { if (this.range) return this.range; const clips = [...this.selection].map((id) => M.find(this.project, id)).filter(Boolean).map((found) => found.clip); if (clips.length) return { from: Math.min(...clips.map((clip) => clip.start)), to: Math.max(...clips.map(M.clipEnd)) }; return { from: 0, to: Math.max(RATE, M.projectEnd(this.project)) }; }
    run(id) { const command = this.list[id]; if (!command || (command.enabled && !command.enabled())) return; const done = command.run(); if (done && done.catch) done.catch((error) => this.fail(error)); }
    shortcuts() { const rows = [{ key: 'Shift', label: 'Hold while dragging a slider for finer control' }, ...Object.values(this.list).filter((command) => command.key)]; return dialog({ title: 'Keyboard shortcuts', wide: true, body: el('div.st-keys', {}, rows.map((command) => el('div', {}, el('kbd', { text: command.key, translate: 'no' }), el('span', { text: command.label })))) }); }

    bindKeys() {
      const letters = { s: 'split', x: 'crossfade', l: 'loop', k: 'metronome', g: 'goto', m: 'addMarker', b: 'browser', i: 'inspector', p: 'bottom', f: 'maximize', z: 'fitSelection', n: 'snap', r: 'ripple', v: 'toolSelect', c: 'toolSplit', t: 'toolTime', e: 'toolEnvelope', 0: 'fit', '+': 'zoomIn', '=': 'zoomIn', '-': 'zoomOut', '?': 'shortcuts' };
      const withCtrl = { z: 'undo', y: 'redo', x: 'cut', c: 'copy', v: 'paste', d: 'duplicate', a: 'selectAll', s: 'save', o: 'open', i: 'import', e: 'export' }; const withBoth = { z: 'redo', s: 'saveAs', t: 'addTrack', v: 'pasteInsert' };
      root.addEventListener('keydown', (event) => {
        if (!this.active || event.defaultPrevented || event.isComposing || document.querySelector('dialog[open], .tour-balloon')) return; const { target } = event; const typing = target.matches && (target.matches('input:not([type="range"]):not([type="checkbox"]), textarea, select') || target.isContentEditable); if (typing) return;
        const key = event.key.length === 1 ? event.key.toLowerCase() : event.key; const ctrl = event.ctrlKey || event.metaKey; let id = '';
        if (ctrl) id = event.altKey ? '' : (event.shiftKey ? withBoth : withCtrl)[key]; else if (event.altKey) return;
        else if (event.code === 'Space') { if (target.closest && target.closest('button, summary, a, input')) { if (!target.closest('.st-track, .st-tools, .st-transport, .st-top')) return; } id = 'play'; } else if (event.key === 'Delete' || event.key === 'Backspace') id = event.shiftKey ? 'rippleDelete' : 'delete'; else if (event.key === 'Home') id = 'start'; else if (event.key === 'End') id = 'end'; else if (event.key === 'Escape') { this.selectClips([]); this.setRange(null); this.timeline.tool = 'select'; this.layout(); return; } else if (event.shiftKey && key === 'r') id = 'record'; else if (event.shiftKey && key === 'm') id = 'muteClips'; else if (!event.shiftKey || key === '?' || key === '+') id = letters[key];
        if (!id) return; event.preventDefault(); if (event.repeat && !['undo', 'redo', 'zoomIn', 'zoomOut'].includes(id)) return; this.run(id);
      });
    }

    // For Settings, Diagnostics.
    report() { const memory = this.bank.memory(); return { tracks: this.project.tracks.length, clips: this.project.tracks.reduce((total, track) => total + track.clips.length, 0), voices: this.engine.mix ? this.engine.mix.voices.size : 0, memory, undo: this.history.past.reduce((total, step) => total + step.text.length * 2, 0), context: this.engine.ctx ? { rate: this.engine.ctx.sampleRate, state: this.engine.ctx.state, base: this.engine.ctx.baseLatency || 0, output: this.engine.ctx.outputLatency || 0, wait: this.engine.mix ? this.engine.mix.latency : 0 } : null }; }
  }

  // A cover small enough to live inside the project.
  async function shrinkImage(file) { const bitmap = await root.createImageBitmap(file); const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height)); const canvas = document.createElement('canvas'); canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale); canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height); return canvas.toDataURL('image/jpeg', 0.88); }

  let studio = null;
  root.AudioEditorStudio = {
    LATENCY_KEY,
    get current() { return studio; },
    async enter(host) { if (!studio) studio = new Studio(host); await studio.enter(); return studio; },
    exit() { if (studio && studio.active) studio.exit(); },
  };
})(window);

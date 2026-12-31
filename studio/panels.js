'use strict';

// Everything around the timeline: media browser, inspector and the panels at
// the bottom (mixer, effects, analysis, automation, clip editor, AI).
(function (root) {
  const M = root.StudioModel;
  const FX = root.StudioFx;
  const Ui = root.StudioUi;
  const Dsp = root.StudioDsp;
  const { el, icon, press, slider, field, select, toggle, button, iconButton } = Ui;
  const { RATE } = M;
  const db = (value) => (value <= -60 ? '-\u221E dB' : `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`);
  const meterDb = (value) => (Number.isFinite(value) && value > -90 ? value.toFixed(1) : '-\u221E');
  // A plain mouse wheel also moves a row that only goes sideways.
  const sideways = (event) => { const row = event.currentTarget; const card = event.target.closest('.st-card') || row; if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY) || (event.deltaY > 0 ? card.scrollTop + card.clientHeight < card.scrollHeight - 2 : card.scrollTop > 0) || row.scrollWidth <= row.clientWidth) return; event.preventDefault(); row.scrollLeft += event.deltaY; };
  const pan = (value) => (Math.round(value) === 0 ? 'Center' : `${Math.abs(Math.round(value))}% ${value < 0 ? 'Left' : 'Right'}`);
  const CURVES = [['smooth', 'Smooth'], ['linear', 'Straight'], ['slow', 'Slow start'], ['fast', 'Fast start']];

  // A panel rebuilds its controls when `key` changes, and only updates their
  // values otherwise, so a slider is never replaced while it is being dragged.
  class Panel {
    constructor(app, node) { this.app = app; this.node = node; this.updates = []; this.made = null; }
    bind(control, read) { this.updates.push(() => control.set(read())); return control; }
    watch(update) { this.updates.push(update); }
    refresh() {
      const key = this.key();
      if (key !== this.made) { this.made = key; this.updates = []; this.node.replaceChildren(...[this.build()].flat().filter(Boolean)); }
      this.updates.forEach((update) => update());
    }
    frame() {}
  }

  // ------------------------------------------------------------------
  // Media browser
  // ------------------------------------------------------------------
  const KINDS = [['file', 'Imported files'], ['recording', 'Recordings'], ['stem', 'Parts made by the AI'], ['bounce', 'Rendered audio'], ['made', 'Generated sounds']];

  class Browser extends Panel {
    constructor(app, node) { super(app, node); this.tab = 'files'; this.find = ''; }
    key() { const { app } = this; return JSON.stringify([this.tab, this.find, this.tab === 'files' ? Object.values(app.project.assets).map((asset) => [asset.id, asset.name, asset.kind]) : this.tab === 'projects' ? [app.recent.map((item) => [item.id, item.name, item.savedAt]), app.project.id] : app.host.userPresets().length]); }

    build() {
      const { app } = this; const tabs = [['files', 'Files'], ['presets', 'Presets'], ['effects', 'Effects'], ['projects', 'Projects']];
      const bar = el('div.st-tabs', { role: 'tablist', 'aria-label': 'Media browser' }, tabs.map(([id, label]) => el('button', { role: 'tab', 'aria-selected': String(id === this.tab), text: label, onclick: () => { this.tab = id; this.find = ''; if (id === 'projects') app.loadRecent(); this.refresh(); } })));
      return [bar, el('div.st-browser-body', { role: 'tabpanel' }, this[this.tab]())];
    }

    row(options) {
      const { app } = this;
      const node = el('div.st-item', { draggable: Boolean(options.drag), title: options.title, ondblclick: options.run, ondragstart: (event) => { event.dataTransfer.setData(`application/x-studio-${options.drag[0]}`, options.drag[1]); event.dataTransfer.effectAllowed = 'copy'; app.dragged = { frames: options.frames || 0 }; }, ondragend: () => { app.dragged = null; } },
        options.color ? el('span.st-dot', { style: { background: options.color } }) : icon(options.icon), el('span.st-item-text', {}, el('strong', { text: options.name, translate: options.own ? 'no' : undefined }), options.note ? el('small', { text: options.note, translate: options.noteOwn ? 'no' : undefined }) : null),
        options.run ? iconButton(options.runIcon || 'plus', options.runLabel, options.run) : null, options.menu ? iconButton('ellipsis', 'More options', (event) => Ui.menu(options.menu(), { anchor: event.currentTarget, right: true })) : null);
      return node;
    }

    files() {
      const { app } = this; const assets = Object.values(app.project.assets).filter((asset) => asset.kind !== 'freeze');
      const list = KINDS.flatMap(([kind, title]) => {
        const own = assets.filter((asset) => (asset.kind || 'file') === kind); if (!own.length) return [];
        return [el('h3', { text: title }), ...own.map((asset) => this.row({ name: asset.name, own: true, note: M.formatTime(asset.frames, false), noteOwn: true, icon: kind === 'recording' ? 'mic' : kind === 'stem' ? 'split' : 'file-audio', drag: ['asset', asset.id], frames: asset.frames, run: () => app.placeAsset(asset.id), runLabel: 'Add to the timeline at the playhead', menu: () => [{ label: 'Rename', run: () => app.renameAsset(asset.id) }, { label: 'Select its clips', run: () => app.selectAssetClips(asset.id) }, { label: 'Save as WAV', run: () => app.saveAsset(asset.id) }, '-', { label: 'Remove from project', danger: true, run: () => app.removeAsset(asset.id) }] }))];
      });
      return [el('div.st-browser-actions', {}, button('Import audio', () => app.run('import'), { icon: 'file-music' }), app.host.hasDrive ? button('Google Drive', () => app.run('driveImport'), { icon: 'google-drive' }) : null), list.length ? list : el('p.st-hint', { text: 'Files you import, record or make with the AI are listed here. Drag them to the timeline.' })];
    }

    search(placeholder, fill) {
      const box = el('div.st-list'); const input = el('input', { type: 'search', placeholder, 'aria-label': placeholder, value: this.find, oninput: () => { this.find = input.value; this.made = this.key(); box.replaceChildren(...fill(input.value.trim().toLowerCase())); }, onkeydown: (event) => event.stopPropagation() });
      box.append(...fill(this.find.trim().toLowerCase())); return [el('div.st-search', {}, icon('search'), input), box];
    }

    presets() {
      const { app } = this; const t = root.AudioEditorI18n.t; const match = (text, query) => !query || text.toLowerCase().includes(query) || t(text).toLowerCase().includes(query);
      return [el('div.st-browser-actions', {}, button('Import', () => app.host.importPresets(), { icon: 'folder-open', title: 'Import presets' }), button('Export', () => app.host.exportPresets(), { icon: 'download', title: 'Export presets' })), ...this.search('Search presets', (query) => {
        const factory = Object.entries(app.host.presets).filter(([id, preset]) => id !== 'normal' && match(preset.label, query)); const own = app.host.userPresets().filter((preset) => match(preset.name, query));
        const add = (id, name, note, color, mine) => this.row({ name, own: mine, note, color, drag: ['preset', id], run: () => app.applyPreset(id), runIcon: 'check', runLabel: 'Apply to the selected clip or track' });
        return [own.length ? el('h3', { text: 'My Presets' }) : null, ...own.map((preset) => add(`own:${preset.id}`, preset.name, '', '#9a9ea9', true)), el('h3', { text: 'Factory presets' }), ...factory.map(([id, preset]) => add(id, preset.label, preset.description, preset.colors[0])), factory.length ? null : el('p.st-hint', { text: 'Nothing found.' })].filter(Boolean);
      })];
    }

    effects() {
      const { app } = this; const t = root.AudioEditorI18n.t;
      return this.search('Search effects', (query) => Object.entries(FX.GROUPS).flatMap(([group, title]) => { const items = Object.entries(FX.EFFECTS).filter(([, effect]) => effect.group === group && (!query || `${effect.name} ${t(effect.name)} ${t(effect.about)}`.toLowerCase().includes(query))); return items.length ? [el('h3', { text: title }), ...items.map(([type, effect]) => this.row({ name: effect.name, note: effect.about, icon: 'audio-waveform', drag: ['fx', type], run: () => app.addEffect(type), runLabel: 'Add to the selected clip or track' }))] : []; }));
    }

    projects() {
      const { app } = this;
      return [el('div.st-browser-actions', {}, button('New', () => app.run('new'), { icon: 'file-plus' }), button('Open file', () => app.run('openFile'), { icon: 'folder-open' }), app.host.hasDrive ? button('Google Drive', () => app.run('drive'), { icon: 'google-drive' }) : null),
        ...(app.recent.length ? app.recent.map((item) => this.row({ name: item.name, own: true, note: `${new Date(item.savedAt).toLocaleString(root.document.documentElement.lang, { dateStyle: 'short', timeStyle: 'short' })}, ${M.formatTime(item.length, false)}`, noteOwn: true, icon: item.id === app.project.id ? 'circle-dot' : 'layers', run: item.id === app.project.id ? null : () => app.openProject(item.id), runIcon: 'folder-open', runLabel: 'Open project', menu: () => app.projectMenu(item) })) : [el('p.st-hint', { text: 'Projects saved on this device are listed here.' })]),
        el('p.st-hint', { text: 'The browser may erase its storage. Keep a copy of important projects with File, Save project file.' })];
    }
  }

  // ------------------------------------------------------------------
  // Inspector
  // ------------------------------------------------------------------
  class Inspector extends Panel {
    key() {
      const { app } = this; const owner = app.owner(); const item = owner.item;
      const { project } = app; const buses = project.tracks.filter((track) => track.type === 'bus').map((track) => [track.id, track.name]);
      return JSON.stringify([owner.kind, owner.id, app.selection.size > 1 ? app.selection.size : 1, item && item.fx ? item.fx.map((fx) => [fx.id, fx.type]) : [], item && item.type, item && item.locked, item && item.assetId ? M.modeOf(item) === 'custom' : 0, Boolean(item && item.frozen), item && (item.sends || []).map((send) => send.to), buses]);
    }

    build() { const owner = this.app.owner(); if (owner.kind === 'clip') return this.app.selection.size > 1 ? this.clips() : this.clip(); if (owner.kind === 'track') return this.track(); return this.master(); }
    title(kind, name, rename) { const head = el('header.st-inspector-head', {}, el('small', { text: kind }), name); if (rename) head.append(rename); return head; }
    section(title, open, ...children) { const node = el('details.st-section', { open }, el('summary', { text: title }, icon('chevron-down')), el('div', {}, children)); node.addEventListener('toggle', () => { this.app.view.sections[title] = node.open; this.app.saveView(); }); const saved = this.app.view.sections[title]; if (saved !== undefined) node.open = saved; return node; }

    // The effects of this item, with a switch each. Details are in the rack.
    rack() {
      const { app } = this; const owner = app.owner(); const list = el('div.st-fx-list');
      owner.item.fx.forEach((fx) => { const effect = FX.EFFECTS[fx.type]; if (!effect) return; const power = iconButton('power', `Turn ${effect.name} on or off`, () => app.editOwner('Effect on or off', (item) => { const found = item.fx.find((other) => other.id === fx.id); found.enabled = !found.enabled; })); this.watch(() => { const now = app.owner().item.fx.find((other) => other.id === fx.id); press(power, now && now.enabled); }); list.append(el('div.st-fx-row', {}, power, el('button.st-fx-name', { text: effect.name, onclick: () => app.showPanel('effects') }), iconButton('x', `Remove ${effect.name}`, () => app.removeEffect(fx.id)))); });
      return el('div', {}, list, el('div.st-row', {}, button('Add effect', (event) => app.effectMenu(event.currentTarget), { icon: 'plus' }), button('Preset', (event) => app.presetMenu(event.currentTarget), { icon: 'sparkles' })));
    }

    colors(read, write) { const row = el('div.st-colors', { role: 'group', 'aria-label': 'Color' }); M.COLORS.forEach((color, index) => { const swatch = el('button', { style: { background: color }, 'aria-label': `Color ${index + 1}`, onclick: () => write(color) }); this.watch(() => press(swatch, read() === color)); row.append(swatch); }); return row; }
    slide(label, options, read, write) { const { app } = this; return this.bind(slider({ label, ...options, value: read(), onInput: (value) => write(value) }), read); }

    clip() {
      const { app } = this; const id = app.owner().id; const get = () => (M.find(app.project, id) || {}).clip || M.createClip({ id: '', name: '', frames: 1 }, 0);
      const set = (label, change, key) => app.edit(label, (project) => { const found = M.find(project, id); if (found) change(found.clip, project, found.track); }, key && `${key}:${id}`);
      const slide = (label, name, options, change) => this.slide(label, options, () => get()[name], (value) => set(label, change ? (clip) => change(clip, value) : (clip) => { clip[name] = value; }, name));
      const time = (label, read, write) => this.bind(field({ label, parse: M.parseTime, inputmode: 'decimal', onCommit: (value) => set(label, (clip, project) => write(clip, value, project)) }), () => M.formatTime(read(get())));
      const flag = (label, name, iconName) => { const node = button(label, () => set(label, (clip) => { clip[name] = !clip[name]; }), { icon: iconName }); this.watch(() => press(node, get()[name])); return node; };
      return [
        this.title('Clip', this.bind(field({ label: 'Clip name', hideLabel: true, maxlength: 120, onCommit: (value) => set('Rename clip', (clip) => { clip.name = value; }) }), () => get().name)),
        this.section('Position', true, el('div.st-pair', {}, time('Start', (clip) => clip.start, (clip, value, project) => M.move(project, [id], value - clip.start)), time('Length', (clip) => clip.length, (clip, value, project) => M.trim(project, clip, 'end', clip.start + value))), el('div.st-pair', {}, time('End', M.clipEnd, (clip, value, project) => M.trim(project, clip, 'end', value)), time('Start inside the file', (clip) => clip.offset, (clip, value, project) => { const asset = project.assets[clip.assetId]; clip.offset = M.clamp(value, 0, Math.max(0, asset.frames - M.sourceLength(clip))); }))),
        this.section('Sound', true, slide('Gain', 'gain', { min: -60, max: 24, step: 0.1, reset: 0, format: db }), el('div.st-row', {}, button('Normalize', () => app.run('normalize')), flag('Reverse', 'reverse', 'flip-horizontal-2'), flag('Mute', 'muted'), (() => { const node = button('Draw the volume', () => app.run('toolEnvelope'), { icon: 'spline', title: 'Draw the volume on the clip (E)' }); this.watch(() => press(node, app.timeline.tool === 'envelope')); return node; })(), (() => { const node = button('Erase the volume line', () => app.run('clearVolume')); this.watch(() => { node.hidden = !get().envelope; }); return node; })())),
        this.section('Stereo', true, this.sides(get, set)),
        this.section('Speed and pitch', true,
          slide('Speed', 'speed', { min: 0.25, max: 4, log: true, step: 0.01, reset: 1, format: (v) => `${v.toFixed(2)}x` }, (clip, value) => M.setTiming(clip, { speed: value })),
          slide('Pitch', 'pitch', { min: -24, max: 24, step: 1, reset: 0, format: (v) => `${v > 0 ? '+' : ''}${v} st` }), slide('Fine tune', 'fineTune', { min: -100, max: 100, step: 1, reset: 0, format: (v) => `${v > 0 ? '+' : ''}${v} cents` }),
          slide('Time stretch', 'stretch', { min: 0.25, max: 4, log: true, step: 0.01, reset: 1, format: (v) => `${Math.round(v * 100)}%` }, (clip, value) => M.setTiming(clip, { stretch: value })),
          el('p.st-hint', { text: 'Speed works like a tape and moves the pitch. Time stretch changes the length and keeps the pitch.' })),
        this.section('Fades', true, el('div.st-pair', {}, time('Fade in', (clip) => clip.fadeIn, (clip, value) => { clip.fadeIn = Math.min(value, clip.length - clip.fadeOut); }), this.bind(select({ label: 'Shape', options: CURVES, onChange: (value) => set('Fade shape', (clip) => { clip.fadeInCurve = value; }) }), () => get().fadeInCurve)), el('div.st-pair', {}, time('Fade out', (clip) => clip.fadeOut, (clip, value) => { clip.fadeOut = Math.min(value, clip.length - clip.fadeIn); }), this.bind(select({ label: 'Shape', options: CURVES, onChange: (value) => set('Fade shape', (clip) => { clip.fadeOutCurve = value; }) }), () => get().fadeOutCurve))),
        this.section('Clip effects', true, this.rack()),
        this.section('Color and lock', false, this.colors(() => get().color, (color) => set('Color', (clip) => { clip.color = clip.color === color ? '' : color; })), el('div.st-row', {}, flag('Lock clip', 'locked', 'lock'))),
        this.section('More', false, el('div.st-row', {}, button('Edit in Simple Mode', () => app.run('clipToSimple')), button('Make one clip', () => app.run('consolidate')))),
      ];
    }

    // What each side of the clip plays.
    sides(get, set) {
      const { app } = this; const change = (label, i, write, key) => set(label, (clip) => M.setSides(clip, (sides) => { write(sides[i]); }), key && `${key}${i}`);
      const modes = [['stereo', 'Stereo'], ['swap', 'Channels swapped'], ['mono', 'Mono, both mixed'], ['left', 'Left channel on both sides'], ['right', 'Right channel on both sides'], ['onlyLeft', 'Left side only'], ['onlyRight', 'Right side only']]; if (M.modeOf(get()) === 'custom') modes.push(['custom', 'Custom']);
      const rows = ['Left', 'Right'].map((name, i) => {
        const flag = (text, label, key, className) => { const node = el(`button.st-flag${className}`, { text, title: label, 'aria-label': label, translate: 'no', onclick: () => change(key === 'off' ? 'Mute a channel' : 'Invert phase', i, (side) => { side[key] = !side[key]; }) }); this.watch(() => press(node, M.sidesOf(get())[i][key])); return node; };
        const row = el('div.st-side', {}, this.bind(slider({ label: name, min: -60, max: 24, step: 0.1, value: M.sidesOf(get())[i].gain, reset: 0, format: db, onInput: (value) => change('Channel volume', i, (side) => { side.gain = value; }, 'side') }), () => M.sidesOf(get())[i].gain), flag('M', i ? 'Mute the right channel' : 'Mute the left channel', 'off', '.mute'), flag('\u00D8', i ? 'Invert the phase of the right channel' : 'Invert the phase of the left channel', 'flip', '.phase'));
        this.watch(() => row.classList.toggle('none', !M.sidesOf(get())[i].from)); return row;
      });
      return [this.bind(select({ label: 'Channels', options: modes, onChange: (value) => { if (value !== 'custom') set('Channels', (clip) => M.setMode(clip, value)); } }), () => M.modeOf(get())), ...rows,
        el('div.st-row', {}, button('Swap', () => app.run('swapSides'), { icon: 'arrow-left-right', title: 'Swap left and right' }), button('Split into two tracks', () => app.run('splitStereo'), { icon: 'split' }), button('Normalize each channel', () => app.run('evenSides')))];
    }

    clips() {
      const { app } = this; const chosen = () => [...app.selection].map((id) => M.find(app.project, id)).filter(Boolean).map((found) => found.clip); const first = () => chosen()[0] || { gain: 0, speed: 1, pitch: 0 };
      const all = (label, key, change) => app.edit(label, (project) => [...app.selection].forEach((id) => { const found = M.find(project, id); if (found && !found.clip.locked && !found.track.locked) change(found.clip); }), `${key}:many`);
      return [this.title('Selection', el('strong', { text: `${app.selection.size} clips` })),
        this.section('Sound', true, this.slide('Gain', { min: -60, max: 24, step: 0.1, reset: 0, format: db }, () => first().gain, (value) => all('Gain', 'gain', (clip) => { clip.gain = value; })), this.slide('Speed', { min: 0.25, max: 4, log: true, step: 0.01, reset: 1, format: (v) => `${v.toFixed(2)}x` }, () => first().speed, (value) => all('Speed', 'speed', (clip) => M.setTiming(clip, { speed: value }))), this.slide('Pitch', { min: -24, max: 24, step: 1, reset: 0, format: (v) => `${v > 0 ? '+' : ''}${v} st` }, () => first().pitch, (value) => all('Pitch', 'pitch', (clip) => { clip.pitch = value; }))),
        this.section('Together', true, el('div.st-row', {}, button('Crossfade', () => app.run('crossfade'), { icon: 'blend' }), button('Normalize', () => app.run('normalize')), button('Stereo', (event) => app.stereoMenu({ anchor: event.currentTarget })), button('Reverse', () => app.run('reverse')), button('Make one clip', () => app.run('consolidate')), button('Preset', (event) => app.presetMenu(event.currentTarget), { icon: 'sparkles' }), button('Copy effects to all', () => app.run('spreadEffects'))))];
    }

    track() {
      const { app } = this; const { id } = app.owner(); const get = () => M.trackOf(app.project, id) || M.createTrack(app.project, 'audio'); const track = get(); const bus = track.type === 'bus';
      const set = (label, change, key) => app.edit(label, (project) => { const item = M.trackOf(project, id); if (item) change(item, project); }, key && `${key}:${id}`);
      const slide = (label, name, options) => this.slide(label, options, () => get()[name], (value) => set(label, (item) => { item[name] = value; }, name));
      const buses = app.project.tracks.filter((item) => item.type === 'bus' && item.id !== id);
      const sends = bus ? null : this.section('Sends', false, buses.length ? buses.map((item) => this.slide(item.name, { min: -60, max: 12, step: 0.5, reset: -60, format: (v) => (v <= -60 ? 'Off' : db(v)), words: true }, () => { const send = get().sends.find((other) => other.to === item.id); return send ? send.level : -60; }, (value) => set('Send level', (own) => { own.sends = own.sends.filter((other) => other.to !== item.id); if (value > -60) own.sends.push({ to: item.id, level: value }); }, `send-${item.id}`))) : el('p.st-hint', { text: 'A bus receives several tracks, for example to share one reverb.' }), button('New bus', () => app.run('addBus'), { icon: 'plus' }));
      return [
        this.title(bus ? 'Bus' : 'Track', this.bind(field({ label: 'Track name', hideLabel: true, maxlength: 80, onCommit: (value) => set('Rename track', (item) => { item.name = value; }) }), () => get().name)),
        this.section('Levels', true, this.slide('Volume', { min: -60, max: 12, step: 0.1, reset: 0, format: db }, () => get().volume, (value) => app.setFader(id, value)), slide('Pan', 'pan', { min: -100, max: 100, step: 1, reset: 0, format: pan, words: true }), slide('Input gain', 'gain', { min: -24, max: 24, step: 0.1, reset: 0, format: db }),
          bus ? null : el('div.st-pair', {}, this.bind(select({ label: 'Output', options: [['master', 'Master'], ...buses.map((item) => [item.id, item.name, true])], onChange: (value) => set('Output', (item) => { item.output = value; }) }), () => get().output), this.bind(select({ label: 'Group', options: [['', 'None'], ...['A', 'B', 'C', 'D', 'E', 'F'].map((name) => [name, name, true])], onChange: (value) => set('Group', (item) => { item.group = value; }) }), () => get().group)), bus ? null : el('p.st-hint', { text: 'Tracks in the same group share mute, solo and fader moves.' })),
        bus ? null : this.section('Display', true, this.bind(select({ label: 'Show clips as', options: [['', 'Waveform'], ['on', 'Spectrogram']], onChange: (value) => set('Display', (item) => { item.spectral = Boolean(value); }) }), () => (get().spectral ? 'on' : ''))),
        this.section('Track effects', true, track.frozen ? el('p.st-hint', { text: 'This track is frozen. Unfreeze it to change its clips and effects.' }) : this.rack()),
        sends,
        bus ? null : this.section('Whole track', false, this.slide('Speed of the track', { min: 0.25, max: 4, log: true, step: 0.01, reset: 1, format: (v) => `${v.toFixed(2)}x` }, () => get().speed || 1, (value) => app.setTrackSpeed(id, value)), el('div.st-row', {}, button(track.frozen ? 'Unfreeze' : 'Freeze', () => app.run('freeze'), { icon: 'snowflake' }), button('Render to a new track', () => app.run('bounce')), button('Stereo', (event) => app.stereoMenu({ anchor: event.currentTarget }))), el('p.st-hint', { text: 'A frozen track plays from a render, so its effects stop using the processor.' })),
        this.section('Color and lock', false, this.colors(() => get().color, (color) => set('Color', (item) => { item.color = color; })), el('div.st-row', {}, (() => { const node = button('Lock track', () => set('Lock track', (item) => { item.locked = !item.locked; }), { icon: 'lock' }); this.watch(() => press(node, get().locked)); return node; })())),
      ];
    }

    projectName() {
      const { app } = this; const name = field({ label: 'Project name', hideLabel: true, value: app.project.name, maxlength: 80, onCommit: (value) => { if (value.trim()) app.edit('Rename project', (project) => { project.name = value.trim(); }); else name.set(app.project.name); } });
      return name;
    }
    master() {
      const { app } = this; const get = () => app.project.master; const set = (label, change, key) => app.edit(label, (project) => change(project.master, project), key);
      return [this.title('Master', this.projectName()),
        this.section('Levels', true, this.slide('Volume', { min: -60, max: 12, step: 0.1, reset: 0, format: db }, () => get().volume, (value) => app.setFader('master', value)), this.bind(toggle('Master limiter', (on) => set('Master limiter', (master) => { master.limiter.enabled = on; })), () => get().limiter.enabled), this.slide('Ceiling', { min: -12, max: 0, step: 0.1, reset: -1, format: db }, () => get().limiter.ceiling, (value) => set('Limiter ceiling', (master) => { master.limiter.ceiling = value; }, 'ceiling')), el('p.st-hint', { text: 'The limiter keeps the mix from clipping. It does nothing while the mix stays under the ceiling.' })),
        this.section('Master effects', true, this.rack()),
        this.section('Whole project', false, this.slide('Speed of the project', { min: 0.25, max: 4, log: true, step: 0.01, reset: 1, format: (v) => `${v.toFixed(2)}x` }, () => app.project.speed || 1, (value) => app.setProjectSpeed(value)), el('div.st-row', {}, button('Tags and cover', () => app.run('metadata'), { icon: 'tag' })))];
    }
  }

  // ------------------------------------------------------------------
  // Mixer
  // ------------------------------------------------------------------
  class Mixer extends Panel {
    key() { const { project } = this.app; return JSON.stringify([project.tracks.map((track) => [track.id, track.type, track.color]), project.tracks.filter((track) => track.type === 'bus').map((track) => track.name)]); }
    build() {
      this.strips = new Map(); const { project } = this.app;
      return el('div.st-mixer', {}, el('div.st-mixer-tracks', {}, project.tracks.map((track) => this.strip(track)), el('div.st-mixer-add', {}, button('Track', () => this.app.run('addTrack'), { icon: 'plus' }), button('Bus', () => this.app.run('addBus'), { icon: 'plus' }))), this.strip(null));
    }
    strip(track) {
      const { app } = this; const id = track ? track.id : 'master'; const get = () => (track ? M.trackOf(app.project, id) : app.project.master) || track;
      const name = el('button.st-strip-name', { translate: track ? 'no' : undefined, text: track ? track.name : 'Master', onclick: () => app.selectTrack(id) }); const fx = el('button.st-strip-fx', { onclick: () => { app.selectTrack(id); app.showPanel('effects'); } });
      const bars = [el('b'), el('b')]; const rms = [el('i'), el('i')]; const peak = el('button.st-strip-peak', { title: 'Highest peak. Press to reset.', 'aria-label': 'Reset highest peak', translate: 'no', onclick: () => app.resetPeak(id) });
      const fader = this.bind(slider({ label: 'Volume', hideLabel: true, className: 'vertical', min: -60, max: 12, step: 0.1, value: get().volume, reset: 0, format: db, onInput: (value) => app.setFader(id, value) }), () => get().volume);
      const flags = track ? ['mute', 'solo'].map((key) => { const node = el(`button.st-flag.${key}`, { text: key === 'mute' ? 'M' : 'S', title: key === 'mute' ? 'Mute' : 'Solo', 'aria-label': key === 'mute' ? 'Mute' : 'Solo', translate: 'no', onclick: () => app.flagTrack(id, key) }); this.watch(() => press(node, get()[key])); return node; }) : [(() => { const node = el('button.st-flag.limit', { text: 'LIM', title: 'Master limiter', 'aria-label': 'Master limiter', translate: 'no', onclick: () => app.edit('Master limiter', (project) => { project.master.limiter.enabled = !project.master.limiter.enabled; }) }); this.watch(() => press(node, get().limiter.enabled)); return node; })()];
      const node = el(`div.st-strip${track ? '' : '.master'}`, { style: { '--own': track ? track.color : 'var(--vibe-primary)' }, role: 'group', 'aria-label': track ? undefined : 'Master' }, name, fx,
        track ? this.bind(slider({ label: 'Pan', hideLabel: true, min: -100, max: 100, step: 1, value: get().pan, reset: 0, format: pan, words: true, onInput: (value) => app.edit('Pan', (project) => { M.trackOf(project, id).pan = value; }, `pan:${id}`) }), () => get().pan) : this.loudness(),
        el('div.st-strip-flags', {}, flags), el('div.st-strip-body', {}, fader, el('div.st-strip-meter', { 'aria-hidden': 'true' }, el('span', {}, bars[0], rms[0]), el('span', {}, bars[1], rms[1]))), peak);
      if (track) this.watch(() => { const own = get(); if (name.textContent !== own.name) name.textContent = own.name; });
      this.watch(() => { const count = get().fx.filter((item) => item.enabled).length; fx.textContent = count === 1 ? '1 effect' : count ? `${count} effects` : 'No effects'; node.classList.toggle('selected', (app.selectedTrack || 'master') === id && !app.selection.size); });
      this.strips.set(id, { bars, rms, peak }); return node;
    }
    loudness() { this.lufs = el('output.st-strip-lufs', { translate: 'no' }); return el('div.st-strip-loud', { title: 'Integrated loudness since playback started' }, this.lufs); }
    frame() {
      if (!this.strips) return;
      this.strips.forEach((strip, id) => { const level = this.app.levels.get(id); const shares = level ? [...level.shown, ...level.rmsShown] : [-60, -60, -60, -60]; [...strip.bars, ...strip.rms].forEach((bar, i) => { const text = Math.max(0, Math.min(1, (shares[i] + 60) / 66)).toFixed(3); if (bar.share !== text) { bar.share = text; bar.style.setProperty('--level', text); } }); const top = level ? level.top : -Infinity; const text = meterDb(top); if (strip.peak.textContent !== text) { strip.peak.textContent = text; strip.peak.classList.toggle('over', top > -0.05); } });
      const level = this.app.levels.get('master'); if (this.lufs) { const text = `${meterDb(level ? level.integrated : -Infinity)} LUFS`; if (this.lufs.textContent !== text) this.lufs.textContent = text; }
    }
  }

  // ------------------------------------------------------------------
  // Effects rack
  // ------------------------------------------------------------------
  class Rack extends Panel {
    key() { const { app } = this; const owner = app.owner(); return JSON.stringify([owner.kind, owner.id, owner.name, Boolean(owner.item.frozen), app.selection.size > 1, owner.item.fx.map((fx) => [fx.id, fx.type])]); }
    build() {
      const { app } = this; const owner = app.owner(); this.meters = []; this.graphs = [];
      const where = { clip: 'Clip effects', track: 'Track effects', master: 'Master effects' }[owner.kind];
      const head = el('div.st-rack-head', {}, el('strong', { text: where }), el('span', { text: owner.name, translate: owner.kind === 'master' ? undefined : 'no' }), button('Add effect', (event) => app.effectMenu(event.currentTarget), { icon: 'plus' }), button('Preset', (event) => app.presetMenu(event.currentTarget), { icon: 'sparkles' }), button('Chains', (event) => app.chainMenu(event.currentTarget), { icon: 'layers' }));
      if (owner.item.frozen) return [head, el('p.st-hint', { text: 'This track is frozen. Unfreeze it to change its clips and effects.' })];
      return [head, owner.item.fx.length ? el('div.st-rack', { tabIndex: 0, role: 'group', 'aria-label': where, onwheel: sideways }, owner.item.fx.map((fx, index) => this.card(fx, index, owner.item.fx.length))) : el('p.st-hint', { text: 'No effects yet. Add one, or apply a preset. The sound goes through them from left to right.' })];
    }
    read(id) { const item = this.app.owner().item.fx.find((fx) => fx.id === id); return item ? { ...item, params: FX.sanitize(item.type, item.params) } : null; }

    card(fx, index, count) {
      const { app } = this; const effect = FX.EFFECTS[fx.type]; if (!effect) return el('div.st-card', {}, el('p.st-hint', { text: 'This effect was made with a newer version.' }));
      const change = (label, key, write) => app.editOwner(label, (item) => { const found = item.fx.find((other) => other.id === fx.id); if (found) { found.params = FX.sanitize(found.type, found.params); write(found.params, found); } }, key && `fx:${fx.id}:${key}`);
      const power = iconButton('power', `Turn ${effect.name} on or off`, () => change('Effect on or off', '', (params, own) => { own.enabled = !own.enabled; }));
      const card = el(`div.st-card${fx.type === 'eq' ? '.wide' : ''}`, {}, el('div.st-card-head', {}, power, el('strong', { text: effect.name }), iconButton('chevron-left', 'Move earlier', () => app.moveEffect(fx.id, -1), { disabled: index === 0 }), iconButton('chevron-right', 'Move later', () => app.moveEffect(fx.id, 1), { disabled: index === count - 1 }), iconButton('x', `Remove ${effect.name}`, () => app.removeEffect(fx.id))));
      this.watch(() => { const own = this.read(fx.id); press(power, own && own.enabled); card.classList.toggle('off', !(own && own.enabled)); });
      if (fx.type === 'eq') card.append(this.equalizer(fx, change));
      Object.entries(effect.controls).forEach(([key, control]) => card.append(this.bind(slider({ label: control.label, min: control.min, max: control.max, step: control.step, log: control.curve === 'log', value: this.read(fx.id).params[key], reset: control.value, format: control.format, onInput: (value) => change(control.label, key, (params) => { params[key] = value; }) }), () => (this.read(fx.id) || { params: { [key]: control.value } }).params[key])));
      if (['compressor', 'limiter', 'gate', 'deesser', 'vocal'].includes(fx.type)) { const bar = el('b'); const text = el('output', { translate: 'no', text: '0.0 dB' }); card.append(el('div.st-reduction', {}, el('span', { text: 'Gain reduction' }), text, el('span.st-reduction-bar', { 'aria-hidden': 'true' }, bar))); this.meters.push({ id: fx.id, bar, text }); }
      return card;
    }

    // Drag a dot to move a band. The wheel, or Q below, changes its width.
    equalizer(fx, change) {
      const { app } = this; const canvas = el('canvas.st-eq', { tabIndex: 0, role: 'img', 'aria-label': 'Equalizer curve. Use the fields below to change it with the keyboard.' }); let chosen = 1; const RANGE = 24;
      const get = () => this.read(fx.id).params.bands; const toX = (f, w) => Math.log(f / 20) / Math.log(1000) * w; const toF = (x, w) => 20 * 1000 ** (x / w); const toY = (g, h) => h / 2 - g / RANGE * (h / 2 - 8); const toG = (y, h) => (h / 2 - y) / (h / 2 - 8) * RANGE;
      const draw = () => {
        const { context: c, width: w, height: h } = Ui.canvasOf(canvas); const color = Ui.colors(); if (!w) return; const bands = get();
        c.font = `500 10px ${color.font}`; c.fillStyle = color.faint; [50, 100, 200, 500, 1000, 2000, 5000, 10000].forEach((f) => { const x = Math.round(toX(f, w)); c.fillStyle = color.line; c.fillRect(x, 0, 1, h); c.fillStyle = color.faint; c.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x + 3, h - 4); }); [-12, 0, 12].forEach((g) => { c.fillStyle = g ? color.line : color.strong; c.fillRect(0, Math.round(toY(g, h)), w, 1); });
        const live = this.spectrum; if (live) { c.fillStyle = color.strong; c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w; x += 3) c.lineTo(x, h - Math.max(0, live(toF(x, w))) * h * 0.8); c.lineTo(w, h); c.fill(); }
        const points = Array.from({ length: Math.ceil(w / 2) + 1 }, (_, i) => toF(i * 2, w)); const curve = FX.eqResponse(bands, points, RATE);
        c.strokeStyle = color.primary; c.lineWidth = 2; c.beginPath(); curve.forEach((g, i) => c.lineTo(i * 2, toY(M.clamp(g, -30, 30), h))); c.stroke(); c.lineTo(w, toY(0, h)); c.lineTo(0, toY(0, h)); c.globalAlpha = 0.14; c.fillStyle = color.primary; c.fill(); c.globalAlpha = 1;
        bands.forEach((band, i) => { const x = toX(band.frequency, w); const y = toY(FX.isCut(band) ? 0 : band.gain, h); c.beginPath(); c.arc(x, y, i === chosen ? 9 : 7, 0, 7); c.fillStyle = band.enabled ? color.secondary : color.faint; c.fill(); c.fillStyle = '#111318'; c.textAlign = 'center'; c.fillText(String(i + 1), x, y + 3.5); c.textAlign = 'start'; if (i === chosen) { c.strokeStyle = color.text; c.lineWidth = 1.5; c.stroke(); } });
      };
      const at = (event) => { const box = canvas.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top, w: box.width, h: box.height }; };
      const nearest = (event) => { const { x, y, w, h } = at(event); let best = -1; let gap = 22; get().forEach((band, i) => { const d = Math.hypot(toX(band.frequency, w) - x, toY(FX.isCut(band) ? 0 : band.gain, h) - y); if (d < gap) { gap = d; best = i; } }); return best; };
      const setBand = (index, values, key) => change('Equalizer', key || `band${index}`, (params) => { Object.assign(params.bands[index], values); });
      canvas.addEventListener('pointerdown', (event) => { const hit = nearest(event); if (hit < 0) return; event.preventDefault(); chosen = hit; sync(); Ui.drag(event, (next) => { const { x, y, w, h } = at(next); const band = get()[chosen]; setBand(chosen, { frequency: Math.round(M.clamp(toF(x, w), 20, 20000)), ...(FX.isCut(band) ? {} : { gain: Math.round(M.clamp(toG(y, h), -RANGE, RANGE) * 10) / 10 }) }); }); });
      canvas.addEventListener('dblclick', (event) => { const hit = nearest(event); if (hit >= 0) setBand(hit, { gain: 0 }); });
      canvas.addEventListener('wheel', (event) => { event.preventDefault(); setBand(chosen, { q: M.clamp(get()[chosen].q * Math.exp(-event.deltaY * 0.002), 0.1, 18) }); }, { passive: false });
      const picks = el('div.st-eq-picks', { role: 'group', 'aria-label': 'Band' }, get().map((band, i) => el('button', { text: String(i + 1), translate: 'no', onclick: () => { chosen = i; sync(); } })));
      const on = toggle('On', (value) => setBand(chosen, { enabled: value }, 'on')); const kind = select({ label: 'Type', options: [['bell', 'Bell'], ['lowshelf', 'Low shelf'], ['highshelf', 'High shelf'], ['lowcut', 'Low cut'], ['highcut', 'High cut']], onChange: (value) => setBand(chosen, { type: value }, 'type') });
      const number = (label, read, write) => field({ label, inputmode: 'decimal', parse: (text) => { const value = parseFloat(String(text).replace(',', '.')); return Number.isFinite(value) ? value * (/k/i.test(text) ? 1000 : 1) : null; }, onCommit: write });
      const f = number('Frequency', null, (value) => setBand(chosen, { frequency: M.clamp(value, 20, 20000) })); const g = number('Gain', null, (value) => setBand(chosen, { gain: M.clamp(value, -36, 36) })); const q = number('Width (Q)', null, (value) => setBand(chosen, { q: M.clamp(value, 0.1, 18) }));
      const sync = () => { const own = this.read(fx.id); if (!own) return; const band = own.params.bands[chosen] || own.params.bands[0]; [...picks.children].forEach((node, i) => press(node, i === chosen)); on.set(band.enabled); kind.set(band.type); f.set(`${Math.round(band.frequency)} Hz`); g.set(`${band.gain.toFixed(1)} dB`); q.set(band.q.toFixed(2)); g.input.disabled = FX.isCut(band); draw(); };
      this.watch(sync); this.graphs.push(draw); root.requestAnimationFrame(sync);
      return el('div.st-eq-wrap', {}, canvas, el('div.st-eq-fields', {}, picks, on, kind, f, g, q));
    }

    frame() {
      const { app } = this; const owner = app.owner(); if (!this.meters) return;
      this.meters.forEach((meter) => { const value = app.playing ? Math.min(0, app.engine.reduction(owner.id, meter.id)) : 0; const text = `${value.toFixed(1)} dB`; if (meter.text.textContent !== text) { meter.text.textContent = text; meter.bar.style.setProperty('--level', Math.min(1, -value / 24).toFixed(3)); } });
      if (this.graphs.length && app.playing && !app.lite) {
        const strip = app.engine.scope(owner.kind === 'clip' ? (M.find(app.project, owner.id) || { track: {} }).track.id : owner.id);
        if (strip) { if (!this.bins) this.bins = new Float32Array(strip.scope.frequencyBinCount); strip.scope.getFloatFrequencyData(this.bins); const size = strip.scope.fftSize; this.spectrum = (hz) => (this.bins[Math.min(this.bins.length - 1, Math.round(hz / RATE * size))] + 95 + Math.log2(hz / 1000) * 3) / 85; this.graphs.forEach((draw) => draw()); }
      } else if (this.spectrum) { this.spectrum = null; this.graphs.forEach((draw) => draw()); }
    }
  }

  // ------------------------------------------------------------------
  // Automation
  // ------------------------------------------------------------------
  class Automation extends Panel {
    key() { const { app } = this; const owner = app.stripOwner(); return JSON.stringify([owner.id, owner.name, owner.item.fx.map((fx) => [fx.id, fx.type])]); }
    build() {
      const { app } = this; const owner = app.stripOwner(); const targets = app.laneTargets(owner);
      if (!targets.some(([key]) => key === app.view.lane)) app.view.lane = 'volume';
      const pick = select({ label: 'Control', options: targets.map(([key, label]) => [key, label]), value: app.view.lane, onChange: (value) => { app.view.lane = value; this.chosen = null; app.timeline.redraw(); this.refresh(); } });
      const on = toggle('Active', (value) => this.change('Automation on or off', (lane) => { lane.on = value; })); this.value = el('output', { translate: 'no' });
      this.watch(() => { const lane = this.lane(); on.set(!lane || lane.on); });
      this.canvas = el('canvas.st-auto', { tabIndex: 0, role: 'application', 'aria-label': 'Automation line. Click to add a point, drag to move it, Delete to remove it. Arrow keys choose and move points.' }); this.bindCanvas(); this.watch(() => this.draw());
      return [el('div.st-rack-head', {}, el('strong', { text: 'Automation' }), el('span', { text: owner.name, translate: owner.id === 'master' ? undefined : 'no' }), pick, on, button('Clear line', () => this.change('Clear automation', (lane) => { lane.points = []; })), this.value), this.canvas, el('p.st-hint', { text: 'The volume line adds to the fader: 0 dB changes nothing. Other lines replace their control while the project plays.' })];
    }
    lane(project) { const owner = this.app.stripOwner(project); return owner.item.automation[this.app.view.lane] || null; }
    change(label, write, key) { this.app.edit(label, () => { const { item } = this.app.stripOwner(); if (!item.automation[this.app.view.lane]) item.automation[this.app.view.lane] = { on: true, points: [] }; write(item.automation[this.app.view.lane], item); }, key); }
    info() { return this.app.laneInfo(this.app.stripOwner().item, this.app.view.lane); }

    // Lines up with the timeline above it.
    get offset() { return this.app.timeline.canvas.getBoundingClientRect().left - this.canvas.getBoundingClientRect().left; }
    draw() {
      if (!this.canvas || !this.canvas.isConnected) return; const { context: c, width: w, height: h } = Ui.canvasOf(this.canvas, this.app.lite ? 1.5 : 2); if (!w) return; const color = Ui.colors(); const { timeline } = this.app; const info = this.info(); const off = this.offset; const py = (v) => 8 + (1 - info.toShare(v)) * (h - 16); const px = (t) => timeline.x(t) + off;
      c.font = `500 10px ${color.font}`; c.textBaseline = 'middle'; [0, 0.25, 0.5, 0.75, 1].forEach((share) => { const y = Math.round(8 + (1 - share) * (h - 16)); c.fillStyle = color.line; c.fillRect(0, y, w, 1); c.fillStyle = color.faint; c.fillText(root.AudioEditorI18n.t(info.format(info.fromShare(share))), 8, y - (share === 0 ? 7 : -8)); });
      const step = timeline.grid * 4; c.fillStyle = color.line; for (let i = Math.max(0, Math.ceil(timeline.scroll / step)); px(i * step) < w; i++) if (px(i * step) >= off) c.fillRect(Math.round(px(i * step)), 0, 1, h);
      const lane = this.lane(); const points = lane ? lane.points : []; c.globalAlpha = !lane || lane.on ? 1 : 0.4;
      c.strokeStyle = points.length ? color.secondary : color.faint; c.lineWidth = 2; if (!points.length) c.setLineDash([5, 5]); c.beginPath(); c.moveTo(0, py(points.length ? points[0].v : info.rest)); if (points.length) points.forEach((point) => c.lineTo(px(point.t), py(point.v))); c.lineTo(w, py(points.length ? points[points.length - 1].v : info.rest)); c.stroke(); c.setLineDash([]);
      points.forEach((point) => { const x = px(point.t); if (x < -8 || x > w + 8) return; c.beginPath(); c.arc(x, py(point.v), point === this.chosenPoint() ? 7 : 5, 0, 7); c.fillStyle = point === this.chosenPoint() ? color.text : color.secondary; c.fill(); }); c.globalAlpha = 1;
      const head = px(this.app.position()); c.fillStyle = '#ff574d'; if (head >= off && head < w) c.fillRect(Math.round(head), 0, 1, h);
      const point = this.chosenPoint(); const text = point ? `${M.formatTime(point.t)}  ${root.AudioEditorI18n.t(info.format(point.v))}` : ''; if (this.value.textContent !== text) this.value.textContent = text;
    }
    chosenPoint() { const lane = this.lane(); return lane && this.chosen !== null && this.chosen !== undefined ? lane.points.find((point) => point.t === this.chosen) || null : null; }
    bindCanvas() {
      const { canvas, app } = this; const at = (event) => { const box = canvas.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top, h: box.height }; };
      const hit = (event) => { const { x, y, h } = at(event); const info = this.info(); const lane = this.lane(); if (!lane) return null; let best = null; let gap = event.pointerType === 'touch' ? 22 : 12; lane.points.forEach((point) => { const d = Math.hypot(app.timeline.x(point.t) + this.offset - x, 8 + (1 - info.toShare(point.v)) * (h - 16) - y); if (d < gap) { gap = d; best = point; } }); return best; };
      const place = (event) => { const { x, y, h } = at(event); const info = this.info(); return { t: app.timeline.snapped(app.timeline.frame(x - this.offset), event), v: info.round(info.fromShare(M.clamp(1 - (y - 8) / (h - 16), 0, 1))) }; };
      canvas.addEventListener('pointerdown', (event) => {
        if (event.button) return; event.preventDefault(); canvas.focus({ preventScroll: true }); if (at(event).x < this.offset - 6) return;
        const old = hit(event); let current = old ? old.t : null; app.beginDrag(old ? 'Move automation point' : 'Add automation point');
        const put = (next) => { const to = place(next); app.dragTo((project) => { const { item } = app.stripOwner(project); const lane = item.automation[app.view.lane] || (item.automation[app.view.lane] = { on: true, points: [] }); const own = current === null ? null : lane.points.find((point) => point.t === current); const made = M.setPoint(lane, to.t, to.v, own); this.chosen = made.t; }); this.draw(); };
        if (!old) put(event); else { this.chosen = old.t; this.draw(); } let moved = !old;
        Ui.drag(event, (next) => { moved = true; put(next); }, (next, cancel) => { app.timeline.snapLine = null; app.endDrag(moved && !cancel); });
      });
      const drop = () => { const point = this.chosenPoint(); if (!point) return; const t = point.t; this.chosen = null; this.change('Remove automation point', (lane) => { lane.points = lane.points.filter((item) => item.t !== t); }); };
      canvas.addEventListener('dblclick', (event) => { const point = hit(event); if (point) { this.chosen = point.t; drop(); } });
      canvas.addEventListener('keydown', (event) => {
        const lane = this.lane(); if (!lane || !lane.points.length) return; const index = lane.points.findIndex((point) => point.t === this.chosen); const info = this.info();
        if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); drop(); } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); const next = lane.points[M.clamp(index + (event.key === 'ArrowLeft' ? -1 : 1), 0, lane.points.length - 1)]; this.chosen = next.t; app.timeline.reveal(next.t); this.draw(); app.announce(`${M.formatTime(next.t)}, ${info.format(next.v)}`); } else if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && index >= 0) { event.preventDefault(); event.stopPropagation(); const v = info.round(info.fromShare(M.clamp(info.toShare(lane.points[index].v) + (event.key === 'ArrowUp' ? 0.02 : -0.02), 0, 1))); this.change('Move automation point', (own) => { own.points[index].v = v; }, 'auto-key'); }
      });
    }
    frame() { const x = this.app.position(); const view = `${x}|${this.app.timeline.scroll}|${this.app.timeline.perPixel}`; if (view !== this.view) { this.view = view; this.draw(); } }
  }

  // ------------------------------------------------------------------
  // Analysis
  // ------------------------------------------------------------------
  class Analysis extends Panel {
    constructor(app, node) { super(app, node); this.source = 'master'; }
    key() { return JSON.stringify(this.app.project.tracks.map((track) => [track.id, track.name])); }
    build() {
      const { app } = this; if (this.source !== 'master' && !M.trackOf(app.project, this.source)) this.source = 'master';
      const pick = select({ label: 'Listen to', options: [['master', 'Master'], ...app.project.tracks.map((track) => [track.id, track.name, true])], value: this.source, onChange: (value) => { this.source = value; this.rows = null; } });
      this.spectrum = el('canvas', { role: 'img', 'aria-label': 'Frequency spectrum' }); this.history = el('canvas', { role: 'img', 'aria-label': 'Spectrogram' }); this.stereo = el('canvas', { role: 'img', 'aria-label': 'Stereo image' });
      this.values = {}; const value = (key, label, title) => { this.values[key] = el('output', { translate: 'no', text: '-\u221E' }); return el('div', { title }, el('span', { text: label }), this.values[key]); };
      return [el('div.st-rack-head', {}, el('strong', { text: 'Audio Analysis' }), pick, button('Measure again', () => app.resetLoudness())), el('div.st-analysis', {}, el('figure', {}, this.spectrum, el('figcaption', { text: 'Spectrum' })), el('figure', {}, this.history, el('figcaption', { text: 'Spectrogram' })), el('figure.small', {}, this.stereo, el('figcaption', { text: 'Stereo image' })), el('div.st-values', {}, value('integrated', 'Integrated loudness', 'LUFS of everything played since the last start'), value('short', 'Short-term', 'LUFS of the last 3 seconds'), value('momentary', 'Momentary', 'LUFS of the last 0.4 seconds'), value('truePeak', 'True peak', 'Highest level between samples, in dBTP'), value('correlation', 'Correlation', '1 is mono, 0 is wide, below 0 disappears in mono')))];
    }
    frame() {
      const { app } = this; if (!this.spectrum || !this.spectrum.isConnected) return; const color = Ui.colors(); const level = app.levels.get('master') || {};
      const put = (key, text) => { if (this.values[key].textContent !== text) this.values[key].textContent = text; };
      put('integrated', `${meterDb(level.integrated)} LUFS`); put('short', `${meterDb(level.short)} LUFS`); put('momentary', `${meterDb(level.momentary)} LUFS`); put('truePeak', `${meterDb(level.truePeak)} dB`);
      const strip = app.playing ? app.engine.scope(this.source) : null; if (!strip) { if (!this.still) { this.still = true; Ui.canvasOf(this.spectrum); Ui.canvasOf(this.stereo); } return; } this.still = false;
      if (!this.bins) { this.bins = new Float32Array(strip.scope.frequencyBinCount); this.left = new Float32Array(2048); this.right = new Float32Array(2048); }
      strip.scope.getFloatFrequencyData(this.bins); const size = strip.scope.fftSize; const at = (share) => 20 * 1000 ** share;
      const peak = (a, b) => { const from = Math.max(1, Math.floor(a / RATE * size)); const to = Math.max(from + 1, Math.ceil(b / RATE * size)); let top = -160; for (let i = from; i < to && i < this.bins.length; i++) if (this.bins[i] > top) top = this.bins[i]; return top; };
      { const { context: c, width: w, height: h } = Ui.canvasOf(this.spectrum, app.lite ? 1 : 2); c.font = `500 10px ${color.font}`; [100, 1000, 10000].forEach((f) => { const x = Math.log(f / 20) / Math.log(1000) * w; c.fillStyle = color.line; c.fillRect(x, 0, 1, h); c.fillStyle = color.faint; c.fillText(f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`, x + 4, 11); }); const fill = c.createLinearGradient(0, 0, w, 0); fill.addColorStop(0, color.primary); fill.addColorStop(1, color.secondary); c.fillStyle = fill; const step = 4; for (let x = 0; x < w; x += step) { const v = Math.max(0, Math.min(1, (peak(at(x / w), at((x + step) / w)) + 95) / 90)); c.fillRect(x, h - v * h, step - 1, v * h); } }
      { const w = Math.max(1, Math.round(this.history.clientWidth)); const h = Math.max(1, Math.round(this.history.clientHeight)); if (this.history.width !== w || this.history.height !== h) { this.history.width = w; this.history.height = h; } const c = this.history.getContext('2d'); c.drawImage(this.history, -1, 0); const column = c.createImageData(1, h); for (let y = 0; y < h; y++) { const share = 1 - y / h; const v = Math.max(0, Math.min(1, (peak(at(share), at(Math.min(1, share + 1 / h))) + 100) / 80)); column.data.set([v * v * 255, Math.max(0, v * 1.5 - 0.5) * 235, Math.min(1, v * 1.9) * 200, 255], y * 4); } c.putImageData(column, w - 1, 0); }
      strip.sides[0].getFloatTimeDomainData(this.left); strip.sides[1].getFloatTimeDomainData(this.right); let ab = 0; let aa = 1e-12; let bb = 1e-12; for (let i = 0; i < 2048; i++) { ab += this.left[i] * this.right[i]; aa += this.left[i] ** 2; bb += this.right[i] ** 2; } const correlation = ab / Math.sqrt(aa * bb); put('correlation', aa + bb < 1e-8 ? '-' : correlation.toFixed(2));
      { const { context: c, width: w, height: h } = Ui.canvasOf(this.stereo, 1); const middle = w / 2; const base = h - 14; const scale = Math.min(w / 2, h - 18); c.strokeStyle = color.line; c.beginPath(); c.moveTo(middle, base); c.lineTo(middle - scale * 0.7, base - scale * 0.7); c.moveTo(middle, base); c.lineTo(middle + scale * 0.7, base - scale * 0.7); c.moveTo(middle, base); c.lineTo(middle, base - scale); c.stroke(); c.fillStyle = color.secondary; const louder = 0.7 / Math.max(0.05, Math.sqrt(Math.max(aa, bb) / 2048) * 3); for (let i = 0; i < 2048; i += 3) { const l = this.left[i] * louder; const r = this.right[i] * louder; const side = (r - l) * 0.707; const mid = Math.abs(l + r) * 0.707; c.fillRect(middle + side * scale, base - mid * scale, 1.5, 1.5); } const x = middle + correlation * (w / 2 - 8); c.fillStyle = color.line; c.fillRect(8, h - 6, w - 16, 3); c.fillStyle = correlation < 0 ? '#ff574d' : color.primary; c.fillRect(Math.min(middle, x), h - 6, Math.abs(x - middle), 3); }
    }
  }

  // ------------------------------------------------------------------
  // Clip editor: one clip, large
  // ------------------------------------------------------------------
  class ClipEditor extends Panel {
    constructor(app, node) { super(app, node); this.silence = { threshold: -45, minimum: 0.4 }; }
    get clip() { const owner = this.app.owner(); return owner.kind === 'clip' ? owner.item : null; }
    key() { const { clip } = this; const id = clip ? clip.id : ''; if (id !== this.last) { this.last = id; this.range = null; this.quiet = null; } return `${id}|${clip && clip.locked}`; }
    build() {
      const { app, clip } = this; if (!clip) return el('p.st-hint', { text: 'Select a clip to edit it here. Double-click a clip to open it.' });
      this.canvas = el('canvas.st-clip-wave', { role: 'img', 'aria-label': 'Clip waveform. Drag to select a part of it.' }); this.info = el('output', { translate: 'no' });
      const inside = (label, change) => button(label, () => { if (!this.range) { app.message('Drag over the waveform to select a part first.', 'info'); return; } const { from, to } = this.range; const start = this.clip.start; app.edit(label, (project) => change(project, start + from, start + to)); this.range = null; this.refresh(); }); const { id } = clip;
      const trackIdOf = (project) => M.find(project, id).track.id;
      const isolate = (project, from, to) => { const [right] = M.split(project, from, [id]); M.split(project, to, [right || id]); };
      this.bindCanvas(); this.watch(() => this.draw());
      const threshold = slider({ label: 'Silence below', min: -70, max: -20, step: 1, value: this.silence.threshold, reset: -45, format: (v) => `${v} dB`, onInput: (v, done) => { this.silence.threshold = v; if (done) this.preview(); } }); const minimum = slider({ label: 'At least', min: 0.1, max: 3, step: 0.1, value: this.silence.minimum, reset: 0.4, format: (v) => `${v.toFixed(1)} s`, onInput: (v, done) => { this.silence.minimum = v; if (done) this.preview(); } });
      return [el('div.st-rack-head', {}, el('strong', { text: 'Clip Editor' }), el('span', { text: clip.name, translate: 'no' }), this.info), this.canvas,
        el('div.st-clip-tools', {}, el('div', {}, el('h4', { text: 'Selected part' }), el('div.st-row', {}, inside('Keep only this', (project, from, to) => { const { clip: own } = M.find(project, id); M.trim(project, own, 'end', to); M.trim(project, own, 'start', from); }), inside('Cut out', (project, from, to) => M.removeRange(project, [trackIdOf(project)], from, to, false)), inside('Cut out and close gap', (project, from, to) => M.removeRange(project, [trackIdOf(project)], from, to, true)), inside('Split around it', (project, from, to) => isolate(project, from, to)), ...['Mute left here', 'Mute right here'].map((label, side) => inside(label, (project, from, to) => M.muteSide(project, [], side, { from, to, tracks: [trackIdOf(project)] }))))),
          el('div', {}, el('h4', { text: 'Whole clip' }), el('div.st-row', {}, button('Fade in to selection', () => this.fade('in')), button('Fade out from selection', () => this.fade('out')), button('Normalize', () => app.run('normalize')), button('Find tempo and key', () => app.run('detect')))),
          el('div', {}, el('h4', { text: 'Silence' }), el('div.st-pair', {}, threshold, minimum), el('div.st-row', {}, button('Preview', () => this.preview()), button('Remove silence', () => this.removeSilence(true)), button('Mute silence', () => this.removeSilence(false)))))];
    }
    fade(side) { const { range, clip } = this; if (!range) { this.app.message('Drag over the waveform to select a part first.', 'info'); return; } this.app.edit(side === 'in' ? 'Fade In' : 'Fade Out', (project) => { const own = M.find(project, clip.id).clip; if (side === 'in') { own.fadeIn = Math.min(range.to, own.length - own.fadeOut); } else own.fadeOut = Math.min(own.length - range.from, own.length - own.fadeIn); }); }
    async preview() { this.quiet = await this.app.findSilence(this.clip, this.silence); this.draw(); return this.quiet; }
    async removeSilence(ripple) { const { clip, app } = this; const quiet = await this.preview(); if (!quiet.length) { app.message('No matching silence detected.', 'info'); return; } app.edit(ripple ? 'Remove Silence' : 'Mute silence', (project) => { const { track } = M.find(project, clip.id); [...quiet].reverse().forEach(([from, to]) => M.removeRange(project, [track.id], clip.start + from, clip.start + to, ripple)); }); this.quiet = null; }
    bindCanvas() { const { canvas } = this; const at = (event) => { const box = canvas.getBoundingClientRect(); return Math.round(M.clamp((event.clientX - box.left) / box.width, 0, 1) * this.clip.length); }; canvas.addEventListener('pointerdown', (event) => { if (event.button || !this.clip) return; event.preventDefault(); const start = at(event); let moved = false; Ui.drag(event, (next) => { const now = at(next); if (Math.abs(now - start) / this.clip.length * canvas.clientWidth < 3) return; moved = true; this.range = { from: Math.min(start, now), to: Math.max(start, now) }; this.draw(); }, () => { if (!moved) { this.range = null; this.app.seek(this.clip.start + start); this.draw(); } }); }); }
    draw() {
      const { canvas, clip, app } = this; if (!canvas || !canvas.isConnected || !clip) return; const found = M.find(app.project, clip.id); const { context: c, width: w, height: h } = Ui.canvasOf(canvas, app.lite ? 1.5 : 2); if (!w) return; const color = Ui.colors(); const { timeline } = app; const own = clip.color || found.track.color;
      const keep = [timeline.perPixel, timeline.scroll]; timeline.perPixel = clip.length / w; timeline.scroll = clip.start; c.fillStyle = timeline.tint(own, 0.14); c.fillRect(0, 0, w, h); timeline.spectral = found.track.spectral; const queue = timeline.missing; timeline.missing = []; timeline.waves(c, clip, 0, 0, h, 0, w, own, color).forEach((lane) => timeline.tag(c, lane, null, 0, w, color)); app.bank.want('clip', timeline.missing); timeline.missing = queue; timeline.drawFades(c, clip, 0, w, 0, h, color); if (clip.envelope) timeline.drawEnvelope(c, clip, 0, 0, h, 0, w, color, false); [timeline.perPixel, timeline.scroll] = keep;
      const x = (frame) => frame / clip.length * w; if (this.quiet) { c.fillStyle = 'rgba(255,87,77,.28)'; this.quiet.forEach(([from, to]) => c.fillRect(x(from), 0, x(to) - x(from), h)); }
      if (this.range) { c.fillStyle = timeline.tint(color.primary, 0.32); c.fillRect(x(this.range.from), 0, x(this.range.to) - x(this.range.from), h); }
      const head = app.position() - clip.start; if (head >= 0 && head <= clip.length) { c.fillStyle = '#ff574d'; c.fillRect(Math.round(x(head)), 0, 1.5, h); }
      const text = this.range ? `${M.formatTime(this.range.from)} - ${M.formatTime(this.range.to)}` : M.formatTime(clip.length); if (this.info.textContent !== text) this.info.textContent = text;
    }
    frame() { const x = this.app.position(); if (x !== this.at) { this.at = x; this.draw(); } }
  }

  // ------------------------------------------------------------------
  // AI
  // ------------------------------------------------------------------
  class AiPanel extends Panel {
    constructor(app, node) { super(app, node); this.amount = 90; this.only = false; }
    key() { return `${this.app.ai.version}|${Boolean(this.app.ai.running)}|${this.app.selection.size}`; }
    build() {
      const { app } = this; const { ai } = app; const line = (task) => { const model = app.host.ai.chosen(task); return el('p.st-ai-model', {}, el('span', { text: 'AI model:' }), ' ', el('strong', { text: model.name, translate: 'no' }), ' ', el('small', { text: model.level }), ' ', el('button.text-btn', { text: 'Change', onclick: () => app.host.ai.choose(task) })); };
      const none = !app.selection.size; const tool = (title, text, task, ...controls) => el('div.st-ai-tool', {}, el('strong', { text: title }), el('p', { text }), line(task), ...controls);
      return [el('div.st-rack-head', {}, el('strong', { text: 'AI Tools' }), button('Model manager', () => app.run('models'), { icon: 'hard-drive' }), none ? el('span', { text: 'Select a clip first.' }) : null),
        el('div.st-ai', {}, tool('Split into parts', 'Puts vocals, drums and the rest on their own tracks, in time with the original. The original clip is muted.', 'split', button('Split the clip', () => app.run('aiSplit'), { icon: 'split', disabled: none || Boolean(ai.running) })),
          tool('Remove backing vocals', 'Puts the lead voice, the backing vocals and the instrumental on their own tracks. The original clip is muted.', 'voices', el('label.st-ai-check', {}, el('input', { type: 'checkbox', checked: this.only, onchange: (event) => { this.only = event.target.checked; } }), el('span', { text: 'This audio has only vocals, with no instruments' })), button('Separate the voices', () => app.run('aiVoices'), { icon: 'users-round', disabled: none || Boolean(ai.running) })),
          tool('Remove noise from a voice', 'Cleans hiss, fans and street noise from a recording. Made for speech: it damages music.', 'denoise', slider({ label: 'Amount', min: 10, max: 100, step: 5, value: this.amount, reset: 90, format: (v) => `${v}%`, onInput: (v) => { this.amount = v; } }), button('Remove noise', () => app.run('aiClean'), { icon: 'wind', disabled: none || Boolean(ai.running) })),
          el('div.st-ai-more', {}, [['aiTranscript', 'Edit by text', 'Writes down the speech so you can cut, move and correct the audio like a document, and make captions.', 'captions', true], ['aiNotes', 'Audio to MIDI', 'Finds the notes of a melody or an instrument and saves a .mid file.', 'music', true], ['aiSpeech', 'Text to speech', 'Reads a text aloud, in Portuguese or English.', 'speech', false], ['aiRoom', 'Remove echo', 'Takes the sound of the room off a voice.', 'house', true], ['aiHighs', 'Rebuild the highs', 'Makes a muffled voice clear again.', 'sparkles', true]].map(([command, title, text, name, needs]) => el('button', { disabled: (needs && none) || Boolean(ai.running), onclick: () => app.run(command) }, Ui.icon(name), el('span', {}, el('strong', { text: title }), el('small', { text }))))),
          el('p.st-hint', { text: 'The AI runs on this device. Your audio is never uploaded.' }))];
    }
  }

  root.StudioPanels = { Browser, Inspector, Mixer, Rack, Automation, Analysis, ClipEditor, AiPanel, db, pan };
})(window);

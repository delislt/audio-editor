'use strict';

// The timeline: ruler, track headers, clips on canvas and every gesture on
// them. Only what is on screen is drawn, and only when something changed. The
// playhead is a separate layer, so playing does not redraw the clips.
(function (root) {
  const M = root.StudioModel;
  const Ui = root.StudioUi;
  const { el, icon, press } = Ui;
  const { RATE } = M;
  const EDGE = 8; // pixels at each end of a clip that trim it
  const TITLE = 17;
  const LOOP_BAR = 11;
  const SMALL = 34; // height of a collapsed track

  class Timeline {
    // app: the studio (see studio.js). node: the empty area it fills.
    constructor(app, node) {
      this.app = app; this.node = node;
      this.scroll = 0; this.perPixel = RATE / 60; this.tool = 'select';
      this.hits = []; this.snapLine = null; this.ghost = null; this.dirty = true; this.rows = new Map();
      this.build();
    }

    build() {
      const { app } = this;
      this.ruler = el('canvas.st-ruler', { 'aria-hidden': 'true' });
      this.corner = el('div.st-corner');
      this.canvas = el('canvas.st-canvas', { tabIndex: 0, role: 'application', 'aria-label': 'Timeline. Arrow keys choose clips, Enter opens the clip, and the Edit menu lists every action.' });
      this.head = el('div.st-playhead', { 'aria-hidden': 'true' });
      this.headTop = el('div.st-playhead.top', { 'aria-hidden': 'true' });
      this.headers = el('div.st-headers');
      this.stage = el('div.st-stage', {}, this.canvas, this.head);
      this.lanes = el('div.st-lanes', {}, this.headers, this.stage);
      this.map = el('canvas.st-map', { 'aria-hidden': 'true' });
      this.empty = el('div.st-empty');
      this.node.append(this.corner, el('div.st-ruler-wrap', {}, this.ruler, this.headTop), this.lanes, el('div.st-map-gap'), this.map, this.empty);
      this.lanes.addEventListener('scroll', () => this.redraw(), { passive: true });
      new root.ResizeObserver(() => { this.lanes.style.setProperty('--view', `${this.lanes.clientHeight}px`); this.redraw(); this.moveHead(true); }).observe(this.lanes);
      Ui.onPalette.push(() => this.redraw());
      this.bindRuler(); this.bindCanvas(); this.bindMap(); this.bindDrop();
      this.lanes.addEventListener('wheel', (event) => this.wheel(event), { passive: false });
      this.ruler.addEventListener('wheel', (event) => this.wheel(event), { passive: false });
      app.onFrame(() => { this.moveHead(); if (this.dirty) { this.dirty = false; this.draw(); } });
    }

    get width() { return this.canvas.clientWidth; }
    get height() { return this.lanes.clientHeight; }
    x(frame) { return (frame - this.scroll) / this.perPixel; }
    frame(x) { return this.scroll + x * this.perPixel; }
    redraw() { this.dirty = true; }
    get grid() { return M.gridStep(this.app.project, this.perPixel, 14, this.app.view.musical); }

    // ---------------- Rows ----------------
    rowHeight(track) { return track.collapsed ? SMALL : Math.round(M.clamp(track.height, 40, 320) * this.app.view.zoomY); }

    layout() {
      let top = 0; this.places = this.app.project.tracks.map((track) => { const height = this.rowHeight(track); const place = { track, top, height }; top += height; return place; });
      this.total = top;
    }

    trackAt(y) { const at = y + this.lanes.scrollTop; return this.places.find((place) => at >= place.top && at < place.top + place.height) || null; }

    // The headers are ordinary controls, so they work with keyboards and screen readers.
    header(track) {
      const { app } = this; const id = track.id; const get = () => M.trackOf(app.project, id);
      const name = el('button.st-track-name', { translate: 'no', onclick: () => app.selectTrack(id), ondblclick: () => app.renameTrack(id) });
      const flag = (text, label, key, className) => el(`button.st-flag.${className}`, { text, title: label, 'aria-label': label, translate: 'no', onclick: () => app.flagTrack(id, key) });
      const mute = flag('M', 'Mute', 'mute', 'mute'); const solo = flag('S', 'Solo', 'solo', 'solo');
      const arm = el('button.st-flag.arm', { title: 'Record on this track', 'aria-label': 'Record on this track', onclick: () => app.flagTrack(id, 'arm') }, icon('circle'));
      const more = Ui.iconButton('ellipsis', 'Track options', (event) => app.trackMenu(id, { anchor: event.currentTarget }));
      const fold = Ui.iconButton('chevron-down', 'Collapse track', () => app.edit('Collapse track', (project) => { const item = M.trackOf(project, id); item.collapsed = !item.collapsed; }), { className: 'st-icon fold' });
      const volume = Ui.slider({ label: 'Volume', hideLabel: true, min: -60, max: 12, step: 0.1, value: track.volume, reset: 0, format: app.formatDb, onInput: (value) => app.setFader(id, value) });
      const meter = el('span.st-meter', { 'aria-hidden': 'true' }, el('b'), el('b'));
      const state = el('span.st-track-state');
      const resize = el('span.st-track-resize', { 'aria-hidden': 'true' });
      const node = el('div.st-track', { data: { id }, oncontextmenu: (event) => { event.preventDefault(); app.trackMenu(id, { x: event.clientX, y: event.clientY }); } },
        el('span.st-track-color', { 'aria-hidden': 'true' }), el('div.st-track-top', {}, fold, name, more), el('div.st-track-flags', {}, mute, solo, track.type === 'bus' ? null : arm, state), volume, meter, resize);
      node.addEventListener('pointerdown', (event) => { if (event.target === resize) return; if (!event.target.closest('button, input')) { app.selectTrack(id); this.dragTrack(event, id, node); } });
      resize.addEventListener('pointerdown', (event) => {
        event.stopPropagation(); event.preventDefault();
        const start = event.clientY; const before = get().height; app.beginDrag('Track height');
        Ui.drag(event, (next) => { app.dragTo((project) => { M.trackOf(project, id).height = M.clamp(before + (next.clientY - start) / app.view.zoomY, 40, 320); }); }, (next, cancel) => app.endDrag(!cancel));
      });
      return { node, name, mute, solo, arm, volume, bars: [...meter.children], state, fold };
    }

    // Drag a header up or down to reorder.
    dragTrack(event, id, node) {
      const start = event.clientY; let target = null; let moving = false;
      Ui.drag(event, (next) => {
        if (!moving && Math.abs(next.clientY - start) < 6) return;
        moving = true; node.classList.add('moving');
        const y = next.clientY - this.lanes.getBoundingClientRect().top + this.lanes.scrollTop;
        const index = this.places.findIndex((place) => y < place.top + place.height / 2);
        target = index < 0 ? this.places.length : index;
        this.headers.style.setProperty('--drop', `${target < this.places.length ? this.places[target].top : this.total}px`); this.headers.classList.add('dropping');
      }, (next, cancel) => {
        node.classList.remove('moving'); this.headers.classList.remove('dropping');
        if (moving && !cancel && target !== null) this.app.moveTrack(id, target);
      });
    }

    // Brings the headers in line with the project.
    refresh() {
      const { app } = this; const { project } = app; this.layout();
      const wanted = new Set(project.tracks.map((track) => track.id));
      [...this.rows.keys()].forEach((id) => { if (!wanted.has(id)) { this.rows.get(id).node.remove(); this.rows.delete(id); } });
      const audible = M.audible(project);
      this.places.forEach(({ track, height }, index) => {
        if (!this.rows.has(track.id)) this.rows.set(track.id, this.header(track));
        const row = this.rows.get(track.id);
        if (this.headers.children[index] !== row.node) this.headers.insertBefore(row.node, this.headers.children[index] || null);
        row.node.style.height = `${height}px`; row.node.style.setProperty('--own', track.color);
        row.node.classList.toggle('selected', app.selectedTrack === track.id); row.node.classList.toggle('small', height < 62); row.node.classList.toggle('tiny', height < 44); row.node.classList.toggle('silent', !audible[track.id]); row.node.classList.toggle('collapsed', track.collapsed);
        if (row.name.textContent !== track.name) row.name.textContent = track.name;
        row.name.setAttribute('aria-pressed', String(app.selectedTrack === track.id));
        press(row.mute, track.mute); press(row.solo, track.solo); press(row.arm, track.arm); row.volume.set(track.volume);
        const marks = [track.locked ? 'lock' : '', track.frozen ? 'snowflake' : ''].filter(Boolean).join();
        if (row.marks !== marks) { row.marks = marks; row.state.replaceChildren(...marks.split(',').filter(Boolean).map(icon)); }
        const type = track.type === 'bus' ? 'Bus' : track.group ? track.group : '';
        if (row.type !== type) { row.type = type; if (row.tag) row.tag.remove(); row.tag = type ? el('em', { text: type, translate: 'no' }) : null; if (row.tag) row.state.before(row.tag); }
      });
      this.headers.style.height = `${Math.max(this.total, 1)}px`;
      // Only over an empty timeline: tracks without clips stay in view and in reach.
      const nothing = !project.tracks.length && !app.recording;
      this.empty.hidden = !nothing; this.head.hidden = nothing;
      this.redraw();
    }

    meters(levels) {
      this.rows.forEach((row, id) => { const level = levels.get(id); row.bars.forEach((bar, c) => { const db = level ? level.shown[c] : -60; const share = Math.max(0, Math.min(1, (db + 60) / 66)); const text = share.toFixed(3); if (bar.share !== text) { bar.share = text; bar.style.setProperty('--level', text); bar.classList.toggle('hot', db > -3); } }); });
    }

    // ---------------- View ----------------
    limits() { const end = Math.max(M.projectEnd(this.app.project), RATE * 20); return { max: end * 1.25 / Math.max(200, this.width), min: 1 / 16 }; }

    zoomTo(perPixel, x) {
      const { min, max } = this.limits(); const at = x === undefined ? this.width / 2 : x; const frame = this.frame(at);
      this.perPixel = M.clamp(perPixel, min, max);
      this.scrollTo(frame - at * this.perPixel);
    }
    scrollTo(frame) { const end = Math.max(M.projectEnd(this.app.project), RATE * 20); this.scroll = M.clamp(frame, 0, Math.max(0, end * 1.25 - this.width * this.perPixel * 0.4)); this.redraw(); this.moveHead(true); this.app.viewChanged(); }
    zoomBy(factor, x) {
      // Buttons and keys zoom around the playhead when it is on screen.
      const head = this.x(this.app.position()); this.zoomTo(this.perPixel / factor, x !== undefined ? x : head > 0 && head < this.width ? head : undefined);
    }
    fit(from, to) { const a = from === undefined ? 0 : from; const b = to === undefined ? M.projectEnd(this.app.project) || RATE * 30 : to; this.perPixel = M.clamp((b - a) / Math.max(100, this.width - 40), this.limits().min, this.limits().max); this.scrollTo(a - 12 * this.perPixel); }
    reveal(frame) { const x = this.x(frame); if (x < 0 || x > this.width) this.scrollTo(frame - this.width * this.perPixel * 0.15); }
    revealTrack(id) { const place = this.places && this.places.find((item) => item.track.id === id); if (!place) return; const { scrollTop } = this.lanes; if (place.top < scrollTop) this.lanes.scrollTop = place.top; else if (place.top + place.height > scrollTop + this.height) this.lanes.scrollTop = place.top + place.height - this.height; }

    wheel(event) {
      const x = event.clientX - this.canvas.getBoundingClientRect().left; const unit = event.deltaMode === 1 ? 24 : 1;
      if (event.ctrlKey || event.metaKey) { event.preventDefault(); this.zoomBy(Math.exp(-event.deltaY * unit * (Math.abs(event.deltaY) < 30 ? 0.01 : 0.0022)), x); return; }
      if (event.altKey) { event.preventDefault(); this.app.setZoomY(this.app.view.zoomY * Math.exp(-event.deltaY * unit * 0.002)); return; }
      const sideways = event.shiftKey ? event.deltaY || event.deltaX : event.deltaX;
      if (sideways && (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY))) { event.preventDefault(); this.scrollTo(this.scroll + sideways * unit * this.perPixel); }
    }

    // Moves the playhead line, and turns the page when it leaves the screen.
    moveHead(force) {
      const position = this.app.position();
      if (this.app.playing && this.app.view.follow && !this.dragging) { const x = this.x(position); if (x > this.width || x < 0) this.scrollTo(position - this.width * this.perPixel * 0.04); }
      const x = Math.round(this.x(position) * 2) / 2;
      if (!force && x === this.headX) return;
      this.headX = x; const shown = x >= -1 && x <= this.width + 1;
      [this.head, this.headTop].forEach((line) => { line.style.visibility = shown ? '' : 'hidden'; line.style.transform = `translateX(${x}px)`; });
    }

    // ---------------- Drawing ----------------
    draw() {
      if (!this.places || !this.width) return;
      const { app } = this; const { project } = app; const color = Ui.colors(); const limit = app.lite ? 1.5 : 2;
      const { context: c, width, height } = Ui.canvasOf(this.canvas, limit);
      const top = this.lanes.scrollTop; const last = this.frame(width);
      this.hits = []; this.visible = 0; this.missing = [];
      const step = this.grid; const strongEvery = app.view.musical ? 0 : 5;
      this.places.forEach((place, index) => {
        const y = place.top - top; if (y > height || y + place.height < 0) return;
        c.fillStyle = index % 2 ? color.laneOther : color.lane; c.fillRect(0, y, width, place.height);
        if (app.selectedTrack === place.track.id) { c.fillStyle = this.tint(place.track.color, 0.07); c.fillRect(0, y, width, place.height); }
      });
      const bottom = Math.min(height, this.total - top);
      c.fillStyle = color.line;
      for (let i = Math.ceil(this.scroll / step); i * step < last; i++) { const x = Math.round(this.x(i * step)); c.fillStyle = strongEvery && i % strongEvery === 0 ? color.strong : color.line; c.fillRect(x, 0, 1, Math.max(0, bottom)); }
      const { range } = app;
      this.places.forEach((place) => {
        const y = place.top - top; if (y > height || y + place.height < 0) return;
        c.save(); c.beginPath(); c.rect(0, y, width, place.height); c.clip();
        if (place.track.type === 'bus') this.drawBus(c, place, y, color); else if (place.track.frozen) this.drawFrozen(c, place, y, color); else place.track.clips.forEach((clip) => { if (clip.start < last && M.clipEnd(clip) > this.scroll) this.drawClip(c, place, clip, y, color); });
        this.drawLane(c, place, y, color);
        c.restore();
        c.fillStyle = color.line; c.fillRect(0, y + place.height - 1, width, 1);
      });
      if (range) this.places.forEach((place) => { if (!range.tracks.includes(place.track.id)) return; const a = Math.max(0, this.x(range.from)); const b = Math.min(width, this.x(range.to)); if (b <= a) return; const y = place.top - top; c.fillStyle = color.dark ? 'rgba(255,255,255,.2)' : 'rgba(23,25,31,.16)'; c.fillRect(a, y, b - a, place.height - 1); c.fillStyle = color.text; [range.from, range.to].forEach((t) => { const x = this.x(t); if (x >= 0 && x <= width) c.fillRect(Math.round(x), y, 1, place.height - 1); }); });
      if (app.recording) this.drawRecording(c, top, color);
      if (this.ghost) this.ghost.forEach((box) => { c.strokeStyle = color.primary; c.setLineDash([5, 4]); c.lineWidth = 1.5; c.strokeRect(this.x(box.from), box.y - top + 2, (box.to - box.from) / this.perPixel, box.height - 4); c.setLineDash([]); });
      const { loop } = project;
      if (loop.end > loop.start) { c.fillStyle = loop.on ? this.tint(color.primary, 0.5) : color.strong; [loop.start, loop.end].forEach((t) => { const x = Math.round(this.x(t)); if (x >= 0 && x <= width) c.fillRect(x, 0, 1, height); }); }
      project.markers.forEach((marker) => [marker.t, marker.end].forEach((t) => { if (t === undefined) return; const x = Math.round(this.x(t)); if (x >= 0 && x <= width) { c.fillStyle = this.tint(color.secondary, 0.45); c.fillRect(x, 0, 1, height); } }));
      if (this.snapLine !== null) { c.fillStyle = color.secondary; c.fillRect(Math.round(this.x(this.snapLine)), 0, 1, height); }
      if (this.box) { c.fillStyle = this.tint(color.primary, 0.16); c.strokeStyle = color.primary; c.lineWidth = 1; c.fillRect(this.box.x, this.box.y, this.box.w, this.box.h); c.strokeRect(this.box.x + 0.5, this.box.y + 0.5, this.box.w, this.box.h); }
      this.drawRuler(color, limit); this.drawMap(color, limit); app.bank.want('timeline', this.missing); this.missing = [];
    }

    tint(hex, alpha) { const value = /^#([0-9a-f]{6})$/i.exec(hex); if (!value) return hex; const n = parseInt(value[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`; }

    drawClip(c, place, clip, y, color) {
      const { app } = this; const { width } = this; const x = this.x(clip.start); const w = Math.max(2, clip.length / this.perPixel); const a = Math.max(-4, x); const b = Math.min(width + 4, x + w);
      if (b <= a) return;
      const top = y + 2; const h = place.height - 5; const own = clip.color || place.track.color; const selected = app.selection.has(clip.id); const small = h < 38; const title = small || w < 24 ? 0 : TITLE;
      this.visible += 1; this.hits.push({ clip, track: place.track, x, w, y: top, h, title });
      c.globalAlpha = clip.muted ? 0.4 : 1;
      c.beginPath(); if (c.roundRect) c.roundRect(a, top, b - a, h, Math.min(6, w / 3)); else c.rect(a, top, b - a, h); c.save(); c.clip();
      c.fillStyle = this.tint(own, color.dark ? 0.24 : 0.3); c.fillRect(a, top, b - a, h);
      if (title) { c.fillStyle = this.tint(own, selected ? 0.95 : color.dark ? 0.55 : 0.6); c.fillRect(a, top, b - a, title); }
      this.spectral = place.track.spectral;
      this.waves(c, clip, x, top + title, h - title, a, b, own, color).forEach((lane) => this.tag(c, lane, clip, Math.max(a, 0), b, color));
      this.drawFades(c, clip, x, w, top + title, h - title, color);
      const drawing = this.tool === 'envelope' && !clip.locked && !place.track.locked; if (drawing || clip.envelope) this.drawEnvelope(c, clip, x, top + title, h - title, a, b, color, drawing);
      if (title) {
        c.font = `600 11px ${color.font}`; c.textBaseline = 'middle'; c.fillStyle = selected || color.dark ? '#fff' : '#17191f';
        const signs = [clip.locked ? '\u{1F512}\uFE0E' : '', clip.reverse ? '\u25C0' : '', clip.speed !== 1 ? `${clip.speed.toFixed(2)}x` : '', clip.pitch || clip.fineTune ? `${clip.pitch > 0 ? '+' : ''}${(clip.pitch + clip.fineTune / 100).toFixed(clip.fineTune ? 1 : 0)} st` : '', clip.stretch !== 1 ? `${Math.round(clip.stretch * 100)}%` : '', clip.gain ? app.formatDb(clip.gain) : '', clip.fx.some((fx) => fx.enabled) ? 'FX' : ''].filter(Boolean).join('  ');
        const text = signs ? `${clip.name}   ${signs}` : clip.name; const left = Math.max(a, 0) + 7;
        c.save(); c.beginPath(); c.rect(left, top, Math.max(0, b - left - 6), title); c.clip(); c.fillText(text, left, top + title / 2 + 0.5); c.restore();
      }
      c.restore();
      const overlap = place.track.clips.some((other) => other !== clip && other.start < M.clipEnd(clip) && M.clipEnd(other) > clip.start);
      c.lineWidth = selected ? 2 : 1; c.strokeStyle = selected ? color.text : overlap ? this.tint('#ffffff', 0.5) : this.tint(own, 0.85);
      c.beginPath(); if (c.roundRect) c.roundRect(a + 0.5, top + 0.5, b - a - 1, h - 1, Math.min(6, w / 3)); else c.rect(a, top, b - a, h); c.stroke();
      c.globalAlpha = 1;
      if (selected && !clip.locked && w > 40 && !drawing) { c.fillStyle = '#fff'; [x + clip.fadeIn / this.perPixel, x + w - clip.fadeOut / this.perPixel].forEach((at) => { if (at < -6 || at > width + 6) return; c.beginPath(); c.arc(M.clamp(at, x + 5, x + w - 5), top + title + 5, 4.5, 0, Math.PI * 2); c.fill(); c.strokeStyle = this.tint(own, 1); c.lineWidth = 1.5; c.stroke(); }); }
    }

    // A stereo clip shows its two sides, one above the other, as they sound. They
    // share one lane when there is no room or when both play the same.
    waves(c, clip, x, y, h, from, to, own, color) {
      const item = this.app.bank.get(clip.assetId); const stereo = Boolean(item && item.sides && item.sides.length);
      const draw = (side, top, height) => this.wave(c, clip, x, top, height, from, to, own, color, side);
      if (!stereo && !clip.sides) { draw(null, y, h); return []; }
      const sides = M.sidesOf(clip); const [left, right] = sides;
      if (JSON.stringify(left) === JSON.stringify(right)) { draw(left, y, h); return []; }
      if (!left.from || !right.from) { const index = left.from ? 0 : 1; const alpha = c.globalAlpha; if (sides[index].off) c.globalAlpha = alpha * 0.3; if (sides[index].from) draw(sides[index], y, h); c.globalAlpha = alpha; return [{ index, y, h, side: sides[index], alone: true }]; }
      if (!this.app.view.stereo || h < 40) { if (clip.sides) sides.forEach((side) => { if (!side.off) draw(side, y, h); }); else draw(null, y, h); return []; }
      const half = h / 2; const alpha = c.globalAlpha;
      sides.forEach((side, i) => { c.globalAlpha = side.off ? alpha * 0.3 : alpha; draw(side, y + i * half + 0.5, half - 1); });
      c.globalAlpha = alpha; c.fillStyle = color.dark ? 'rgba(255,255,255,.22)' : 'rgba(23,25,31,.25)'; c.fillRect(from, Math.round(y + half), to - from, 1);
      return sides.map((side, index) => ({ index, y: y + index * half, h: half, side }));
    }

    // The letter of a side. Pressing it silences that side.
    tag(c, lane, clip, left, right, color) {
      if (right - left < 34) return; const { side } = lane; const text = `${lane.index ? 'R' : 'L'}${side.flip ? '\u00D8' : ''}`; const width = side.flip ? 23 : 15; const x = left + 5; const y = lane.y + lane.h - 17;
      c.fillStyle = side.off ? '#f59e0b' : color.dark ? 'rgba(10,11,15,.62)' : 'rgba(255,255,255,.78)'; c.beginPath(); if (c.roundRect) c.roundRect(x, y, width, 14, 4); else c.rect(x, y, width, 14); c.fill();
      c.font = `700 10px ${color.font}`; c.textBaseline = 'middle'; c.fillStyle = side.off ? '#17120a' : color.dark ? '#fff' : '#17191f'; c.fillText(text, x + 4.5, y + 7.5);
      const hit = this.hits[this.hits.length - 1]; if (hit && hit.clip === clip) (hit.tags = hit.tags || []).push({ index: lane.index, x, y, w: width, h: 14 });
    }

    // Frequencies instead of the wave: low at the bottom, louder is lighter. It
    // shows the file itself, before volume and effects.
    spectrogram(c, clip, item, x, y, h, from, to, side, color) {
      const { columns } = root.StudioDsp.SPECTRUM; const { buffer } = item; const scale = buffer.sampleRate / RATE; const speed = M.clipRate(clip); const channel = !item.sides || !item.sides.length ? 0 : !side || side.from === 'M' ? 'M' : side.from === 'R' ? 1 : 0;
      const first = clip.offset * scale; const last = (clip.offset + M.sourceLength(clip)) * scale; const per = this.perPixel * speed * scale; const right = x + clip.length / this.perPixel; const begin = Math.max(from, x); const end = Math.min(to, right); if (end <= begin) return;
      const px = (sample) => (clip.reverse ? right - (sample - first) / per : x + (sample - first) / per); const at = (pixel) => (clip.reverse ? first + (right - pixel) * per : first + (pixel - x) * per);
      const level = M.clamp(Math.floor(Math.log2(Math.max(1, per))), 4, 20); const sound = [at(begin), at(end)].sort((a, b) => a - b); const low = Math.max(first, sound[0]); const high = Math.min(last, sound[1], buffer.length);
      c.save(); c.beginPath(); c.rect(begin, y, end - begin, h); c.clip(); c.fillStyle = '#080616'; c.fillRect(begin, y, end - begin, h);
      const put = (size, index, canvas) => { let a = Math.round(px(index * size)); let b = Math.round(px((index + 1) * size)); if (a > b) { [a, b] = [b, a]; c.save(); c.translate(a + b, 0); c.scale(-1, 1); c.drawImage(canvas, a, y, b - a, h); c.restore(); } else c.drawImage(canvas, a, y, b - a, h); };
      const span = columns * 2 ** level;
      for (let index = Math.floor(low / span); index * span < high; index++) {
        const canvas = this.app.bank.tile(clip.assetId, channel, level, index); if (canvas) { put(span, index, canvas); continue; }
        this.missing.push([clip.assetId, channel, level, index]);
        // Meanwhile, a blurred piece of a wider picture, when there is one.
        for (let up = 1; up <= 4; up++) { const wide = this.app.bank.tile(clip.assetId, channel, level + up, index >> up); if (!wide) continue; let a = Math.round(px(index * span)); let b = Math.round(px((index + 1) * span)); if (a > b) [a, b] = [b, a]; c.save(); c.beginPath(); c.rect(a, y, b - a, h); c.clip(); put(span * 2 ** up, index >> up, wide); c.restore(); break; }
      }
      c.restore(); if (end - begin < 70) return;
      c.font = `600 9.5px ${color.font}`; c.textBaseline = 'middle'; c.textAlign = 'right';
      let taken = Infinity; [100, 500, 1000, 2000, 5000, 10000].forEach((hz) => { const line = y + h * (1 - root.StudioDsp.melShare(hz, buffer.sampleRate)); if (line < y + 7 || line > y + h - 6 || taken - line < 13) return; taken = line; const text = hz >= 1000 ? `${hz / 1000}k` : String(hz); c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(end - 5, Math.round(line), 5, 1); c.lineWidth = 2.5; c.strokeStyle = 'rgba(8,6,22,.85)'; c.strokeText(text, end - 8, line); c.fillStyle = '#fff'; c.fillText(text, end - 8, line); });
      c.textAlign = 'left';
    }

    // Lowest and highest sample under each pixel, from the level that fits.
    // `side` picks what is drawn (see M.sidesOf); without it, the whole file.
    wave(c, clip, x, y, h, from, to, own, color, side) {
      const item = this.app.bank.get(clip.assetId); const middle = y + h / 2;
      if (!item || !item.levels) { c.fillStyle = this.tint(own, 0.5); c.fillRect(from, middle, to - from, 1); return; }
      if (this.spectral && h > 14) { this.spectrogram(c, clip, item, x, y, h, from, to, side, color); return; }
      const rate = item.buffer.sampleRate / RATE; const gain = M.dbToGain(clip.gain) * (side ? M.dbToGain(side.gain) * (side.flip ? -1 : 1) : 1) * (h / 2 - 1); const speed = M.clipRate(clip); const total = clip.offset + M.sourceLength(clip);
      const at = (px) => { const into = (px - x) * this.perPixel * speed; return (clip.reverse ? total - into : clip.offset + into) * rate; };
      const loudness = clip.envelope ? (px) => gain * M.dbToGain(M.envelopeAt(clip, (px - x) * this.perPixel)) : () => gain;
      const group = this.perPixel * speed * rate; const step = this.app.lite ? 2 : 1;
      c.fillStyle = color.dark ? this.tint(own, 0.95) : this.tint(own, 1); c.strokeStyle = c.fillStyle;
      const begin = Math.max(Math.floor(from), Math.floor(x)); const end = Math.min(Math.ceil(to), Math.ceil(x + clip.length / this.perPixel));
      const { PEAK_FRAMES, PEAK_STEP } = root.StudioDsp;
      if (group >= PEAK_FRAMES) {
        let level = 0; let size = PEAK_FRAMES; while (level < item.levels.length - 1 && size * PEAK_STEP <= group) { level++; size *= PEAK_STEP; }
        // Both channels mixed never pass the average of their peaks.
        const pair = side && item.sides.length ? (side.from === 'M' ? item.sides : [item.sides[side.from === 'R' ? 1 : 0]]) : [item.levels]; const [data, second] = pair.map((levels) => levels[level]); const count = data.length / 2;
        c.beginPath();
        for (let px = begin; px < end; px += step) {
          let a = at(px) / size; let b = at(px + step) / size; if (a > b) [a, b] = [b, a];
          const first = Math.max(0, Math.floor(a)); const last = Math.min(count, Math.max(first + 1, Math.ceil(b))); let low = 127; let high = -127;
          if (second) for (let i = first; i < last; i++) { low = Math.min(low, (data[i * 2] + second[i * 2]) / 2); high = Math.max(high, (data[i * 2 + 1] + second[i * 2 + 1]) / 2); }
          else for (let i = first; i < last; i++) { if (data[i * 2] < low) low = data[i * 2]; if (data[i * 2 + 1] > high) high = data[i * 2 + 1]; }
          if (high < low) continue;
          if (gain < 0) [low, high] = [high, low];
          const loud = loudness(px); const up = Math.min(h / 2, high / 127 * loud); const down = Math.max(-h / 2, low / 127 * loud); c.rect(px, middle - up, step, Math.max(1, up - down));
        }
        c.fill(); return;
      }
      const channels = item.buffer.numberOfChannels; const one = side && channels > 1 && side.from !== 'M'; const data = one ? [item.buffer.getChannelData(side.from === 'R' ? 1 : 0)] : Array.from({ length: Math.min(2, channels) }, (_, i) => item.buffer.getChannelData(i)); const { length } = data[0];
      const sample = (i) => { let sum = 0; data.forEach((channel) => { sum += channel[i] || 0; }); return sum / data.length; };
      c.lineWidth = 1.2; c.beginPath(); let started = false;
      if (group > 2) {
        for (let px = begin; px < end; px++) { let a = at(px); let b = at(px + 1); if (a > b) [a, b] = [b, a]; let low = 1; let high = -1; for (let i = Math.max(0, Math.floor(a)); i < Math.min(length, Math.ceil(b) + 1); i++) data.forEach((channel) => { if (channel[i] < low) low = channel[i]; if (channel[i] > high) high = channel[i]; }); const size = loudness(px); if (high >= low) c.rect(px, middle - (size < 0 ? low : high) * size, 1, Math.max(1, (high - low) * Math.abs(size))); }
        c.fill();
      } else {
        for (let px = begin; px <= end; px += 1) { const p = at(px); const i = Math.floor(p); if (i < 0 || i >= length) continue; const value = sample(i) + (sample(Math.min(length - 1, i + 1)) - sample(i)) * (p - i); const py = middle - value * loudness(px); if (started) c.lineTo(px, py); else { c.moveTo(px, py); started = true; } }
        c.stroke();
      }
    }

    // Where a level sits on the line: 0 dB in the middle, as a fader feels.
    envelopeY(v, y, h) { return y + 3 + (1 - (v <= -60 ? 0 : 10 ** ((v - 12) / 40))) * (h - 6); }
    envelopeV(at, y, h) { const share = M.clamp(1 - (at - y - 3) / (h - 6), 0, 1); return share < 0.02 ? -60 : Math.round((12 + 40 * Math.log10(share)) * 10) / 10; }
    drawEnvelope(c, clip, x, y, h, from, to, color, drawing) {
      const at = (px) => this.envelopeY(M.envelopeAt(clip, (px - x) * this.perPixel), y, h); const begin = Math.max(from, x); const end = Math.min(to, x + clip.length / this.perPixel); const ink = color.dark ? '#fff' : '#17191f'; const under = color.dark ? 'rgba(10,11,15,.7)' : 'rgba(255,255,255,.8)';
      c.beginPath(); c.moveTo(begin, at(begin)); for (let px = begin + 2; px < end; px += 2) c.lineTo(px, at(px)); c.lineTo(end, at(end));
      c.lineJoin = 'round'; c.strokeStyle = under; c.lineWidth = 3.5; c.stroke(); c.strokeStyle = ink; c.globalAlpha *= drawing ? 1 : 0.75; c.lineWidth = 1.5; c.stroke(); c.globalAlpha = clip.muted ? 0.4 : 1; if (!drawing) return;
      (clip.envelope || []).forEach((point) => { const px = x + point.t / this.perPixel; if (point.t < 0 || point.t > clip.length || px < from - 6 || px > to + 6) return; const py = this.envelopeY(point.v, y, h); c.beginPath(); c.arc(px, py, 4.5, 0, Math.PI * 2); c.fillStyle = ink; c.fill(); c.strokeStyle = under; c.lineWidth = 1.5; c.stroke(); });
      const { tip } = this; if (!tip || tip.id !== clip.id) return; const text = this.app.formatDb(tip.v); c.font = `700 11px ${color.font}`; const w = c.measureText(text).width + 12; const left = M.clamp(x + tip.t / this.perPixel + 9, from + 2, Math.max(from + 2, to - w - 2)); const top = M.clamp(this.envelopeY(tip.v, y, h) - 22, y + 1, y + h - 19);
      c.fillStyle = ink; c.beginPath(); if (c.roundRect) c.roundRect(left, top, w, 18, 6); else c.rect(left, top, w, 18); c.fill(); c.fillStyle = color.dark ? '#17191f' : '#fff'; c.textBaseline = 'middle'; c.fillText(text, left + 6, top + 9.5);
    }

    drawFades(c, clip, x, w, y, h, color) {
      if (!clip.fadeIn && !clip.fadeOut) return;
      c.fillStyle = color.dark ? 'rgba(10,11,15,.5)' : 'rgba(255,255,255,.55)'; c.strokeStyle = color.dark ? 'rgba(255,255,255,.75)' : 'rgba(23,25,31,.6)'; c.lineWidth = 1.2;
      [[clip.fadeIn, clip.fadeInCurve, x, 1], [clip.fadeOut, clip.fadeOutCurve, x + w, -1]].forEach(([length, curve, edge, side]) => {
        const size = length / this.perPixel; if (size < 1) return;
        const line = () => { for (let i = 0; i <= 24; i++) c.lineTo(edge + side * size * i / 24, y + h - M.fadeGain(curve, i / 24) * h); };
        c.beginPath(); c.moveTo(edge, y); c.lineTo(edge, y + h); line(); c.closePath(); c.fill();
        c.beginPath(); line(); c.stroke();
      });
    }

    drawFrozen(c, place, y, color) {
      const asset = this.app.project.assets[place.track.frozen.assetId]; if (!asset) return;
      this.spectral = place.track.spectral; const x = this.x(0); const w = asset.frames / this.perPixel; const own = place.track.color;
      c.fillStyle = this.tint(own, 0.14); c.fillRect(x, y + 2, w, place.height - 5);
      this.waves(c, { assetId: asset.id, gain: 0, sides: null, offset: 0, length: asset.frames, start: 0, speed: 1, stretch: 1, reverse: false }, x, y + 2, place.height - 5, Math.max(0, x), Math.min(this.width, x + w), own, color);
    }

    drawBus(c, place, y, color) { c.fillStyle = this.tint(place.track.color, 0.1); c.fillRect(0, y + 2, this.width, place.height - 5); c.fillStyle = color.faint; c.font = `500 12px ${color.font}`; c.textBaseline = 'middle'; const feeds = this.app.project.tracks.filter((track) => track.output === place.track.id || track.sends.some((send) => send.to === place.track.id)).map((track) => track.name).join(', '); c.fillText(feeds ? `\u2190 ${feeds}` : '', 12, y + place.height / 2); }

    // The automation line chosen for this track, over its clips.
    drawLane(c, place, y, color) {
      const { app } = this; const key = app.laneShown(place.track); const lane = key && place.track.automation[key]; if (!lane || !lane.points.length || place.height < 40) return;
      const info = app.laneInfo(place.track, key); if (!info) return;
      const h = place.height - 14; const py = (v) => y + 7 + (1 - info.toShare(v)) * h;
      c.globalAlpha = lane.on ? 1 : 0.35; c.strokeStyle = color.secondary; c.lineWidth = 1.6; c.beginPath(); c.moveTo(0, py(M.automationAt(lane.points, this.scroll)));
      lane.points.forEach((point) => { const x = this.x(point.t); if (x > 0 && x < this.width) c.lineTo(x, py(point.v)); });
      c.lineTo(this.width, py(M.automationAt(lane.points, this.frame(this.width)))); c.stroke();
      c.fillStyle = color.secondary; lane.points.forEach((point) => { const x = this.x(point.t); if (x < -4 || x > this.width + 4) return; c.beginPath(); c.arc(x, py(point.v), 3, 0, 7); c.fill(); });
      c.globalAlpha = 1;
    }

    drawRecording(c, top, color) {
      const take = this.app.recording; const x = this.x(take.from); const w = Math.max(1, take.frames / this.perPixel);
      this.places.forEach((place) => { if (!take.tracks.includes(place.track.id)) return; const y = place.top - top + 2; const h = place.height - 5; c.fillStyle = 'rgba(255,87,77,.25)'; c.fillRect(x, y, w, h); c.fillStyle = '#ff574d'; const per = take.step / this.perPixel; const part = h / Math.max(1, take.peaks.length); take.peaks.forEach((peaks, side) => peaks.forEach((peak, i) => { const px = x + i * per; if (px > -2 && px < this.width) c.fillRect(px, y + part * (side + 0.5) - peak * part / 2, Math.max(1, per), Math.max(1, peak * part)); })); });
    }

    drawRuler(color, limit) {
      const { app } = this; const { project } = app; const { context: c, width, height } = Ui.canvasOf(this.ruler, limit);
      const { loop } = project;
      c.fillStyle = color.line; c.fillRect(0, 0, width, LOOP_BAR);
      if (loop.end > loop.start) { const a = Math.max(0, this.x(loop.start)); const b = Math.min(width, this.x(loop.end)); if (b > a) { c.fillStyle = loop.on ? color.primary : color.strong; c.beginPath(); if (c.roundRect) c.roundRect(a, 1, b - a, LOOP_BAR - 2, 3); else c.rect(a, 1, b - a, LOOP_BAR - 2); c.fill(); } }
      const { range } = app; if (range) { const a = Math.max(0, this.x(range.from)); const b = Math.min(width, this.x(range.to)); if (b > a) { c.fillStyle = this.tint(color.primary, 0.32); c.fillRect(a, LOOP_BAR, b - a, height - LOOP_BAR); } }
      const step = M.gridStep(project, this.perPixel, 74, app.view.musical); const small = M.gridStep(project, this.perPixel, 9, app.view.musical);
      c.fillStyle = color.strong; for (let i = Math.ceil(this.scroll / small); i * small < this.frame(width); i++) c.fillRect(Math.round(this.x(i * small)), height - 5, 1, 5);
      c.font = `500 11px ${color.font}`; c.textBaseline = 'alphabetic';
      for (let i = Math.floor(this.scroll / step); i * step < this.frame(width); i++) { const t = i * step; const x = Math.round(this.x(t)); c.fillStyle = color.faint; c.fillRect(x, height - 12, 1, 12); c.fillStyle = color.muted; c.fillText(app.view.musical ? M.formatBars(project, t, true) : M.formatTime(t, step < RATE), x + 4, height - 8); }
      project.markers.forEach((marker) => {
        const x = Math.round(this.x(marker.t)); const right = marker.end ? Math.round(this.x(marker.end)) : x; if (right < -120 || x > width) return; c.fillStyle = color.secondary;
        if (marker.end) {
          const a = Math.max(-3, x); const w = Math.min(width + 3, right) - a; c.fillStyle = color.bg; c.fillRect(a, LOOP_BAR + 1, w, 12); c.fillStyle = this.tint(color.secondary, 0.3); c.fillRect(a, LOOP_BAR + 1, w, 12); c.fillStyle = color.secondary; c.fillRect(x, LOOP_BAR + 1, 2, 12); c.fillRect(right - 2, LOOP_BAR + 1, 2, 12);
          if (marker.name && w > 14) { c.save(); c.beginPath(); c.rect(a + 2, LOOP_BAR, w - 4, 14); c.clip(); c.fillStyle = color.text; c.fillText(marker.name, Math.max(0, x) + 6, LOOP_BAR + 10.5); c.restore(); } return;
        }
        c.beginPath(); c.moveTo(x, LOOP_BAR + 1); c.lineTo(x + 9, LOOP_BAR + 1); c.lineTo(x + 9, LOOP_BAR + 7); c.lineTo(x, LOOP_BAR + 13); c.fill(); if (marker.name) { c.fillStyle = color.text; c.fillText(marker.name.slice(0, 24), x + 13, LOOP_BAR + 9); }
      });
    }

    // The whole project in one strip, with a window over the visible part.
    drawMap(color, limit) {
      const { app } = this; const { context: c, width, height } = Ui.canvasOf(this.map, limit); if (!width) return;
      const end = Math.max(M.projectEnd(app.project), RATE * 20, this.frame(this.width)); this.mapEnd = end;
      const lanes = app.project.tracks.filter((track) => track.type !== 'bus'); const h = Math.min(8, (height - 6) / Math.max(1, lanes.length));
      lanes.forEach((track, row) => track.clips.forEach((clip) => { c.fillStyle = this.tint(clip.color || track.color, 0.75); c.fillRect(clip.start / end * width, 3 + row * h, Math.max(1, clip.length / end * width), Math.max(1, h - 1)); }));
      const a = this.scroll / end * width; const b = Math.min(width, this.frame(this.width) / end * width);
      c.fillStyle = this.tint(color.primary, 0.18); c.fillRect(a, 0, b - a, height); c.strokeStyle = color.primary; c.lineWidth = 1; c.strokeRect(a + 0.5, 0.5, Math.max(2, b - a - 1), height - 1);
    }

    // ---------------- Snapping ----------------
    snap(edges, skip, free) {
      const { app } = this; const { snap } = app.view; this.snapLine = null;
      if (free || !snap.on) return 0;
      const result = M.snap(edges, { reach: 9 * this.perPixel, grid: snap.grid ? this.grid : 0, points: M.snapPoints(app.project, { clips: snap.clips, markers: snap.clips, playhead: snap.playhead ? Math.round(app.position()) : undefined, skip }) });
      this.snapLine = result.line; return result.shift;
    }
    snapped(frame, event, skip) { return Math.max(0, Math.round(frame + this.snap([frame], skip, event && event.altKey))); }

    // ---------------- Ruler, map and drops ----------------
    bindRuler() {
      const { app } = this; const at = (event) => this.frame(event.clientX - this.ruler.getBoundingClientRect().left);
      this.ruler.addEventListener('pointerdown', (event) => {
        if (event.button) return; event.preventDefault();
        const y = event.clientY - this.ruler.getBoundingClientRect().top; const start = at(event); const { loop } = app.project; const reach = 7 * this.perPixel;
        const region = this.regionAt((start - this.scroll) / this.perPixel, y); if (region) { this.dragRegion(event, region, at, start); return; }
        const marker = y > LOOP_BAR && app.project.markers.find((item) => !item.end && Math.abs(this.x(item.t) + 5 - (start - this.scroll) / this.perPixel) < 8);
        if (marker) { this.dragMarker(event, marker.id, at); return; }
        if (y <= LOOP_BAR + 2) {
          const near = (value) => loop.end > loop.start && Math.abs(value - start) < reach; const edge = near(loop.start) ? 'start' : near(loop.end) ? 'end' : ''; const inside = loop.end > loop.start && start > loop.start && start < loop.end; const before = { ...loop }; let moved = false;
          app.beginDrag('Loop region');
          Ui.drag(event, (next) => {
            const now = at(next); if (!moved && Math.abs(now - start) < 3 * this.perPixel) return; moved = true;
            app.dragTo((project) => {
              if (edge) { const value = this.snapped(now, next); project.loop = { ...before, [edge]: value }; if (project.loop.start > project.loop.end) project.loop = { ...before, start: project.loop.end, end: project.loop.start }; } else if (inside) { const by = Math.max(-before.start, now - start); const shift = by + this.snap([before.start + by, before.end + by], [], next.altKey); project.loop = { ...before, start: Math.round(before.start + shift), end: Math.round(before.end + shift) }; } else { const a = this.snapped(start, next); const b = this.snapped(now, next); project.loop = { on: true, start: Math.min(a, b), end: Math.max(a, b) }; }
            });
          }, (next, cancel) => { this.snapLine = null; app.endDrag(moved && !cancel); if (!moved && inside) app.run('loop'); });
          return;
        }
        app.seek(this.snapped(start, event)); this.dragging = true;
        Ui.drag(event, (next) => app.seek(this.snapped(at(next), next), true), (next) => { this.snapLine = null; this.dragging = false; app.seek(app.position()); this.redraw(); });
      });
      this.ruler.addEventListener('dblclick', (event) => { const y = event.clientY - this.ruler.getBoundingClientRect().top; const region = this.regionAt(event.clientX - this.ruler.getBoundingClientRect().left, y); if (region) app.renameMarker(region.id); else if (y > LOOP_BAR) app.addMarker(Math.round(at(event)), true); });
      this.ruler.addEventListener('pointermove', (event) => { if (event.buttons) return; const box = this.ruler.getBoundingClientRect(); const region = this.regionAt(event.clientX - box.left, event.clientY - box.top); this.ruler.style.cursor = region ? (region.edge ? 'ew-resize' : 'grab') : ''; });
      this.ruler.addEventListener('contextmenu', (event) => {
        event.preventDefault(); const t = at(event); const box = this.ruler.getBoundingClientRect(); const region = this.regionAt(event.clientX - box.left, event.clientY - box.top); const marker = region ? app.project.markers.find((item) => item.id === region.id) : app.project.markers.find((item) => !item.end && Math.abs(this.x(item.t) + 5 - (t - this.scroll) / this.perPixel) < 10);
        app.rulerMenu(marker, Math.max(0, Math.round(t)), { x: event.clientX, y: event.clientY });
      });
    }

    // The region under a point of the ruler, and which end when it is on one.
    regionAt(x, y) {
      if (y <= LOOP_BAR || y > LOOP_BAR + 14) return null; const list = M.regionsOf(this.app.project).reverse(); const near = (t) => Math.abs(this.x(t) - x) < 5;
      const held = list.find((item) => near(item.t) || near(item.end)); if (held) return { id: held.id, edge: near(held.end) ? 'end' : 't' };
      const inside = list.find((item) => this.x(item.t) <= x && this.x(item.end) >= x); return inside ? { id: inside.id, edge: '' } : null;
    }
    // Drag an end to resize, the middle to move. A press selects its time.
    dragRegion(event, { id, edge }, at, start) {
      const { app } = this; const from = event.clientX; const own = { ...app.project.markers.find((item) => item.id === id) }; let moved = false; app.beginDrag(edge ? 'Resize region' : 'Move region');
      Ui.drag(event, (next) => {
        if (!moved && Math.abs(next.clientX - from) < 4) return; moved = true;
        app.dragTo((project) => {
          const region = project.markers.find((item) => item.id === id); region.t = -1e12; delete region.end; const by = Math.max(-own.t, at(next) - start); let a = own.t; let b = own.end;
          if (edge === 't') a = this.snapped(own.t + by, next); else if (edge) b = this.snapped(own.end + by, next); else { const shift = Math.max(-own.t, by + this.snap([own.t + by, own.end + by], [], next.altKey)); a += shift; b += shift; }
          region.t = Math.round(Math.min(a, b)); region.end = Math.round(Math.max(a, b)); if (region.end - region.t < 480) region.end = region.t + 480; M.sortMarkers(project);
        });
      }, (next, cancel) => { this.snapLine = null; app.endDrag(moved && !cancel); if (!moved) app.selectRegion(id); });
    }

    dragMarker(event, id, at) {
      const { app } = this; let moved = false; const start = event.clientX; const own = app.project.markers.find((item) => item.id === id);
      app.beginDrag('Move marker');
      Ui.drag(event, (next) => { if (!moved && Math.abs(next.clientX - start) < 4) return; moved = true; app.dragTo((project) => { const marker = project.markers.find((item) => item.id === id); marker.t = -1e12; const t = this.snapped(at(next), next); marker.t = t; }); }, (next, cancel) => { this.snapLine = null; app.endDrag(moved && !cancel); if (!moved) app.seek(own.t); });
    }

    bindMap() {
      const go = (event) => { const box = this.map.getBoundingClientRect(); const frame = (event.clientX - box.left) / box.width * this.mapEnd; this.scrollTo(frame - this.width * this.perPixel / 2); };
      this.map.addEventListener('pointerdown', (event) => { event.preventDefault(); go(event); Ui.drag(event, go); });
    }

    // Files from the computer, or items from the media browser.
    bindDrop() {
      const { app } = this; const place = (event) => { const box = this.canvas.getBoundingClientRect(); return { frame: this.snapped(this.frame(event.clientX - box.left), event), row: this.trackAt(event.clientY - this.lanes.getBoundingClientRect().top) }; };
      const accepts = (event) => [...event.dataTransfer.types].some((type) => type === 'Files' || type === 'application/x-studio-asset' || type === 'application/x-studio-fx' || type === 'application/x-studio-preset');
      this.node.addEventListener('dragover', (event) => { if (!accepts(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; const { frame, row } = place(event); const length = app.dragged ? app.dragged.frames : RATE * 4; this.ghost = app.dragged && !app.dragged.frames ? null : [{ from: frame, to: frame + length, y: row ? row.top : this.total, height: row ? row.height : 80 }]; this.empty.classList.add('over'); this.redraw(); });
      this.node.addEventListener('dragleave', (event) => { if (this.node.contains(event.relatedTarget)) return; this.ghost = null; this.snapLine = null; this.empty.classList.remove('over'); this.redraw(); });
      this.node.addEventListener('drop', (event) => {
        if (!accepts(event)) return; event.preventDefault(); const { frame, row } = place(event); this.ghost = null; this.snapLine = null; this.empty.classList.remove('over'); this.redraw();
        const track = row ? row.track.id : ''; const data = event.dataTransfer;
        if (data.files.length) { app.importFiles([...data.files], { at: frame, track }); return; }
        const box = this.canvas.getBoundingClientRect(); const over = this.hitAt(event.clientX - box.left, event.clientY - box.top); const asset = data.getData('application/x-studio-asset');
        if (asset) app.placeAsset(asset, frame, track); else app.dropOn(data.getData('application/x-studio-fx'), data.getData('application/x-studio-preset'), over ? over.clip.id : track);
      });
    }

    // ---------------- Clips ----------------
    hitAt(x, y, touch) {
      const reach = touch ? 18 : EDGE;
      for (let i = this.hits.length - 1; i >= 0; i--) {
        const hit = this.hits[i]; if (y < hit.y || y > hit.y + hit.h || x < hit.x - 3 || x > hit.x + hit.w + 3) continue;
        const { clip } = hit; const free = M.find(this.app.project, clip.id); let zone = 'body';
        if (free && !free.track.locked && !clip.locked) {
          const more = touch ? 8 : 2; const tag = (hit.tags || []).find((item) => x > item.x - more && x < item.x + item.w + more && y > item.y - more && y < item.y + item.h + more); if (tag) return { ...hit, zone: 'side', side: tag.index };
          const fadeIn = M.clamp(hit.x + clip.fadeIn / this.perPixel, hit.x + 5, hit.x + hit.w - 5); const fadeOut = M.clamp(hit.x + hit.w - clip.fadeOut / this.perPixel, hit.x + 5, hit.x + hit.w - 5); const fy = hit.y + hit.title + 5; const size = touch ? 16 : 8;
          if (this.app.selection.has(clip.id) && hit.w > 40 && Math.abs(y - fy) < size && Math.abs(x - fadeIn) < size) zone = 'fadeIn';
          else if (this.app.selection.has(clip.id) && hit.w > 40 && Math.abs(y - fy) < size && Math.abs(x - fadeOut) < size) zone = 'fadeOut';
          else if (hit.w > reach * 2.5 && x < hit.x + reach) zone = 'start';
          else if (hit.w > reach * 2.5 && x > hit.x + hit.w - reach) zone = 'end';
        }
        return { ...hit, zone };
      }
      return null;
    }

    bindCanvas() {
      const { canvas, app } = this; const point = (event) => { const box = canvas.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
      const cursors = { body: 'grab', start: 'ew-resize', end: 'ew-resize', fadeIn: 'pointer', fadeOut: 'pointer', side: 'pointer' };
      canvas.addEventListener('pointermove', (event) => { if (event.buttons) return; const { x, y } = point(event); const hit = this.tool === 'select' ? this.hitAt(x, y) : null; canvas.style.cursor = this.tool === 'time' ? (this.rangeEdge(x, y) ? 'ew-resize' : 'text') : this.tool === 'envelope' ? (this.hitAt(x, y) ? 'crosshair' : 'default') : this.tool === 'split' ? 'text' : hit ? cursors[hit.zone] : 'default'; const tip = hit && hit.zone === 'side' ? root.AudioEditorI18n.t(hit.side ? 'Right channel. Press to mute it.' : 'Left channel. Press to mute it.') : ''; if (canvas.title !== tip) canvas.title = tip; });
      const touches = new Map();
      canvas.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'touch') {
          touches.set(event.pointerId, event);
          const forget = (next) => { if (next.pointerId !== event.pointerId) return; touches.delete(event.pointerId); root.removeEventListener('pointerup', forget); root.removeEventListener('pointercancel', forget); };
          root.addEventListener('pointerup', forget); root.addEventListener('pointercancel', forget);
          if (touches.size === 2) { this.pinch([...touches.values()]); return; }
        }
        if (event.button === 1) { event.preventDefault(); this.pan(event); return; }
        if (event.button) return;
        canvas.focus({ preventScroll: true }); Ui.closeMenu();
        const { x, y } = point(event); const touch = event.pointerType === 'touch'; const hit = this.hitAt(x, y, touch); const row = this.trackAt(y);
        if (this.tool === 'time') { this.selectTime(event, x, y, row); return; }
        if (this.tool === 'envelope' && hit) { this.drawVolume(event, hit, x, y, touch); return; }
        if (this.tool === 'split' && hit) { app.edit('Split', (project) => M.split(project, this.snapped(this.frame(x), event), [hit.clip.id])); return; }
        if (!hit) { if (touch) { this.pan(event, () => { app.selectClips([]); app.setRange(null); if (row) app.selectTrack(row.track.id); app.seek(this.snapped(this.frame(x), event)); }); return; } this.marquee(event, x, y, row); return; }
        const add = event.shiftKey || event.ctrlKey || event.metaKey; const was = app.selection.has(hit.clip.id);
        // On a touch screen the first tap selects; dragging anything else moves the view.
        if (touch && !was) { this.pan(event, () => { app.selectClips([hit.clip.id]); app.selectTrack(hit.track.id, true); }); return; }
        if (add) { app.toggleClip(hit.clip.id); if (was) return; } else if (!was) app.selectClips([hit.clip.id]);
        app.selectTrack(hit.track.id, true); app.setRange(null);
        if (hit.zone === 'side') { app.edit('Mute a channel', (project) => M.muteSide(project, [...app.selection].includes(hit.clip.id) ? [...app.selection] : [hit.clip.id], hit.side)); return; }
        if (hit.zone === 'body') this.moveClips(event, hit, x, y, was && !add); else if (hit.zone === 'start' || hit.zone === 'end') this.trimClips(event, hit); else this.fadeClip(event, hit);
      });
      canvas.addEventListener('dblclick', (event) => { const { x, y } = point(event); const hit = this.hitAt(x, y); if (this.tool === 'time') { if (hit) { app.setRange({ from: hit.clip.start, to: M.clipEnd(hit.clip), tracks: [hit.track.id] }); app.selectClips([hit.clip.id]); app.seek(hit.clip.start); } return; } if (this.tool === 'envelope') { this.removePoint(hit, x, y); return; } if (hit) app.showPanel('clip'); });
      canvas.addEventListener('contextmenu', (event) => { event.preventDefault(); const { x, y } = point(event); const hit = this.hitAt(x, y); if (this.tool === 'envelope' && this.removePoint(hit, x, y)) return; const t = this.snapped(this.frame(x), event); this.snapLine = null; if (this.tool === 'time' && this.inRange(x, y)) { app.laneMenu(null, t, { x: event.clientX, y: event.clientY }); return; } if (hit && !app.selection.has(hit.clip.id)) app.selectClips([hit.clip.id]); const row = this.trackAt(y); if (row) app.selectTrack(row.track.id, true); if (hit) app.clipMenu({ x: event.clientX, y: event.clientY }); else app.laneMenu(row && row.track, t, { x: event.clientX, y: event.clientY }); });
      canvas.addEventListener('keydown', (event) => this.keys(event));
    }

    pan(event, tap) {
      const start = { x: event.clientX, y: event.clientY, scroll: this.scroll, top: this.lanes.scrollTop }; let moved = false; this.panning = event.pointerId;
      Ui.drag(event, (next) => { if (this.panning !== event.pointerId) return; const dx = next.clientX - start.x; const dy = next.clientY - start.y; if (!moved && Math.hypot(dx, dy) < 7) return; moved = true; this.scrollTo(start.scroll - dx * this.perPixel); this.lanes.scrollTop = start.top - dy; }, (next, cancel) => { if (!moved && !cancel && tap && this.panning === event.pointerId) tap(); });
    }

    pinch(events) {
      this.panning = null; const box = this.canvas.getBoundingClientRect(); const at = new Map(events.map((event) => [event.pointerId, event.clientX - box.left])); const spread = () => { const [a, b] = [...at.values()]; return { gap: Math.max(20, Math.abs(a - b)), middle: (a + b) / 2 }; };
      const first = spread(); const before = this.perPixel; const frame = this.frame(first.middle);
      const move = (event) => { if (!at.has(event.pointerId)) return; at.set(event.pointerId, event.clientX - box.left); const now = spread(); const { min, max } = this.limits(); this.perPixel = M.clamp(before * first.gap / now.gap, min, max); this.scrollTo(frame - now.middle * this.perPixel); };
      const end = (event) => { if (!at.has(event.pointerId)) return; ['pointermove', 'pointerup', 'pointercancel'].forEach((name) => root.removeEventListener(name, name === 'pointermove' ? move : end)); };
      root.addEventListener('pointermove', move); root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
    }

    // ---------------- Selecting time ----------------
    inRange(x, y) { const { range } = this.app; const row = this.trackAt(y); const t = this.frame(x); return Boolean(range && row && range.tracks.includes(row.track.id) && t >= range.from && t <= range.to); }
    // The end that stays when the other one is dragged, or null.
    rangeEdge(x, y) { const { range } = this.app; const row = this.trackAt(y); if (!range || !row || !range.tracks.includes(row.track.id)) return null; if (Math.abs(this.x(range.from) - x) < 6) return { from: range.to }; return Math.abs(this.x(range.to) - x) < 6 ? { from: range.from } : null; }
    selectTime(event, x, y, row) {
      const { range } = this.app; const edge = this.rangeEdge(x, y); const t = this.frame(x);
      if (edge) { this.marquee(event, x, y, row, { start: edge.from, tracks: range.tracks }); return; }
      if (event.shiftKey) { const start = range ? (Math.abs(t - range.from) > Math.abs(t - range.to) ? range.from : range.to) : this.app.position(); this.marquee(event, x, y, row, { start, tracks: range ? range.tracks : row ? [row.track.id] : [], now: true }); return; }
      this.marquee(event, x, y, row, {});
    }

    // ---------------- The volume line ----------------
    pointAt(hit, x, y, touch) {
      if (!hit) return -1; const top = hit.y + hit.title; const h = hit.h - hit.title; const reach = touch ? 20 : 9; let best = -1; let gap = reach;
      (hit.clip.envelope || []).forEach((point, i) => { if (point.t < 0 || point.t > hit.clip.length) return; const away = Math.hypot(hit.x + point.t / this.perPixel - x, this.envelopeY(point.v, top, h) - y); if (away < gap) { gap = away; best = i; } }); return best;
    }
    removePoint(hit, x, y) {
      const index = this.pointAt(hit, x, y); if (index < 0 || hit.clip.locked || hit.track.locked) return false;
      this.app.edit('Clip volume', (project) => { const { clip } = M.find(project, hit.clip.id); M.unbend(clip, clip.envelope[index]); }); this.app.refresh(); return true;
    }
    // Press the line to add a point, drag it, or drag it out of the clip to
    // remove it. Inside a selected time, that part moves as a whole.
    drawVolume(event, hit, x, y, touch) {
      const { app } = this; const { id } = hit.clip; app.selectClips([id]); app.selectTrack(hit.track.id, true); if (hit.clip.locked || hit.track.locked) { app.message('These clips are locked.', 'info'); return; }
      const top = hit.y + hit.title; const h = hit.h - hit.title; const index = this.pointAt(hit, x, y, touch); const part = index < 0 && this.inRange(x, y) ? { from: app.range.from - hit.clip.start, to: app.range.to - hit.clip.start } : null;
      const old = index < 0 ? null : hit.clip.envelope[index]; const startT = old ? old.t : (x - hit.x) * this.perPixel; let moved = false; app.beginDrag('Clip volume'); this.dragging = true;
      const at = (next) => {
        const box = this.canvas.getBoundingClientRect(); const nx = next ? next.clientX - box.left : x; const ny = next ? next.clientY - box.top : y; const v = this.envelopeV(ny, top, h); const gone = Boolean(old) && (ny < hit.y - 24 || ny > hit.y + hit.h + 24);
        app.dragTo((project) => {
          const { clip } = M.find(project, id); const points = clip.envelope || [];
          if (part) { const by = v - M.envelopeAt(clip, startT); M.bendPart(clip, part.from, part.to).forEach((point) => { point.v = M.clamp(point.v + by, -60, 12); }); this.tip = { id, t: startT, v }; return; }
          if (gone) { M.unbend(clip, points[index]); this.tip = null; return; }
          // A point stays between its neighbours.
          const before = old ? points[index - 1] : [...points].reverse().find((point) => point.t < startT); const after = old ? points[index + 1] : points.find((point) => point.t > startT);
          const t = M.clamp(startT + (nx - x) * this.perPixel, before ? before.t + 48 : 0, after ? after.t - 48 : clip.length); if (old) M.unbend(clip, points[index]); M.bend(clip, t, v); this.tip = { id, t, v };
        });
      };
      if (!old) at();
      Ui.drag(event, (next) => { if (!moved && Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < 3) return; moved = true; at(next); }, (next, cancel) => { this.tip = null; this.dragging = false; app.endDrag(!cancel && (moved || !old)); app.refresh(); });
    }

    // Dragging over empty space selects a stretch of time on the tracks it covers.
    // The time tool does it anywhere: `time` may bring the end that stays and the
    // tracks.
    marquee(event, x, y, row, time) {
      const { app } = this; const start = time && time.start !== undefined ? time.start : this.frame(x); const fixed = time && time.tracks; const topStart = y + this.lanes.scrollTop; const keep = time ? [] : event.shiftKey || event.ctrlKey || event.metaKey ? [...app.selection] : []; let moved = false;
      if (row) app.selectTrack(row.track.id, true);
      const reach = (next) => {
        const box = this.canvas.getBoundingClientRect(); const nx = next.clientX - box.left; if (!moved && next !== event && Math.abs(nx - x) < 4) return; moved = true;
        const a = fixed ? start : this.snapped(start, next); const b = this.snapped(this.frame(nx), next); const ny = next.clientY - box.top + this.lanes.scrollTop; const low = Math.min(topStart, ny); const high = Math.max(topStart, ny);
        const tracks = fixed || this.places.filter((place) => place.top < high && place.top + place.height > low && place.track.type !== 'bus').map((place) => place.track.id);
        const from = Math.min(a, b); const to = Math.max(a, b); app.setRange(tracks.length && to > from ? { from, to, tracks } : null);
        app.selectClips([...keep, ...app.project.tracks.filter((track) => tracks.includes(track.id)).flatMap((track) => track.clips.filter((clip) => clip.start < to && M.clipEnd(clip) > from).map((clip) => clip.id))]);
      };
      if (time && time.now) reach(event);
      Ui.drag(event, reach, (next, cancel) => { this.snapLine = null; if (time && moved && app.range && !app.playing) app.seek(app.range.from); if (!moved && !cancel && !(fixed && !time.now)) { app.selectClips(keep); app.setRange(null); app.seek(this.snapped(start, event)); } this.redraw(); });
    }

    moveClips(event, hit, x, y, tapSelects) {
      const { app } = this; const ids = [...app.selection]; const copying = event.altKey; let moved = false; let shift = 0; let rows = 0;
      const lanes = this.places.filter((place) => place.track.type !== 'bus'); const home = lanes.findIndex((place) => place.track.id === hit.track.id);
      const chosen = ids.map((id) => M.find(app.project, id)).filter(Boolean); if (!chosen.length) return; const edges = chosen.flatMap(({ clip }) => [clip.start, M.clipEnd(clip)]);
      app.beginDrag(copying ? 'Duplicate' : 'Move clips'); this.dragging = true;
      Ui.drag(event, (next) => {
        const box = this.canvas.getBoundingClientRect(); const nx = next.clientX - box.left; const ny = next.clientY - box.top;
        if (!moved && Math.hypot(nx - x, ny - y) < 4) return; moved = true; this.canvas.style.cursor = 'grabbing';
        const by = (nx - x) * this.perPixel; const free = next.altKey && !copying; const wanted = by + this.snap(edges.map((edge) => edge + by), copying ? [] : ids, free);
        const row = this.trackAt(ny); const target = row ? lanes.findIndex((place) => place.track.id === row.track.id) : ny + this.lanes.scrollTop > this.total ? lanes.length : 0; rows = (target < 0 ? home : target) - home;
        app.dragTo((project) => {
          let moving = ids;
          // Below the last track there is always room for one more.
          if (target >= lanes.length && project.tracks.filter((track) => track.type !== 'bus').length === lanes.length) project.tracks.push(M.createTrack(project, 'audio'));
          if (copying) moving = M.duplicate(project, ids, 0);
          shift = M.move(project, moving, wanted, rows); app.selection = new Set(moving);
        });
      }, (next, cancel) => { this.snapLine = null; this.dragging = false; this.canvas.style.cursor = 'grab'; app.endDrag(moved && !cancel && (shift || rows || copying)); if (!moved && tapSelects) app.selectClips([hit.clip.id]); });
    }

    // Trims every selected clip whose edge is at the same place.
    trimClips(event, hit) {
      const { app } = this; const { zone } = hit; const edgeOf = (clip) => (zone === 'start' ? clip.start : M.clipEnd(clip)); const own = edgeOf(hit.clip); const ids = [...app.selection].filter((id) => { const found = M.find(app.project, id); return found && Math.abs(edgeOf(found.clip) - own) < 2; }); if (!ids.includes(hit.clip.id)) ids.push(hit.clip.id);
      const start = event.clientX; let moved = false; app.beginDrag('Trim'); this.dragging = true;
      Ui.drag(event, (next) => { if (!moved && Math.abs(next.clientX - start) < 3) return; moved = true; const to = this.snapped(own + (next.clientX - start) * this.perPixel, next, ids); app.dragTo((project) => ids.forEach((id) => { const found = M.find(project, id); if (found && !found.clip.locked) M.trim(project, found.clip, zone, to); })); }, (next, cancel) => { this.snapLine = null; this.dragging = false; app.endDrag(moved && !cancel); });
    }

    fadeClip(event, hit) {
      const { app } = this; const { zone } = hit; const start = event.clientX; const before = hit.clip[zone]; const side = zone === 'fadeIn' ? 1 : -1; app.beginDrag(zone === 'fadeIn' ? 'Fade In' : 'Fade Out'); this.dragging = true;
      Ui.drag(event, (next) => app.dragTo((project) => { const { clip } = M.find(project, hit.clip.id); const other = zone === 'fadeIn' ? clip.fadeOut : clip.fadeIn; clip[zone] = Math.round(M.clamp(before + side * (next.clientX - start) * this.perPixel, 0, clip.length - other)); }), (next, cancel) => { this.dragging = false; app.endDrag(!cancel && next.clientX !== start); });
    }

    // Arrow keys walk through the clips; with Ctrl they nudge them.
    keys(event) {
      const { app } = this; const arrows = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }; const by = arrows[event.key];
      if (event.key === 'Enter' && app.selection.size) { event.preventDefault(); app.showPanel('clip', true); return; }
      if (by === undefined || event.metaKey) return;
      event.preventDefault(); event.stopPropagation(); const sideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
      if ((event.ctrlKey || event.altKey) && app.selection.size) { const step = event.shiftKey ? this.grid * 5 : app.view.snap.on ? this.grid : Math.max(1, Math.round(this.perPixel)); app.edit('Move clips', (project) => M.move(project, [...app.selection], sideways ? by * step : 0, sideways ? 0 : by), 'nudge'); return; }
      const lanes = app.project.tracks.filter((track) => track.type !== 'bus'); if (!lanes.length) return; const current = [...app.selection].map((id) => M.find(app.project, id)).find(Boolean); let target;
      if (!current) target = (M.trackOf(app.project, app.selectedTrack) || lanes[0]).clips[0] || lanes.flatMap((track) => track.clips)[0];
      else if (sideways) target = current.track.clips[current.index + by];
      else { const at = current.clip.start; for (let row = lanes.indexOf(current.track) + by; row >= 0 && row < lanes.length && !target; row += by) target = [...lanes[row].clips].sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at))[0]; }
      if (!target) return;
      app.selectClips(event.shiftKey ? [...app.selection, target.id] : [target.id]); const found = M.find(app.project, target.id); app.selectTrack(found.track.id, true); this.reveal(target.start); this.revealTrack(found.track.id);
      app.announce(`${target.name}, ${found.track.name}, ${M.formatTime(target.start)}`);
    }
  }

  root.StudioTimeline = Timeline;
})(window);

'use strict';

// The AI tools that need a window of their own: transcript and captions, notes
// to MIDI, text to speech, echo off, and highs of a voice. The same windows
// serve both environments. Each environment gives a `stage`, the only thing
// that touches its audio (see createLabStage in script.js and
// studio/lab.js); the models run through the `lab` part of ai-tools.js.
// Loaded by AudioEditorLoader.needLab() the first time one opens.
(function (root) {
  const { document } = root;
  const T = root.AudioEditorTranscript;
  const Midi = root.AudioEditorMidi;
  const translate = (text) => (root.AudioEditorI18n ? root.AudioEditorI18n.t(text) : text);
  const read = (key, fallback) => { try { return { ...fallback, ...JSON.parse(root.localStorage.getItem(key)) }; } catch (error) { return { ...fallback }; } };
  const write = (key, value) => { try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (error) {} };
  const clock = (seconds) => { const s = Math.max(0, seconds); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };

  // ---------------- Small pieces ----------------
  function el(tag, props, ...children) {
    const [name, ...classes] = tag.split('.');
    const node = document.createElement(name || 'div');
    if (classes.length) node.className = classes.join(' ');
    Object.entries(props || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (key === 'text') node.textContent = value;
      else if (key in node && !['list', 'type', 'translate', 'role'].includes(key)) node[key] = value;
      else node.setAttribute(key, value === true ? '' : value);
    });
    children.flat(Infinity).forEach((child) => { if (child !== null && child !== undefined && child !== false) node.append(child); });
    if (name === 'button' && !node.hasAttribute('type')) node.type = 'button';
    return node;
  }
  const icon = (name) => { const holder = document.createElement('i'); holder.innerHTML = root.AudioEditorIcons.svg(name); return holder.firstChild; };
  const button = (label, onclick, props) => el(`button.lab-btn${props && props.main ? '.main' : ''}`, { onclick, disabled: props && props.disabled, title: props && props.title }, props && props.icon ? icon(props.icon) : null, el('span', { text: label }));
  function select(label, options, value, onChange) {
    const input = el('select', {}, options.map(([id, text, own]) => el('option', { value: id, text, translate: own ? 'no' : undefined })));
    input.value = value; input.addEventListener('change', () => onChange(input.value));
    const node = el('label.lab-field', {}, el('span', { text: label }), input); node.input = input; return node;
  }
  function slider(label, { min, max, step, value, format, onInput }) {
    const input = el('input', { type: 'range', min, max, step, 'aria-label': label }); const output = el('output');
    const paint = () => { output.textContent = format(Number(input.value)); input.setAttribute('aria-valuetext', translate(output.textContent)); input.style.setProperty('--to', String((Number(input.value) - min) / (max - min))); };
    input.value = String(value); paint();
    input.addEventListener('input', () => { paint(); onInput(Number(input.value), false); }); input.addEventListener('change', () => onInput(Number(input.value), true));
    const node = el('label.lab-field.lab-slider', {}, el('span', {}, el('span', { text: label }), output), el('span.slider', {}, input)); node.input = input;
    node.set = (next) => { input.value = String(next); paint(); };
    return node;
  }
  const toggle = (label, value, onChange) => { const input = el('input', { type: 'checkbox', checked: value }); input.addEventListener('change', () => onChange(input.checked)); return el('label.lab-check', {}, input, el('span', { text: label })); };

  // ---------------- The window ----------------
  let open = null;
  function frame(title, text) {
    const node = el('dialog.app-dialog.lab', { 'aria-label': title });
    const close = el('button.lab-close', { onclick: () => node.close(), 'aria-label': 'Close', title: 'Close' }, icon('x'));
    const body = el('div.lab-body');
    node.append(el('header.lab-head', {}, el('div', {}, el('h2', { text: title, tabIndex: -1 }), text ? el('p', { text }) : null), close), body);
    document.body.append(node);
    // The editor behind has its own shortcuts.
    node.addEventListener('keydown', (event) => event.stopPropagation());
    node.showModal(); node.querySelector('h2').focus(); // not on Close, and no keyboard on phones
    const closed = new Promise((resolve) => node.addEventListener('close', () => { node.remove(); open = null; resolve(); }, { once: true }));
    open = { node, body, closed, message(words, kind) { status.textContent = words || ''; status.dataset.kind = kind || ''; } };
    const status = el('p.lab-status', { role: 'status' }); node.append(status);
    return open;
  }

  // Model line, start button, progress and cancel, the same in every tool.
  // `work(ui)` runs the job; `ui` is what ai-tools.js reports to.
  function runner(lab, stage, view, task, label, work, props) {
    const info = el('p.lab-model'); const start = button(label, () => go(), { main: true, icon: props && props.icon });
    const words = el('span'); const facts = el('small'); const bar = el('progress', { max: 100, 'aria-label': 'AI progress' }); const live = el('p.lab-live', { translate: 'no' });
    const progress = el('div.lab-progress', { hidden: true }, el('div', {}, el('span', { role: 'status' }, words), facts), bar, button('Cancel', () => controller && controller.abort()), live);
    let controller = null;
    const change = el('button.text-btn', { text: 'Change', onclick: async () => { await lab.choose(task); describe(); } });
    function describe() { const model = lab.chosen(task); info.replaceChildren(el('span', { text: 'AI model:' }), ' ', el('strong', { text: model.name, translate: 'no' }), ' ', el('small', { text: model.level }), ' ', Object.values(lab.MODELS).filter((other) => other.task === task).length > 1 ? change : '', el('small.lab-note', { text: lab.note(model) })); }
    describe();
    async function go() {
      if (controller || !stage.begin()) return;
      controller = new AbortController(); view.message('');
      node.classList.add('busy'); start.disabled = true; progress.hidden = false; words.textContent = 'Getting the audio ready...'; facts.textContent = ''; live.textContent = ''; bar.removeAttribute('value');
      const stop = () => controller && controller.abort(); view.node.addEventListener('close', stop);
      try {
        await stage.save();
        await work({ signal: controller.signal, report(text, percent, resources, detail) { words.textContent = text; facts.textContent = resources || ''; if (Number.isFinite(percent)) bar.value = percent; else bar.removeAttribute('value'); if (detail && detail.text) live.textContent = detail.text; } });
      } catch (error) { if (!error.cancelled) view.message(error.message || 'The AI could not finish.', 'error'); } finally {
        view.node.removeEventListener('close', stop); controller = null; stage.end();
        node.classList.remove('busy'); start.disabled = false; progress.hidden = true; lab.check().then(describe);
      }
    }
    const node = el('div.lab-run', {}, el('div.lab-run-line', {}, info, start), progress);
    node.start = start; node.setLabel = (text) => { start.lastChild.textContent = text; }; node.refresh = describe;
    return node;
  }

  const mixDown = (channels) => { if (channels.length === 1) return channels[0].slice(); const out = new Float32Array(channels[0].length); channels.forEach((channel) => { for (let i = 0; i < out.length; i++) out[i] += channel[i] / channels.length; }); return out; };
  const secondsOf = (audio) => audio.channels[0].length / audio.sampleRate;
  async function monoAt(lab, audio, rate) { const [mono] = await lab.resample([mixDown(audio.channels)], audio.sampleRate, rate); return mono.slice(); }

  // ---------------- Hearing a result before using it ----------------
  // sounds: { id: { channels, sampleRate } }, all the same length.
  function player(choices, onTime) {
    const context = new (root.AudioContext || root.webkitAudioContext)(); const buffers = {};
    const play = el('button.lab-play', { 'aria-label': 'Play' }, icon('play'));
    const seek = el('input', { type: 'range', min: 0, max: 1, step: 'any', value: 0, 'aria-label': 'Position' }); const time = el('output', { translate: 'no' });
    let current = choices[0][0]; let source = null; let started = 0; let at = 0; let frameId = 0;
    const length = () => (buffers[current] ? buffers[current].duration : 0);
    const position = () => (source ? Math.min(length(), at + context.currentTime - started) : at);
    const paint = () => { const now = position(); const all = length() || 1; seek.value = String(now / all); seek.style.setProperty('--to', String(now / all)); time.textContent = `${clock(now)} / ${clock(all)}`; if (onTime) onTime(source ? now : -1); };
    const loop = () => { paint(); if (source) frameId = root.requestAnimationFrame(loop); };
    const halt = () => { if (source) { at = position(); source.onended = null; try { source.stop(); } catch (error) {} source = null; } root.cancelAnimationFrame(frameId); play.replaceChildren(icon('play')); play.setAttribute('aria-label', 'Play'); };
    const go = () => { halt(); if (!buffers[current]) return; if (at >= length() - 0.02) at = 0; context.resume(); source = context.createBufferSource(); source.buffer = buffers[current]; source.connect(context.destination); source.onended = () => { halt(); at = 0; paint(); }; started = context.currentTime; source.start(0, at); play.replaceChildren(icon('pause')); play.setAttribute('aria-label', 'Pause'); loop(); };
    play.addEventListener('click', () => { if (source) { halt(); paint(); } else go(); });
    seek.addEventListener('input', () => { const playing = Boolean(source); halt(); at = Number(seek.value) * length(); if (playing) go(); else paint(); });
    const tabs = choices.length > 1 ? el('div.lab-compare', { role: 'group', 'aria-label': 'Compare' }, choices.map(([id, label]) => el('button', { text: label, 'aria-pressed': String(id === current), 'data-id': id, onclick: () => node.pick(id) }))) : null;
    const node = el('div.lab-player', {}, play, el('span.slider', {}, seek), time, tabs);
    node.set = (id, sound) => { const playing = Boolean(source) && id === current; if (playing) halt(); const buffer = context.createBuffer(sound.channels.length, sound.channels[0].length, sound.sampleRate); sound.channels.forEach((channel, c) => buffer.copyToChannel(channel, c)); buffers[id] = buffer; if (playing) go(); else paint(); };
    node.pick = (id) => { const playing = Boolean(source); halt(); current = id; if (tabs) [...tabs.children].forEach((item) => item.setAttribute('aria-pressed', String(item.dataset.id === id))); if (playing) go(); else paint(); };
    node.stop = () => { halt(); context.close().catch(() => {}); };
    node.pause = () => { halt(); paint(); };
    return node;
  }

  // ================================================================
  // Transcript
  // ================================================================
  const LANGUAGES = [['', 'Find the language'], ...[['pt', 'Português'], ['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['it', 'Italiano'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['ru', 'Русский'], ['uk', 'Українська'], ['tr', 'Türkçe'], ['ar', 'العربية'], ['hi', 'हिन्दी'], ['id', 'Indonesia'], ['vi', 'Tiếng Việt'], ['ja', '日本語'], ['ko', '한국어'], ['zh', '中文']].map(([id, name]) => [id, name, true])];
  const languageName = (code) => { try { return new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'language' }).of(code); } catch (error) { return code; } };

  function transcript(lab, stage) {
    const view = frame('Transcript', 'Turns speech into text you can correct, cut and use as captions. It runs on this device.');
    const options = read('audio-editor-lab-transcript', { language: '' });
    const run = runner(lab, stage, view, 'transcribe', 'Transcribe', async (ui) => {
      const pieces = stage.audio(); let count = 0;
      for (const piece of pieces) {
        const audio = await monoAt(lab, piece, 16000);
        const result = await lab.job('transcribe', secondsOf(piece), ui, { audio, language: options.language }, [audio.buffer]);
        if (!result) return;
        const words = T.fromSegments(result.segments); count += words.length;
        if (words.length) stage.saveTranscript(piece, { language: result.language, words });
        if (result.sure < 0.5 && !options.language) view.message(`The language may be wrong: ${languageName(result.language)}. Choose it above and try again if so.`, 'info');
      }
      if (!count) view.message('No speech was found.', 'info'); else draw();
    }, { icon: 'captions' });
    const language = select('Language', LANGUAGES, options.language, (value) => { options.language = value; write('audio-editor-lab-transcript', options); });
    const about = el('p.lab-about');
    const text = el('div.lab-text', { tabIndex: 0, role: 'group', 'aria-label': 'Transcript. Arrow keys move, Shift selects, Enter plays, F2 corrects, Delete cuts.' });
    const play = el('button.lab-play', { 'aria-label': 'Play', onclick: () => { if (stage.playing()) stage.pause(); else stage.play(); } }, icon('play'));
    const where = el('output', { translate: 'no' }); const find = el('input', { type: 'search', placeholder: 'Find a word', 'aria-label': 'Find a word' });
    const cut = button('Cut from the audio', () => cutSelection(), { icon: 'scissors' }); const fix = button('Correct', () => correct(), { icon: 'pencil' });
    const undo = button('Undo', () => { stage.undo(); draw(); }, { icon: 'undo-2' });
    const files = el('div.lab-row', {}, el('span', { text: 'Save as' }), [['txt', 'TXT'], ['srt', 'SRT'], ['vtt', 'VTT']].map(([id, name]) => el('button.lab-btn', { translate: 'no', text: name, onclick: () => saveFile(id) })), button('Copy text', async () => { try { await root.navigator.clipboard.writeText(T.toTxt(words)); view.message('Text copied.', 'success'); } catch (error) { view.message('This browser did not allow copying.', 'error'); } }, { icon: 'copy' }));
    const tools = el('div.lab-tools', {}, el('div.lab-row', {}, play, where, fix, cut, undo, find));
    const captions = captionPanel(stage, view, () => words);
    const result = el('div.lab-result', {}, tools, text, files, captions);
    view.body.append(el('div.lab-setup', {}, language, about), run, el('p.lab-note', { text: 'Singing is harder than speech: expect more mistakes. Splitting the vocals from the music first helps.' }), result);
    let words = []; let spans = []; let anchor = -1; let focus = -1; let now = -1;

    function draw() {
      const data = stage.transcript(); words = data ? data.words : []; anchor = focus = now = -1; spans = [];
      result.hidden = !words.length; run.setLabel(words.length ? 'Transcribe again' : 'Transcribe'); about.textContent = stage.about();
      const code = data ? data.language : 'en'; text.lang = code;
      text.replaceChildren(...T.lines(words).map(([from, to]) => {
        const line = el('p', { translate: 'no' }, el('button.lab-time', { text: clock(words[from].a), 'aria-label': translate(`Play from ${clock(words[from].a)}`), onclick: (event) => { event.stopPropagation(); stage.seek(words[from].a); stage.play(); } }));
        for (let i = from; i < to; i++) { const span = el('span', { text: i === from ? words[i].t.trimStart() : words[i].t, 'data-i': i }); spans[i] = span; line.append(span); }
        return line;
      }));
      captions.refresh(); choose();
    }
    const range = () => (anchor < 0 ? null : [Math.min(anchor, focus), Math.max(anchor, focus) + 1]);
    function choose(from, to) { if (from !== undefined) { anchor = from; focus = to === undefined ? from : to; } const chosen = range(); spans.forEach((span, i) => { const on = Boolean(chosen) && i >= chosen[0] && i < chosen[1]; if (span.classList.contains('on') !== on) span.classList.toggle('on', on); }); cut.disabled = fix.disabled = !chosen; if (chosen && spans[focus]) spans[focus].scrollIntoView({ block: 'nearest' }); }
    const indexOf = (target) => { const span = target && target.closest && target.closest('span[data-i]'); return span && text.contains(span) ? Number(span.dataset.i) : -1; };
    text.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button, input') || event.button) return;
      const i = indexOf(event.target); if (i < 0) { anchor = focus = -1; choose(); return; }
      event.preventDefault(); text.focus({ preventScroll: true });
      if (event.shiftKey && anchor >= 0) choose(anchor, i); else { choose(i); stage.seek(words[i].a); }
      if (event.pointerType === 'touch') return; // dragging scrolls there; tap the last word instead
      const move = (next) => { const j = indexOf(document.elementFromPoint(next.clientX, next.clientY)); if (j >= 0 && j !== focus) choose(anchor, j); };
      const up = () => { root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); };
      root.addEventListener('pointermove', move); root.addEventListener('pointerup', up);
    });
    text.addEventListener('dblclick', (event) => { const i = indexOf(event.target); if (i >= 0) { choose(i); correct(); } });
    text.addEventListener('keydown', (event) => {
      if (event.target !== text || !words.length) return;
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (step || event.key === 'Home' || event.key === 'End') { event.preventDefault(); const to = event.key === 'Home' ? 0 : event.key === 'End' ? words.length - 1 : Math.max(0, Math.min(words.length - 1, focus + step)); if (event.shiftKey && anchor >= 0) choose(anchor, to); else { choose(to); stage.seek(words[to].a); } } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') { event.preventDefault(); choose(0, words.length - 1); } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); stage.undo(); draw(); } else if ((event.key === 'Delete' || event.key === 'Backspace') && range()) { event.preventDefault(); cutSelection(); } else if (event.key === 'F2' && range()) { event.preventDefault(); correct(); } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); play.click(); } else if (event.key === 'Escape' && range()) { event.preventDefault(); anchor = focus = -1; choose(); }
    });
    function cutSelection() {
      const chosen = range(); if (!chosen) return; const [from, to] = chosen;
      if (to - from >= words.length) { view.message('Leave at least one word.', 'info'); return; }
      const gone = T.textOf(words.slice(from, to)); if (!stage.cutWords(from, to)) return;
      draw(); if (words.length) choose(Math.min(from, words.length - 1)); view.message(`Cut: ${gone.length > 60 ? `${gone.slice(0, 57)}...` : gone}`, 'success'); text.focus({ preventScroll: true });
    }
    // Writes over the selected words where they are.
    function correct() {
      const chosen = range(); if (!chosen) return; const [from, to] = chosen;
      const input = el('textarea.lab-fix', { rows: to - from > 12 ? 3 : 1, 'aria-label': 'Correct the text' }); input.value = T.textOf(words.slice(from, to));
      spans[from].before(input); for (let i = from; i < to; i++) spans[i].hidden = true; input.focus(); input.select();
      let done = false;
      const finish = (keep) => { if (done) return; done = true; const value = input.value.trim(); if (keep && value && value !== T.textOf(words.slice(from, to))) stage.retype(from, to, value); draw(); if (words.length) choose(Math.min(from, words.length - 1)); text.focus({ preventScroll: true }); };
      input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); finish(true); } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); } });
      input.addEventListener('blur', () => finish(true));
    }
    let found = -1;
    find.addEventListener('keydown', (event) => { if (event.key !== 'Enter') return; event.preventDefault(); const wanted = find.value.trim().toLowerCase(); if (!wanted) return; const many = wanted.split(/\s+/).length; for (let k = 1; k <= words.length; k++) { const i = (found + k) % words.length; if (T.textOf(words.slice(i, i + many)).toLowerCase().includes(wanted)) { found = i; choose(i, Math.min(words.length, i + many) - 1); stage.seek(words[i].a); return; } } view.message('Not found.', 'info'); });
    function saveFile(kind) { const body = kind === 'txt' ? T.toTxt(words) : kind === 'srt' ? T.toSrt(stage.heard(words)) : T.toVtt(stage.heard(words)); stage.download(new Blob([kind === 'txt' ? body : body], { type: kind === 'vtt' ? 'text/vtt;charset=utf-8' : 'text/plain;charset=utf-8' }), `${stage.name()}.${kind}`); view.message('Saved.', 'success'); }

    let playing = null; const tick = () => {
      if (!view.node.isConnected) return; root.requestAnimationFrame(tick); const on = stage.playing(); const time = stage.time(); if (on !== playing) { playing = on; play.replaceChildren(icon(on ? 'pause' : 'play')); play.setAttribute('aria-label', on ? 'Pause' : 'Play'); }
      const label = clock(time); if (where.textContent !== label) where.textContent = label;
      const next = on ? T.wordAt(words, time) : -1; if (next !== now) { if (spans[now]) spans[now].classList.remove('now'); now = next; if (spans[now]) { spans[now].classList.add('now'); const box = spans[now].getBoundingClientRect(); const area = text.getBoundingClientRect(); if (box.bottom > area.bottom - 12 || box.top < area.top) spans[now].scrollIntoView({ block: 'center' }); } }
    };
    draw(); root.requestAnimationFrame(tick);
    view.closed.then(() => stage.pause());
  }

  function captionPanel(stage, view, getWords) {
    const style = read('audio-editor-lab-captions', { size: 'm', place: 'bottom', look: 'box', color: '#ffffff', highlight: true, upper: false, words: 6, shape: 'vertical' });
    const canvas = el('canvas.lab-preview', { role: 'img', 'aria-label': 'How the captions look in the video' });
    const set = (key) => (value) => { style[key] = value; write('audio-editor-lab-captions', style); paint(); };
    const color = el('input', { type: 'color', value: style.color }); color.addEventListener('input', () => set('color')(color.value));
    const node = el('details.lab-captions', { ontoggle: () => paint() }, el('summary', { text: 'Captions in a video' }), el('div.lab-captions-in', {}, canvas, el('div.lab-grid', {},
      select('Shape', [['vertical', 'Vertical 9:16'], ['square', 'Square 1:1'], ['landscape', 'Landscape 16:9']], style.shape, set('shape')),
      select('Size', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']], style.size, set('size')),
      select('Place', [['bottom', 'Lower part'], ['middle', 'Middle'], ['top', 'Upper part']], style.place, set('place')),
      select('Background', [['box', 'Dark box'], ['outline', 'Outline'], ['plain', 'None']], style.look, set('look')),
      slider('Words at a time', { min: 1, max: 12, step: 1, value: style.words, format: (v) => String(v), onInput: (v) => set('words')(v) }),
      el('label.lab-field', {}, el('span', { text: 'Text colour' }), color),
      toggle('Colour the word being said', style.highlight, set('highlight')), toggle('Capital letters', style.upper, set('upper')),
      button('Export the video', async () => { const made = make(); if (!made.length) return; view.node.close(); await stage.video({ cues: made, style: { ...style } }, style.shape); }, { main: true, icon: 'clapperboard' }))));
    const make = () => T.cues(stage.heard(getWords()), { words: style.words, letters: style.size === 'l' ? 40 : 64, seconds: 5 });
    function paint() {
      if (!node.open) return; const [width, height] = root.AudioEditorExport.videoSize(style.shape); const small = 420 / Math.max(width, height); canvas.width = Math.round(width * small); canvas.height = Math.round(height * small);
      const context = canvas.getContext('2d'); context.scale(small, small); const colors = stage.colors(); const all = make(); const cue = all[Math.min(all.length - 1, 1)] || all[0];
      root.AudioEditorExport.drawVideoFrame(context, width, height, { bands: Array.from({ length: style.shape === 'landscape' ? 64 : 40 }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.61))), progress: 0.35, colors, title: stage.title(), subtitle: '', time: 3 });
      if (cue) root.AudioEditorExport.drawCaption(context, width, height, cue, cue.words[Math.floor(cue.words.length / 2)].a + 0.001, style, colors);
    }
    node.refresh = paint; return node;
  }

  // ================================================================
  // Notes to MIDI
  // ================================================================
  function notes(lab, stage) {
    const view = frame('Audio to MIDI', 'Finds the notes of a melody or an instrument and saves them as a .mid file for any music program.');
    const saved = read('audio-editor-lab-notes', { attack: 0.5, sustain: 0.3, shortest: 128, low: 21, high: 108, single: false, step: '0' });
    const sources = stage.noteSources(); const chosen = new Set(sources.slice(0, 1).map((source) => source.id)); if (stage.mode === 'studio') sources.forEach((source) => chosen.add(source.id));
    let bpm = Math.round(stage.tempo() || 120); let heard = []; let tracks = []; let synth = null;
    const canvas = el('canvas.lab-notes', { role: 'img', 'aria-label': 'The notes found, over time' }); const count = el('p.lab-about', { role: 'status' });
    const run = runner(lab, stage, view, 'notes', 'Find the notes', async (ui) => {
      const next = [];
      for (const source of sources.filter((item) => chosen.has(item.id))) { const piece = source.audio(); const audio = await monoAt(lab, piece, Midi.RATE); const result = await lab.job('notes', secondsOf(piece), ui, { audio }, [audio.buffer]); if (!result) return; next.push({ name: source.name || translate(source.label), offset: piece.offset || 0, heard: result.heard, seconds: secondsOf(piece) }); }
      heard = next; find();
    }, { icon: 'music' });
    const pick = sources.length > 1 ? el('fieldset.lab-pick', {}, el('legend', { text: 'Listen to' }), sources.map((source) => { const input = el('input', { type: 'checkbox', checked: chosen.has(source.id) }); input.addEventListener('change', () => { if (input.checked) chosen.add(source.id); else chosen.delete(source.id); run.start.disabled = !chosen.size; }); return el('label.lab-check', {}, input, el('span', { text: source.label, translate: source.own ? 'no' : undefined })); })) : null;
    const keep = () => { write('audio-editor-lab-notes', saved); find(); };
    const percent = (v) => `${Math.round(v * 100)}%`;
    const tempo = el('input', { type: 'number', min: 20, max: 400, value: bpm }); tempo.addEventListener('change', () => { bpm = Math.max(20, Math.min(400, Number(tempo.value) || 120)); tempo.value = bpm; find(); });
    const noteOptions = Array.from({ length: 88 }, (_, i) => [String(i + 21), Midi.noteName(i + 21), true]);
    const settings = el('div.lab-grid', {},
      slider('New notes', { min: 0.05, max: 0.95, step: 0.05, value: 1 - saved.attack, format: percent, onInput: (v, done) => { saved.attack = Math.round((1 - v) * 100) / 100; if (done) keep(); } }),
      slider('Quiet notes', { min: 0.05, max: 0.95, step: 0.05, value: 1 - saved.sustain, format: percent, onInput: (v, done) => { saved.sustain = Math.round((1 - v) * 100) / 100; if (done) keep(); } }),
      slider('Shortest note', { min: 30, max: 500, step: 10, value: saved.shortest, format: (v) => `${v} ms`, onInput: (v, done) => { saved.shortest = v; if (done) keep(); } }),
      select('Lowest note', noteOptions, String(saved.low), (v) => { saved.low = Number(v); keep(); }), select('Highest note', noteOptions, String(saved.high), (v) => { saved.high = Number(v); keep(); }),
      select('Align to the beat', [['0', 'As played'], ['0.25', '1/16'], ['0.5', '1/8'], ['1', '1/4']], saved.step, (v) => { saved.step = v; keep(); }),
      el('label.lab-field', {}, el('span', { text: 'Tempo (BPM)' }), tempo), toggle('One note at a time (voice or melody)', saved.single, (v) => { saved.single = v; keep(); }));
    const listen = button('Listen to the notes', () => { if (synth) stop(); else start(); }, { icon: 'play' });
    const save = button('Save .mid', () => { const file = Midi.writeMidi(tracks, { bpm, beatsPerBar: stage.beats() }); stage.download(new Blob([file], { type: 'audio/midi' }), `${stage.name()}.mid`); view.message('MIDI file saved.', 'success'); }, { main: true, icon: 'download' });
    const result = el('div.lab-result', { hidden: true }, canvas, count, el('p.lab-note', { text: 'More "New notes" splits repeated notes. More "Quiet notes" keeps soft and long ones, with more mistakes.' }), settings, el('div.lab-row', {}, listen, save));
    view.body.append(el('p.lab-about', { text: stage.about() }), pick || '', el('p.lab-note', { text: 'It works best with one instrument at a time. For a full song, split it into parts with the AI first.' }), run, result);

    function find() {
      if (!heard.length) return; stop();
      tracks = heard.map((track) => ({ name: track.name, notes: Midi.quantize(Midi.findNotes(track.heard, saved).map((note) => ({ ...note, start: note.start + track.offset, end: note.end + track.offset })), bpm, Number(saved.step)) }));
      const total = tracks.reduce((sum, track) => sum + track.notes.length, 0); count.textContent = total === 1 ? '1 note found.' : `${total} notes found.`;
      result.hidden = false; save.disabled = listen.disabled = !total; draw(-1);
    }
    const span = () => { const all = tracks.flatMap((track) => track.notes); return { from: Math.min(...heard.map((track) => track.offset)), to: Math.max(...heard.map((track) => track.offset + track.seconds)), low: Math.min(...all.map((note) => note.midi), 60) - 2, high: Math.max(...all.map((note) => note.midi), 72) + 2 }; };
    function draw(at) {
      const ratio = Math.min(2, root.devicePixelRatio || 1); const w = canvas.clientWidth || 600; const h = canvas.clientHeight || 180; if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio); if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio);
      const c = canvas.getContext('2d'); c.setTransform(ratio, 0, 0, ratio, 0, 0); c.clearRect(0, 0, w, h); const { from, to, low, high } = span(); const x = (t) => (t - from) / Math.max(0.1, to - from) * w; const row = h / (high - low + 1); const look = root.getComputedStyle(document.documentElement);
      c.fillStyle = look.getPropertyValue('--text'); c.globalAlpha = 0.07; for (let midi = low; midi <= high; midi++) if (midi % 12 === 0) c.fillRect(0, h - (midi - low + 1) * row, w, row); const shades = [look.getPropertyValue('--vibe-primary'), look.getPropertyValue('--vibe-secondary'), '#f59e0b', '#10b981', '#ec4899', '#84cc16'];
      tracks.forEach((track, i) => { c.fillStyle = shades[i % shades.length]; track.notes.forEach((note) => { c.globalAlpha = 0.35 + 0.65 * note.strength; c.fillRect(x(note.start), h - (note.midi - low + 1) * row, Math.max(1.5, x(note.end) - x(note.start) - 0.5), Math.max(2, row - 0.5)); }); });
      c.globalAlpha = 1; if (at >= 0) { c.fillStyle = '#ff574d'; c.fillRect(x(at), 0, 1.5, h); }
    }
    // A plain electric tone, only to check the notes by ear.
    function start() {
      const context = new (root.AudioContext || root.webkitAudioContext)(); const out = context.createGain(); out.gain.value = 0.18; const limit = context.createDynamicsCompressor(); out.connect(limit).connect(context.destination);
      const all = tracks.flatMap((track) => track.notes).sort((a, b) => a.start - b.start); const first = Math.max(0, (all[0] ? all[0].start : 0) - 0.05); const base = context.currentTime + 0.12; let next = 0; const last = Math.max(...all.map((note) => note.end));
      const plan = () => { const now = context.currentTime - base + first; while (next < all.length && all[next].start < now + 0.6) { const note = all[next++]; const begin = Math.max(context.currentTime, base + note.start - first); const end = Math.max(begin + 0.05, base + note.end - first); const tone = context.createOscillator(); const level = context.createGain(); tone.type = 'triangle'; tone.frequency.value = 440 * 2 ** ((note.midi - 69) / 12); level.gain.setValueAtTime(0, begin); level.gain.linearRampToValueAtTime(0.3 + note.strength * 0.7, begin + 0.008); level.gain.setTargetAtTime(0.25, begin + 0.01, 0.4); level.gain.setTargetAtTime(0, end, 0.03); tone.connect(level).connect(out); tone.start(begin); tone.stop(end + 0.25); } draw(now); if (now > last + 0.3) { stop(); return; } };
      synth = { context, timer: root.setInterval(plan, 60) }; plan(); listen.lastChild.textContent = 'Stop'; stage.pause();
    }
    function stop() { if (!synth) return; root.clearInterval(synth.timer); synth.context.close().catch(() => {}); synth = null; listen.lastChild.textContent = 'Listen to the notes'; draw(-1); }
    view.closed.then(stop);
  }

  // ================================================================
  // Text to speech
  // ================================================================
  function speech(lab, stage) {
    const view = frame('Text to speech', 'Reads your text aloud with an AI voice. The text and the sound stay on this device.');
    const model = lab.chosen('speak'); const page = (document.documentElement.lang || 'en').startsWith('pt') ? 'pt' : 'en';
    const saved = read('audio-editor-lab-speech', { language: page, pt: 'pf_dora', en: 'af_heart', speed: 1, text: '' });
    const text = el('textarea.lab-script', { rows: 6, maxLength: 5000, placeholder: 'Write or paste the text here', 'aria-label': 'Text to read', translate: 'no' }); text.value = saved.text;
    const size = el('small'); const measure = () => { size.textContent = `${text.value.length} of 5000 letters`; run.start.disabled = !text.value.trim(); };
    text.addEventListener('input', () => { saved.text = text.value; measure(); }); text.addEventListener('change', () => write('audio-editor-lab-speech', saved));
    const voices = el('span'); const drawVoices = () => { voices.replaceChildren(select('Voice', Object.entries(model.voices).filter(([, voice]) => voice.language === saved.language).map(([id, voice]) => [id, `${voice.name}, ${translate(voice.kind === 'woman' ? 'female' : 'male')}`, true]), saved[saved.language], (v) => { saved[saved.language] = v; write('audio-editor-lab-speech', saved); })); };
    let sound = null; const listen = player([['speech', 'Narration']]);
    const run = runner(lab, stage, view, 'speak', 'Make the narration', async (ui) => {
      write('audio-editor-lab-speech', saved); const result = await lab.job('speak', 0, ui, { text: text.value, language: saved.language, voice: saved[saved.language], speed: saved.speed });
      if (!result) return; sound = { channels: [result.audio], sampleRate: result.sampleRate }; listen.set('speech', sound); done.hidden = false; view.message('');
    }, { icon: 'speech' });
    const title = () => text.value.trim().split(/\s+/).slice(0, 5).join(' ').replace(/[.,;:!?]+$/, '').slice(0, 40) || translate('Narration');
    const done = el('div.lab-result', { hidden: true }, listen, el('div.lab-row', {}, stage.places().map(([id, label], i) => button(label, async () => { listen.pause(); if (await stage.addSpeech(sound, id, title())) view.node.close(); }, { main: !i, icon: i ? undefined : 'plus' })), button('Save WAV', () => stage.download(root.AudioEditorExport.encodeWav(stage.toBuffer(sound), 16, null), `${title()}.wav`), { icon: 'download' })));
    view.body.append(text, size, el('div.lab-grid', {}, select('Language', [['pt', 'Português (Brasil)', true], ['en', 'English (US)', true]], saved.language, (v) => { saved.language = v; drawVoices(); write('audio-editor-lab-speech', saved); }), voices, slider('Speed', { min: 0.7, max: 1.4, step: 0.05, value: saved.speed, format: (v) => `${v.toFixed(2)}x`, onInput: (v, last) => { saved.speed = v; if (last) write('audio-editor-lab-speech', saved); } })), run, done);
    drawVoices(); measure(); view.closed.then(() => listen.stop());
  }

  // ================================================================
  // Echo off, and highs of a voice
  // ================================================================
  function repair(lab, stage, kind) {
    const room = kind === 'room';
    const view = room ? frame('Remove echo', 'Takes the sound of the room off a voice recording. Made for speech: music can lose part of its sound.') : frame('Rebuild the highs', 'Makes a muffled or phone-like voice clear again by drawing new high frequencies. Made for speech: the result with music can be bad.');
    let edge = 0; let amount = 1; let results = null; let listen = null;
    const run = runner(lab, stage, view, kind, room ? 'Remove the echo' : 'Rebuild the highs', async (ui) => {
      const next = [];
      for (const piece of stage.audio()) {
        const length = piece.channels[0].length; const rate = room ? (lab.chosen('room').files.length ? 44100 : piece.sampleRate) : 48000;
        const channels = (await lab.resample(piece.channels, piece.sampleRate, rate)).slice(0, 2).map((channel) => channel.slice());
        const result = await lab.job(kind, secondsOf(piece), ui, room ? { channels, sampleRate: rate } : { channels, edge }, channels.map((channel) => channel.buffer));
        if (!result) return;
        const back = async (list) => (await lab.resample(list, rate, piece.sampleRate, length)).map((channel) => (channel.length === length ? channel : Float32Array.from({ length }, (_, i) => channel[i] || 0)));
        next.push(room ? { piece, untouched: result.untouched, wet: await back(result.channels) } : { piece, edge: result.edge, low: await back(result.low), highs: (await back([result.highs]))[0] });
      }
      results = next; if (listen) listen.stop();
      listen = player([['new', 'Processed'], ['old', 'Original']]); holder.replaceChildren(listen); fill(); done.hidden = false;
      if (room && results.every((item) => item.untouched)) { view.message('This recording seems dry already, or it is music, so nothing was changed.', 'info'); apply.disabled = true; } else { apply.disabled = false; view.message(room ? '' : `New highs start at ${(results[0].edge / 1000).toFixed(1)} kHz.`, 'info'); }
    }, { icon: room ? 'house' : 'sparkles' });
    // The result at the chosen amount; at zero it is the original.
    const mixed = ({ piece, wet, low, highs }) => piece.channels.map((channel, c) => { const out = new Float32Array(channel.length); if (room) { const other = wet[c] || wet[0]; for (let i = 0; i < out.length; i++) out[i] = channel[i] + (other[i] - channel[i]) * amount; } else { const own = low[c] || low[0]; const share = Math.min(1, amount * 4); for (let i = 0; i < out.length; i++) out[i] = channel[i] + (own[i] - channel[i]) * share + highs[i] * amount; } return out; });
    const joined = (list) => { const sampleRate = list[0].piece.sampleRate; const same = list.filter(({ piece }) => piece.sampleRate === sampleRate); return (pick) => { const width = Math.max(...same.map(({ piece }) => piece.channels.length)); const sets = same.map(pick); const total = sets.reduce((sum, set) => sum + set[0].length, 0); return { sampleRate, channels: Array.from({ length: width }, (_, c) => { const out = new Float32Array(total); let at = 0; sets.forEach((set) => { out.set(set[c] || set[0], at); at += set[0].length; }); return out; }) }; }; };
    const fill = () => { const make = joined(results); listen.set('old', make(({ piece }) => piece.channels)); listen.set('new', make(mixed)); };
    const holder = el('div'); const strength = slider(room ? 'Amount' : 'New highs', { min: 0, max: room ? 100 : 150, step: 5, value: 100, format: (v) => `${v}%`, onInput: (v, last) => { amount = v / 100; if (last && results) listen.set('new', joined(results)(mixed)); } });
    const apply = button('Use the result', () => { listen.pause(); stage.apply(room ? 'Remove echo' : 'Rebuild highs', results.map((item) => ({ piece: item.piece, channels: mixed(item) }))); view.node.close(); }, { main: true, icon: 'check' });
    const done = el('div.lab-result', { hidden: true }, holder, el('div.lab-grid', {}, strength), el('div.lab-row', {}, apply, button('Discard', () => view.node.close())));
    const where = room ? '' : el('div.lab-grid', {}, select('Where the new highs start', [['0', 'Find it'], ['3400', '3.4 kHz (phone call)'], ['5500', '5.5 kHz'], ['8000', '8 kHz (voice message)'], ['11000', '11 kHz'], ['15000', '15 kHz']], '0', (v) => { edge = Number(v); }));
    view.body.append(el('p.lab-about', { text: stage.about() }), where, run, done); view.closed.then(() => { if (listen) listen.stop(); });
  }

  const TOOLS = { transcript, notes, speech, room: (lab, stage) => repair(lab, stage, 'room'), highs: (lab, stage) => repair(lab, stage, 'highs') };
  function show(tool, lab, stage) { if (open) return Promise.resolve(); TOOLS[tool](lab, stage); return open.closed; }

  root.AudioEditorLab = { open: show };
})(window);

'use strict';

// Editing audio as if it were a document. Whisper writes down what is said, with
// the time of each word; from then on, cutting, moving, pasting or deleting words
// does the same to the audio. Correcting a word never touches the audio.
// The same window serves both environments: the `stage` (createLabStage in
// script.js, studio/lab.js) is what changes the sound, and what can be undone.
// The rules about words and times are in ai-transcript.js.
(function (root) {
  const { document } = root;
  const T = root.AudioEditorTranscript;
  const { tools, kit } = root.AudioEditorLab;
  const { el, icon, button, select, slider, frame, runner, monoAt, secondsOf, captionPanel, translate, read, write, clock } = kit;

  const LANGUAGES = [['', 'Find the language'], ...[['pt', 'Português'], ['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['it', 'Italiano'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['ru', 'Русский'], ['uk', 'Українська'], ['tr', 'Türkçe'], ['ar', 'العربية'], ['hi', 'हिन्दी'], ['id', 'Indonesia'], ['vi', 'Tiếng Việt'], ['ja', '日本語'], ['ko', '한국어'], ['zh', '中文']].map(([id, name]) => [id, name, true])];
  const languageName = (code) => { try { return new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'language' }).of(code); } catch (error) { return code; } };
  const seconds = (value) => `${value.toFixed(value < 10 ? 1 : 0)} s`;
  const short = (text, most = 60) => (text.length > most ? `${text.slice(0, most - 3)}...` : text);

  // What was cut or copied stays between openings of the window.
  let clipboard = null;

  tools.transcript = function textEditor(lab, stage) {
    const view = frame('Edit by text', 'Edit the audio as if it were a document: what you do to the words happens to the sound.');
    view.node.classList.add('tx');
    const options = read('audio-editor-lab-transcript', { language: '', longest: 1, keep: 0.4, place: 'device' });
    const keep = () => write('audio-editor-lab-transcript', options);
    let words = []; let language = 'en'; let spans = [];
    let anchor = -1; let focus = -1; // the selected words
    let caret = -1; // the word something pasted goes in front of
    let now = -1; let until = Infinity; let hits = []; let hit = -1; let found = null;

    // ---------------- Transcribing ----------------
    const run = runner(lab, stage, view, 'transcribe', 'Transcribe', async (ui) => {
      let count = 0;
      for (const piece of stage.audio()) {
        const audio = await monoAt(lab, piece, 16000);
        const result = await lab.job('transcribe', secondsOf(piece), ui, { audio, language: options.language }, [audio.buffer]);
        if (!result) return;
        const list = T.fromSegments(result.segments); count += list.length;
        if (list.length) stage.saveTranscript(piece, { language: result.language, words: list });
        if (result.sure < 0.5 && !options.language) view.message(`The language may be wrong: ${languageName(result.language)}. Choose it above and try again if so.`, 'info');
      }
      if (!count) view.message('No speech was found.', 'info'); else draw();
    }, { icon: 'captions' });
    const speech = select('Language of the speech', LANGUAGES, options.language, (value) => { options.language = value; keep(); });
    const about = el('p.lab-about');
    const setup = el('details.tx-setup', { open: true }, el('summary', { text: 'Transcription' }), el('div.lab-setup', {}, speech, about), run, el('p.lab-note', { text: 'Singing is harder than speech: expect more mistakes. Splitting the vocals from the music first helps.' }));

    // ---------------- Toolbar ----------------
    const tool = (name, label, keys, action) => { const node = el('button.tx-tool', { onclick: action, title: keys ? `${translate(label)} (${keys})` : translate(label), 'aria-label': label, 'aria-keyshortcuts': keys || undefined }, icon(name), el('span', { text: label })); node.setAttribute('translate', 'yes'); return node; };
    const play = el('button.lab-play', { 'aria-label': 'Play', onclick: () => { until = Infinity; if (stage.playing()) stage.pause(); else stage.play(); } }, icon('play'));
    const where = el('output', { translate: 'no' });
    const undo = tool('undo-2', 'Undo', 'Ctrl+Z', () => step('undo')); const redo = tool('redo-2', 'Redo', 'Ctrl+Shift+Z', () => step('redo'));
    const cut = tool('scissors', 'Cut', 'Ctrl+X', () => take(true)); const copy = tool('copy', 'Copy', 'Ctrl+C', () => take(false)); const paste = tool('clipboard-paste', 'Paste', 'Ctrl+V', () => pasteHere());
    const remove = tool('trash-2', 'Delete', 'Del', () => removeSelection()); const fix = tool('pencil', 'Correct the text', 'F2', () => correct());
    const find = el('input', { type: 'search', placeholder: 'Find in the text', 'aria-label': 'Find in the text' }); const tally = el('output', { translate: 'no' });
    const previous = el('button.tx-tool', { 'aria-label': 'Previous result', title: 'Previous result', onclick: () => go(-1) }, icon('chevron-left')); const next = el('button.tx-tool', { 'aria-label': 'Next result', title: 'Next result', onclick: () => go(1) }, icon('chevron-right'));
    const bar = el('div.tx-bar', { role: 'toolbar', 'aria-label': 'Text editing' }, el('div', {}, play, where), el('div', {}, undo, redo), el('div', {}, cut, copy, paste, remove), el('div', {}, fix), el('div.tx-find', {}, find, tally, previous, next));

    const text = el('div.lab-text.tx-text', { tabIndex: 0, role: 'group', 'aria-label': 'Transcript. Arrow keys move, Shift selects, Space plays, F2 corrects, Delete removes from the audio, Alt with arrows moves the selected words.' });
    const picked = el('p.tx-picked', { role: 'status' });

    // ---------------- Side panels ----------------
    const review = el('div.tx-review');
    const cleanup = el('details.tx-side', { open: true }, el('summary', { text: 'Clean up the speech' }), el('div', {},
      el('p.lab-note', { text: 'Finds filler words, long pauses and repeated words. Nothing leaves the audio before you confirm.' }),
      slider('Pauses longer than', { min: 0.5, max: 4, step: 0.1, value: options.longest, format: seconds, onInput: (value, done) => { options.longest = value; if (done) { keep(); if (found) search(); } } }),
      slider('Pause left in place', { min: 0.1, max: 1, step: 0.1, value: options.keep, format: seconds, onInput: (value, done) => { options.keep = value; if (done) { keep(); if (found) search(); } } }),
      button('Find what to clean up', () => search(), { icon: 'sparkles' }), review));
    const place = stage.drive ? select('Save to', [['device', 'This device'], ['drive', 'Google Drive']], options.place, (value) => { options.place = value; keep(); }) : null;
    const files = el('details.tx-side', {}, el('summary', { text: 'Save the transcript or subtitles' }), el('div', {}, place,
      el('div.lab-row', {}, [['txt', 'Text (TXT)'], ['srt', 'Subtitles (SRT)'], ['vtt', 'Subtitles (VTT)']].map(([id, name]) => button(name, () => saveFile(id), { icon: 'download' })), button('Copy text', async () => { try { await root.navigator.clipboard.writeText(T.toTxt(words)); view.message('Text copied.', 'success'); } catch (error) { view.message('This browser did not allow copying.', 'error'); } }, { icon: 'copy' }))));
    const captions = captionPanel(stage, view, () => words); captions.classList.add('tx-side');
    const result = el('div.tx-main', {}, el('div.tx-page', {}, bar, text, picked), el('div.tx-aside', {}, cleanup, files, captions));
    view.body.append(setup, result);

    // ---------------- Drawing ----------------
    function draw(selectFrom, selectTo) {
      const data = stage.transcript(); words = data ? data.words : []; language = data ? data.language : 'en';
      anchor = focus = now = -1; spans = []; found = null; review.replaceChildren(); caret = Math.min(caret, words.length);
      result.hidden = !words.length; if (!words.length) setup.open = true; run.setLabel(words.length ? 'Transcribe again' : 'Transcribe'); about.textContent = stage.about();
      text.lang = language;
      text.replaceChildren(...T.paragraphs(words).map(([from, to]) => {
        const at = clock(words[from].a);
        const line = el('p', { translate: 'no' }, el('button.lab-time', { text: at, 'aria-label': translate(`Play from ${at}`), onclick: () => { until = Infinity; stage.seek(words[from].a); stage.play(); } }));
        for (let i = from; i < to; i++) { const span = el('span', { text: i === from ? words[i].t.trimStart() : words[i].t, 'data-i': i }); spans[i] = span; line.append(span); }
        return line;
      }));
      if (find.value.trim()) look(false);
      captions.refresh(); choose(selectFrom === undefined ? undefined : selectFrom, selectTo);
    }
    const range = () => (anchor < 0 ? null : [Math.min(anchor, focus), Math.max(anchor, focus) + 1]);
    let painted = null;
    function choose(from, to) {
      if (from !== undefined) { anchor = from; focus = to === undefined ? from : to; caret = Math.max(anchor, focus) + 1; }
      const chosen = range(); const [a, b] = painted || [0, 0]; const [c, d] = chosen || [0, 0];
      for (let i = a; i < b; i++) if (spans[i] && (i < c || i >= d)) spans[i].classList.remove('on');
      for (let i = c; i < d; i++) spans[i].classList.add('on');
      painted = chosen;
      text.querySelectorAll('.caret, .caret-end').forEach((node) => node.classList.remove('caret', 'caret-end'));
      if (!chosen && caret >= 0 && words.length) { if (spans[caret]) spans[caret].classList.add('caret'); else spans[words.length - 1].classList.add('caret-end'); }
      if (chosen && spans[focus]) spans[focus].scrollIntoView({ block: 'nearest' });
      const count = d - c; picked.textContent = !chosen ? caret >= 0 && clipboard ? 'Paste puts the words where the line is.' : root.matchMedia('(pointer: coarse)').matches ? 'Tap a word to select it. To select more, use the arrow button and tap the last word.' : 'Click a word to select it. Drag, or hold Shift, to select more.' : count === 1 ? `1 word, ${seconds(words[c].b - words[c].a)}` : `${count} words, ${seconds(words[d - 1].b - words[c].a)}`;
      buttons();
    }
    const usable = () => clipboard && clipboard.mode === stage.mode;
    function buttons() { const none = !range(); [cut, copy, remove, fix].forEach((node) => { node.disabled = none; }); paste.disabled = !usable() || (none && caret < 0); undo.disabled = !stage.canUndo(); redo.disabled = !stage.canRedo(); previous.disabled = next.disabled = !hits.length; }
    const indexOf = (target) => { const span = target && target.closest && target.closest('span[data-i]'); return span && text.contains(span) ? Number(span.dataset.i) : -1; };
    const sentenceOf = (i) => T.lines(words).find(([from, to]) => i >= from && i < to); const paragraphOf = (i) => T.paragraphs(words).find(([from, to]) => i >= from && i < to);

    // ---------------- Mouse and touch ----------------
    text.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button, textarea') || event.button) return;
      const i = indexOf(event.target); if (i < 0) { anchor = focus = -1; choose(); return; }
      const touch = event.pointerType === 'touch'; if (!touch) event.preventDefault(); text.focus({ preventScroll: true });
      const chosen = range(); const inside = chosen && i >= chosen[0] && i < chosen[1];
      const pick = () => { if (event.detail === 2 || event.detail >= 3) return; choose(i); until = Infinity; stage.seek(words[i].a); };
      // Dragging what is selected moves it. With a finger, dragging scrolls.
      if (inside && !event.shiftKey && !touch && event.detail < 2) { drag(event, i, pick); return; }
      if (event.shiftKey && anchor >= 0) choose(anchor, i); else if (touch) { const x = event.clientX; const y = event.clientY; const up = (last) => { if (Math.hypot(last.clientX - x, last.clientY - y) < 10) { if (inside || !chosen) pick(); else if (extending) { choose(anchor, i); extending = false; paintExtend(); } else pick(); } root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', stop); }; const stop = () => { root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', stop); }; root.addEventListener('pointerup', up); root.addEventListener('pointercancel', stop); return; } else pick();
      const move = (last) => { const j = indexOf(document.elementFromPoint(last.clientX, last.clientY)); if (j >= 0 && j !== focus) choose(anchor, j); };
      const up = () => { root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); };
      root.addEventListener('pointermove', move); root.addEventListener('pointerup', up);
    });
    // A finger cannot hold Shift: this button makes the next tap end the selection.
    let extending = false;
    const extend = el('button.tx-tool.tx-extend', { 'aria-label': 'Select up to...', title: 'Select up to...', onclick: () => { extending = !extending; paintExtend(); } }, icon('chevron-right'), el('span', { text: 'Select up to...' }));
    function paintExtend() { extend.setAttribute('aria-pressed', String(extending)); if (extending) picked.textContent = 'Now tap the last word.'; }
    paintExtend(); fix.after(extend);
    text.addEventListener('click', (event) => { const i = indexOf(event.target); if (i < 0) return; const whole = event.detail === 2 ? sentenceOf(i) : event.detail === 3 ? paragraphOf(i) : null; if (whole) choose(whole[0], whole[1] - 1); });
    function drag(event, i, click) {
      const [from, to] = range(); let target = -1; let started = false;
      const mark = (at) => { text.querySelectorAll('.drop, .drop-end').forEach((node) => node.classList.remove('drop', 'drop-end')); if (at < 0) return; if (spans[at]) spans[at].classList.add('drop'); else spans[words.length - 1].classList.add('drop-end'); };
      const move = (last) => {
        if (!started && Math.hypot(last.clientX - event.clientX, last.clientY - event.clientY) < 6) return; started = true; text.classList.add('dragging');
        const j = indexOf(document.elementFromPoint(last.clientX, last.clientY)); if (j < 0) return; const box = spans[j].getBoundingClientRect(); target = last.clientX > box.left + box.width / 2 ? j + 1 : j; if (target >= from && target <= to) target = -1; mark(target);
        const area = text.getBoundingClientRect(); if (last.clientY > area.bottom - 24) text.scrollTop += 14; else if (last.clientY < area.top + 24) text.scrollTop -= 14;
      };
      const end = (last) => { root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', end); root.removeEventListener('keydown', escape, true); text.classList.remove('dragging'); mark(-1); if (!last) return; if (!started) click(); else if (target >= 0) moveTo(target); };
      const escape = (key) => { if (key.key === 'Escape') { key.preventDefault(); key.stopPropagation(); end(null); } };
      root.addEventListener('pointermove', move); root.addEventListener('pointerup', end); root.addEventListener('keydown', escape, true);
    }

    // ---------------- Keyboard ----------------
    view.node.addEventListener('keydown', (event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && words.length) { event.preventDefault(); find.focus(); find.select(); } });
    text.addEventListener('keydown', (event) => {
      if (event.target !== text || !words.length) return;
      const ctrl = event.ctrlKey || event.metaKey; const key = event.key.toLowerCase(); const chosen = range(); let used = true;
      const line = (i, way) => { const all = T.paragraphs(words); const at = all.findIndex(([from, to]) => i >= from && i < to); const other = all[at + way]; return other ? other[0] : way < 0 ? 0 : words.length - 1; };
      const target = { arrowright: focus + 1, arrowleft: focus - 1, home: 0, end: words.length - 1, arrowdown: focus < 0 ? 0 : line(focus, 1), arrowup: focus < 0 ? 0 : line(focus, -1) }[key];
      if (event.altKey && chosen && key.startsWith('arrow')) {
        const [from, to] = chosen; if (key === 'arrowleft' && from > 0) moveTo(from - 1); else if (key === 'arrowright' && to < words.length) moveTo(to + 1); else if (key === 'arrowup' && from > 0) { const [start] = sentenceOf(from - 1); moveTo(start); } else if (key === 'arrowdown' && to < words.length) { const [, stop] = sentenceOf(to); moveTo(stop); }
      } else if (target !== undefined && !ctrl) { const to = Math.max(0, Math.min(words.length - 1, target)); if (event.shiftKey && anchor >= 0) choose(anchor, to); else { choose(to); until = Infinity; stage.seek(words[to].a); } } else if (ctrl && key === 'a') choose(0, words.length - 1); else if (ctrl && key === 'z') step(event.shiftKey ? 'redo' : 'undo'); else if (ctrl && key === 'y') step('redo'); else if (ctrl && key === 'x') take(true); else if (ctrl && key === 'c') take(false); else if (ctrl && key === 'v') pasteHere(); else if (key === 'delete' || key === 'backspace') removeSelection(); else if (key === 'f2') correct(); else if (key === ' ' || key === 'enter') play.click(); else if (key === 'escape' && chosen) { anchor = focus = -1; choose(); } else used = false;
      if (used) { event.preventDefault(); event.stopPropagation(); }
    });

    // ---------------- Changing the audio ----------------
    const back = () => text.focus({ preventScroll: true });
    function step(which) { const can = which === 'undo' ? stage.canUndo() : stage.canRedo(); if (!can) return; stage[which](); caret = -1; draw(); view.message(which === 'undo' ? 'Last change undone.' : 'Change made again.', 'info'); back(); }
    const whole = ([from, to]) => { if (to - from < words.length) return false; view.message('Leave at least one word.', 'info'); return true; };
    function removeSelection() {
      const chosen = range(); if (!chosen || whole(chosen)) return; const [from, to] = chosen; const gone = T.textOf(words.slice(from, to));
      if (!stage.cut('Delete by text', [T.span(words, from, to, stage.duration())], new Set(Array.from({ length: to - from }, (_, k) => from + k)))) return;
      caret = from; draw(); view.message(`Deleted: ${short(gone)}`, 'success'); back();
    }
    function take(cutting) {
      const chosen = range(); if (!chosen || (cutting && whole(chosen))) return; const [from, to] = chosen; const made = stage.copy(from, to); if (!made) return; const said = T.textOf(words.slice(from, to));
      if (cutting && !stage.cut('Cut by text', [made.span], new Set(Array.from({ length: to - from }, (_, k) => from + k)))) return;
      clipboard = { ...made, mode: stage.mode, said }; if (root.navigator.clipboard) root.navigator.clipboard.writeText(said).catch(() => {});
      if (cutting) { caret = from; draw(); } else buttons();
      view.message(cutting ? `Cut: ${short(said)}` : `Copied: ${short(said)}`, 'success'); back();
    }
    function pasteHere() {
      if (!usable()) { view.message('Copy or cut some words first.', 'info'); return; } const at = range() ? range()[1] : caret; if (at < 0) { view.message('Click a word: the text goes in after it.', 'info'); return; }
      const { length } = clipboard.words; if (!stage.paste(clipboard, at)) return;
      draw(at, at + length - 1); view.message(`Pasted: ${short(clipboard.said)}`, 'success'); back();
    }
    function moveTo(at) {
      const chosen = range(); if (!chosen) return; const [from, to] = chosen; if (at >= from && at <= to) return; const made = stage.copy(from, to); if (!made || !stage.paste(made, at, [from, to])) return;
      const start = at >= to ? at - (to - from) : at; draw(start, start + to - from - 1); view.message('Words moved, with their audio.', 'success'); back();
    }
    // Writes over the selected words where they are. The sound stays the same.
    function correct() {
      const chosen = range(); if (!chosen) return; const [from, to] = chosen; const old = T.textOf(words.slice(from, to));
      const input = el('textarea.lab-fix', { rows: to - from > 12 ? 3 : 1, 'aria-label': 'Correct the text' }); input.value = old;
      spans[from].before(input); for (let i = from; i < to; i++) spans[i].hidden = true; input.focus(); input.select(); view.message('Only the text changes, not the audio. Enter saves, Esc cancels.', 'info');
      let done = false;
      const finish = (save) => { if (done) return; done = true; const value = input.value.trim(); const changed = save && value && value !== old; if (changed) stage.retype(from, to, value); draw(); if (words.length) choose(Math.min(from, words.length - 1)); view.message(changed ? 'Text corrected. The audio is the same.' : '', 'success'); back(); };
      input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); finish(true); } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); } });
      input.addEventListener('blur', () => finish(true));
    }

    // ---------------- Finding ----------------
    function look(jump) {
      hits.forEach(([from, to]) => { for (let i = from; i < to; i++) if (spans[i]) spans[i].classList.remove('hit'); });
      hits = T.search(words, find.value); hits.forEach(([from, to]) => { for (let i = from; i < to; i++) spans[i].classList.add('hit'); });
      hit = -1; tally.textContent = find.value.trim() ? `0/${hits.length}` : ''; buttons(); if (jump && hits.length) go(1, true);
    }
    function go(way, quiet) { if (!hits.length) return; hit = (hit + way + hits.length + (hit < 0 && way < 0 ? 1 : 0)) % hits.length; tally.textContent = `${hit + 1}/${hits.length}`; const [from, to] = hits[hit]; choose(from, to - 1); spans[from].scrollIntoView({ block: 'center' }); if (!quiet) stage.seek(words[from].a); }
    let typing = 0; find.addEventListener('input', () => { root.clearTimeout(typing); typing = root.setTimeout(() => look(true), 180); });
    find.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); root.clearTimeout(typing); if (!hits.length) look(true); else go(event.shiftKey ? -1 : 1); if (!hits.length && find.value.trim()) view.message('Not found in the text.', 'info'); } });

    // ---------------- Cleaning up ----------------
    const KINDS = [['filler', 'Filler words'], ['pause', 'Long pauses'], ['repeat', 'Repeated words']];
    function search() {
      const total = stage.duration(); const some = words.filter((_, i) => i % Math.max(1, Math.floor(words.length / 40)) === 0).map((word) => stage.loudness(word.a, word.b)).sort((a, b) => a - b); const voice = some[some.length >> 1] || -30;
      const pauses = T.pauses(words, options).filter((item) => item.span[1] > item.span[0]).map((item) => { const level = stage.loudness(item.quiet[0] + 0.05, item.quiet[1] - 0.05); const sure = level < Math.max(-50, voice - 18); return { ...item, sure, note: sure ? '' : 'There is sound here' }; });
      found = [...T.fillers(words, language), ...T.repeats(words).filter((item) => item.from < words.length), ...pauses].map((item) => ({ ...item, on: item.sure, cut: item.span || T.span(words, item.from, item.to, total) })).filter((item) => item.cut);
      list();
    }
    function list() {
      text.querySelectorAll('.doubt').forEach((node) => node.classList.remove('doubt')); found.forEach((item) => { if (item.kind !== 'pause') for (let i = item.from; i < item.to; i++) spans[i].classList.add('doubt'); });
      if (!found.length) { review.replaceChildren(el('p', { text: 'Nothing to clean up was found.' })); return; }
      const total = button('', () => apply(), { main: true, icon: 'scissors' });
      const count = () => { const on = found.filter((item) => item.on); const time = T.merge(on.map((item) => item.cut)).reduce((sum, [a, b]) => sum + b - a, 0); total.disabled = !on.length; total.lastChild.textContent = on.length === 1 ? `Remove 1 item (${seconds(time)})` : `Remove ${on.length} items (${seconds(time)})`; };
      review.replaceChildren(...KINDS.map(([kind, name]) => {
        const own = found.filter((item) => item.kind === kind); if (!own.length) return null; const boxes = [];
        const all = el('input', { type: 'checkbox' }); const state = () => { const on = own.filter((item) => item.on).length; all.checked = on === own.length; all.indeterminate = on > 0 && on < own.length; };
        all.addEventListener('change', () => { own.forEach((item, i) => { item.on = all.checked; boxes[i].checked = all.checked; }); state(); count(); });
        const rows = own.map((item) => {
          const box = el('input', { type: 'checkbox', checked: item.on }); boxes.push(box); box.addEventListener('change', () => { item.on = box.checked; state(); count(); });
          const from = item.kind === 'pause' ? item.at : item.from; const to = item.kind === 'pause' ? item.at : item.to; const before = T.textOf(words.slice(Math.max(0, from - 3), from)); const after = T.textOf(words.slice(to, to + 3));
          const said = el('span', { translate: 'no' }, `${before} `, el('mark', { text: item.kind === 'pause' ? `[${seconds(item.gap)}]` : T.textOf(words.slice(from, to)) }), ` ${after}`);
          return el('li', {}, el('label', {}, box, el('span', {}, said, item.note ? el('small', { text: item.note }) : null)), el('button.tx-hear', { 'aria-label': 'Listen to this part', title: 'Listen to this part', onclick: () => { if (item.kind === 'pause') { anchor = focus = -1; choose(); spans[item.at].scrollIntoView({ block: 'center' }); } else choose(item.from, item.to - 1); stage.seek(Math.max(0, item.cut[0] - 1)); until = item.cut[1] + 1; stage.play(); } }, icon('play')));
        });
        state(); return el('fieldset', {}, el('legend', {}, el('label', {}, all, el('span', { text: name }), el('small', { text: String(own.length), translate: 'no' }))), el('ul', {}, rows));
      }).filter(Boolean), total); count();
    }
    function apply() {
      const on = found.filter((item) => item.on); if (!on.length) return; const gone = new Set(); on.forEach((item) => { if (item.kind !== 'pause') for (let i = item.from; i < item.to; i++) gone.add(i); });
      if (gone.size >= words.length) { view.message('Leave at least one word.', 'info'); return; }
      const before = stage.duration(); if (!stage.cut('Clean up the speech', on.map((item) => item.cut), gone)) return; caret = -1; draw(); view.message(`Cleaned up: ${seconds(Math.max(0, before - stage.duration()))} shorter. Undo brings everything back.`, 'success');
    }

    // ---------------- Files ----------------
    async function saveFile(kind) {
      const body = kind === 'txt' ? T.toTxt(words) : kind === 'srt' ? T.toSrt(stage.heard(words)) : T.toVtt(stage.heard(words)); const name = `${stage.name()}.${kind}`; const blob = new Blob([body], { type: kind === 'vtt' ? 'text/vtt;charset=utf-8' : 'text/plain;charset=utf-8' });
      if (!stage.drive || options.place !== 'drive') { stage.download(blob, name); view.message('File saved on this device.', 'success'); return; }
      if (!(await stage.readyFor('drive'))) return; view.message('Sending to Google Drive...'); const went = await stage.deliver(blob, name, 'drive'); view.message(went === 'drive' ? `${name} is in your Google Drive.` : 'Google Drive failed, so the file was saved on this device.', went === 'drive' ? 'success' : 'error');
    }

    // ---------------- Following what plays ----------------
    let playing = null;
    const tick = () => {
      if (!view.node.isConnected) return; root.requestAnimationFrame(tick);
      const on = stage.playing(); const time = stage.time(); if (on !== playing) { playing = on; play.replaceChildren(icon(on ? 'pause' : 'play')); play.setAttribute('aria-label', on ? 'Pause' : 'Play'); }
      if (on && time >= until) { until = Infinity; stage.pause(); }
      const label = clock(time); if (where.textContent !== label) where.textContent = label;
      const at = on ? T.wordAt(words, time) : -1; if (at === now) return;
      if (spans[now]) spans[now].classList.remove('now'); now = at; if (!spans[now]) return; spans[now].classList.add('now');
      const box = spans[now].getBoundingClientRect(); const area = text.getBoundingClientRect(); if (box.bottom > area.bottom - 12 || box.top < area.top) spans[now].scrollIntoView({ block: 'center' });
    };
    draw(); if (words.length) setup.open = false; root.requestAnimationFrame(tick);
    // After the first transcription, the text is what matters.
    const seen = new root.MutationObserver(() => { if (!result.hidden) setup.open = false; }); seen.observe(result, { attributes: true, attributeFilter: ['hidden'] });
    view.closed.then(() => { seen.disconnect(); stage.pause(); });
  };
})(window);

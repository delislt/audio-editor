'use strict';

// First visit: language, editor and performance in one dialog, then short
// balloons that point at the real controls of Simple Mode. The first part runs on entering the studio, the
// second when a song is open, because the tools only exist then. Each part is
// shown once per browser. The complete tutorials, one for each area of the
// editor, are in tour-modules.js, which loads when someone opens the list from
// Settings or from the studio's View menu, or enters the studio for the first time.
(function () {
  const KEY = 'audio-editor-tour';
  const Device = window.AudioEditorDevice;
  const $ = (id) => document.getElementById(id);
  const seen = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (error) { return {}; } })();
  let host = null;
  let open = null; // the balloon on screen

  function mark(...names) {
    names.forEach((name) => { seen[name] = true; });
    try { localStorage.setItem(KEY, JSON.stringify(seen)); } catch (error) {}
  }

  const START = [
    { target: () => $('settingsBtn'), title: 'Change it whenever you want', text: 'Performance Mode, the language and more are here, in Settings.' },
    { target: () => $('uploadSection'), title: 'Start with a song', text: 'Drop an audio file or a video here, or choose one. It stays on this device.', action: { label: 'Use the demo song', run: () => host.demo() }, last: 'I will choose one' },
  ];
  const EDITOR = [
    { target: () => document.querySelector('#waveformStage'), title: 'This is your song', text: 'Drag to select a part. Tap to jump to a point.' },
    { target: () => document.querySelector('.playback-controls'), title: 'Listen and compare', text: 'Play it, loop it, and switch between Original and Modified.' },
    { target: () => $('presetToggle'), title: '25 ready-made sounds', text: 'Slowed, 8D, reverb and more. Pick one and hear it right away.' },
    { target: () => document.querySelector('.workspace-nav'), title: 'All the tools', text: 'Speed and pitch, cuts, AI, effects and tags. You can undo any edit.' },
    { target: () => document.querySelector('.workspace-nav [data-panel-target="exportPanel"]'), title: 'Save the result', text: 'Export as WAV, MP3, FLAC, M4A or a video.' },
  ];

  const visible = (element) => Boolean(element && element.getClientRects().length);
  const still = () => Device.lite || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  // What a step points at may still be opening.
  async function appears(step) { for (let i = 0; i < 14; i++) { if (visible(step.target())) return true; if (!step.before) return false; await wait(80); } return false; }

  // Shows the steps one by one. Resolves to false when the person skips. A step
  // with `before` prepares the screen, such as opening the panel it is about.
  async function run(steps) {
    if (open) return false;
    // What comes after a step that opens something can only be checked then.
    const opens = steps.findIndex((step) => step.before);
    const list = steps.filter((step, i) => step.before || (opens >= 0 && i > opens) || visible(step.target()));
    if (!list.length) return true;
    if (list[0].before) { await list[0].before(); while (list.length && !(await appears(list[0]))) { list.shift(); if (list.length && list[0].before) await list[0].before(); } if (!list.length || open) return !open; }
    return new Promise((resolve) => {
      const shade = document.createElement('div'); shade.className = 'tour-shade';
      const ring = document.createElement('div'); ring.className = 'tour-ring';
      const balloon = document.createElement('div'); balloon.className = 'tour-balloon'; balloon.setAttribute('role', 'dialog'); balloon.setAttribute('aria-modal', 'true'); balloon.setAttribute('aria-labelledby', 'tourTitle'); balloon.setAttribute('aria-describedby', 'tourText');
      const title = document.createElement('strong'); title.id = 'tourTitle';
      const text = document.createElement('p'); text.id = 'tourText';
      const foot = document.createElement('div'); foot.className = 'tour-foot';
      const count = document.createElement('span');
      const skip = document.createElement('button'); skip.type = 'button'; skip.className = 'text-btn'; skip.textContent = 'Skip';
      const back = document.createElement('button'); back.type = 'button'; back.className = 'text-btn'; back.textContent = 'Back';
      const next = document.createElement('button'); next.type = 'button'; next.className = 'tour-next';
      const tail = document.createElement('i'); tail.setAttribute('aria-hidden', 'true');
      foot.append(count, skip, back, next);
      balloon.append(title, text, foot, tail);
      // Over a window that is open, which covers everything else.
      const layer = () => [...document.querySelectorAll('dialog[open]')].pop() || document.body;
      const settle = () => { const place_ = layer(); if (balloon.parentNode !== place_) place_.append(shade, ring, balloon); };
      settle();
      const before = document.activeElement;
      let index = -1;
      let frame = 0;
      let timer = 0;

      function place() {
        frame = 0;
        const target = list[index].target(); if (!visible(target)) return;
        const box = target.getBoundingClientRect();
        const gap = 6;
        Object.assign(ring.style, { left: `${box.left - gap}px`, top: `${box.top - gap}px`, width: `${box.width + gap * 2}px`, height: `${box.height + gap * 2}px`, borderRadius: `${Math.min(28, box.height / 2 + gap)}px` });
        const width = balloon.offsetWidth;
        const height = balloon.offsetHeight;
        const screenWidth = document.documentElement.clientWidth;
        const screenHeight = window.innerHeight;
        const center = Math.max(0, Math.min(screenWidth, box.left + box.width / 2));
        const left = Math.max(12, Math.min(screenWidth - width - 12, center - width / 2));
        const below = box.bottom + gap + 14;
        const under = below + height <= screenHeight - 8 || box.top - height - gap - 14 < 8;
        const top = under ? Math.min(below, screenHeight - height - 12) : box.top - gap - 14 - height;
        balloon.dataset.side = under ? 'below' : 'above';
        balloon.style.left = `${left}px`;
        balloon.style.top = `${Math.max(8, top)}px`;
        tail.style.left = `${Math.max(22, Math.min(width - 22, center - left))}px`;
      }
      const follow = () => { if (!frame) frame = requestAnimationFrame(place); };

      function finish(completed) {
        cancelAnimationFrame(frame);
        clearInterval(timer);
        window.removeEventListener('scroll', follow, true);
        window.removeEventListener('resize', follow);
        window.removeEventListener('keydown', keys, true);
        [shade, ring, balloon].forEach((element) => element.remove());
        open = null;
        if (before && before.isConnected && before !== document.body) before.focus({ preventScroll: true });
        resolve(completed);
      }

      let moving = false;
      // Goes to a step, or past the ones that are not on this screen.
      async function show(position, way = 1) {
        if (moving) return; moving = true;
        try {
          let to = position;
          for (;;) {
            if (to < 0) return;
            if (to >= list.length) { finish(true); return; }
            if (list[to].before) await list[to].before();
            if (!open) return;
            if (await appears(list[to])) break;
            to += way;
          }
          if (open) draw(to);
        } finally { moving = false; }
      }
      function draw(position) {
        index = position; settle();
        const step = list[index];
        const last = index === list.length - 1;
        title.textContent = step.title;
        text.textContent = step.text;
        count.textContent = `${index + 1} / ${list.length}`;
        skip.textContent = step.action ? step.last : 'Skip';
        skip.hidden = last && !step.action;
        back.hidden = !index;
        next.textContent = step.action ? step.action.label : last ? 'Got it' : 'Next';
        const target = step.target();
        const box = target.getBoundingClientRect();
        if (box.top < 90 || box.bottom > window.innerHeight - 90) target.scrollIntoView({ block: 'center', behavior: still() || Math.abs(box.top) > window.innerHeight * 1.5 ? 'instant' : 'smooth' });
        place();
        next.focus({ preventScroll: true });
      }

      const advance = () => {
        const step = list[index];
        if (index < list.length - 1) { show(index + 1); return; }
        finish(true);
        if (step.action) step.action.run();
      };
      back.addEventListener('click', () => { show(index - 1, -1); });
      // The song's own shortcuts wait while a balloon is open.
      const keys = (event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); return; }
        if (event.key === 'Tab') { event.preventDefault(); const all = [skip, back, next].filter((button) => !button.hidden); const at = all.indexOf(document.activeElement); all[(at + (event.shiftKey ? -1 : 1) + all.length) % all.length].focus({ preventScroll: true }); return; }
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); if (event.key === 'ArrowLeft') { if (index) back.click(); } else if (!list[index].action && index < list.length - 1) next.click(); return; }
        if (event.key !== 'Enter' && event.key !== ' ') event.stopPropagation();
      };
      next.addEventListener('click', advance);
      skip.addEventListener('click', () => finish(Boolean(list[index].action)));
      window.addEventListener('scroll', follow, true);
      window.addEventListener('resize', follow);
      window.addEventListener('keydown', keys, true);
      open = { finish };
      // Messages come and go above the target and move it without any event.
      timer = setInterval(follow, 150);
      show(0);
    });
  }

  // The questions come before anything else on the first visit.
  function askMode() {
    const dialog = $('welcomeDialog');
    if (typeof dialog.showModal !== 'function') return Promise.resolve();
    const light = Device.profile.tier === 'low';
    const small = Device.profile.mobile || light;
    const pick = (name, value) => { dialog.querySelector(`input[name="${name}"][value="${value}"]`).checked = true; };
    const picked = (name) => dialog.querySelector(`input[name="${name}"]:checked`).value;
    $('welcomeSimpleTag').hidden = !small;
    $('welcomeFullTag').hidden = light;
    $('welcomeLiteTag').hidden = !light;
    pick('welcomeMode', host.chosenMode() || 'simple');
    pick('welcomePerformance', Device.lite ? 'on' : 'off');
    const I18n = window.AudioEditorI18n;
    const languages = () => $('welcomeLanguages').replaceChildren(...I18n.LANGUAGES.map(({ code, name, flag }) => {
      const label = document.createElement('label'); label.lang = code;
      const input = document.createElement('input'); input.type = 'radio'; input.name = 'welcomeLanguage'; input.value = code; input.checked = code === I18n.language;
      input.addEventListener('change', () => I18n.set(code));
      const image = document.createElement('img'); image.src = `../flags/${flag}.svg`; image.alt = ''; image.width = 60; image.height = 40;
      const text = document.createElement('span'); text.textContent = name;
      label.append(input, image, text);
      return label;
    }));
    languages();
    // The language file may arrive after this opens.
    I18n.onChange(() => { if (dialog.open) languages(); });
    const note = () => { $('welcomeStudioNote').hidden = picked('welcomeMode') !== 'studio'; };
    dialog.querySelectorAll('input[name="welcomeMode"]').forEach((input) => { input.onchange = note; });
    note();
    dialog.returnValue = '';
    dialog.showModal();
    dialog.querySelector('.dialog-primary').focus({ preventScroll: true });
    return new Promise((resolve) => dialog.addEventListener('close', () => {
      if (dialog.returnValue === 'start') {
        // Automatic already gives the recommended look, and adapts later.
        const look = picked('welcomePerformance');
        if ((look === 'on') !== Device.lite) Device.set(look);
        host.setMode(picked('welcomeMode'));
      }
      resolve();
    }, { once: true }));
  }

  const skipAll = () => mark('start', 'editor');

  async function start() {
    if (!seen.setup) { await askMode(); mark('setup', 'mode'); }
    // The balloons are about Simple Mode; the studio explains itself.
    if (seen.start || host.chosenMode() === 'studio') return;
    // Someone who already opened a song does not need the first part.
    const done = await run(host.hasSong() ? START.slice(0, 1) : START);
    if (done) mark('start'); else skipAll();
  }

  // Waits for the end of whatever is on screen, then shows the tools.
  function songReady() {
    if (seen.editor || songReady.timer) return;
    songReady.timer = setTimeout(async () => {
      songReady.timer = 0;
      if (seen.editor) return;
      if (open || document.querySelector('dialog[open]') || host.busy() || host.mode() === 'studio') { if (host.mode() !== 'studio') songReady(); return; }
      mark('editor');
      await run(EDITOR);
    }, 1500);
  }

  // ---------------- The complete tutorials ----------------
  const modules = () => window.AudioEditorLoader.needTour();
  const done = () => seen.modules || {};
  function learned(id) { seen.modules = { ...done(), [id]: true }; mark('start', 'editor'); }

  async function play(id) {
    let list;
    try { list = await modules(); } catch (error) { host.tell(error.message); return false; }
    const module = list.MODULES.find((item) => item.id === id); if (!module) return false;
    mark('start', 'editor', 'studio');
    document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());
    if (module.mode !== 'any') await host.setMode(module.mode);
    if (host.mode() !== module.mode && module.mode !== 'any') return false;
    if (module.song && !(await host.song())) return false;
    const finished = await run(module.steps(host));
    if (finished) learned(id);
    if (module.after) await module.after(host, run);
    return finished;
  }

  // The list of tutorials. Comes back after each one, to go on from there.
  async function openList() {
    let list;
    try { list = await modules(); } catch (error) { host.tell(error.message); return; }
    const dialog = document.createElement('dialog'); dialog.className = 'app-dialog tour-list'; dialog.setAttribute('aria-labelledby', 'tourListTitle');
    const make = (tag, text, className) => { const node = document.createElement(tag); if (text) node.textContent = text; if (className) node.className = className; return node; };
    const title = make('h2', 'Tutorials'); title.id = 'tourListTitle';
    const learnt = list.MODULES.filter((item) => done()[item.id]).length;
    const body = make('div', '', 'tour-groups');
    const upNext = list.MODULES.find((item) => !done()[item.id] && (item.mode === 'any' || item.mode === host.mode())) || list.MODULES.find((item) => !done()[item.id]);
    list.GROUPS.forEach(([group, name]) => {
      const box = make('section'); box.append(make('h3', name)); const rows = make('ul');
      list.MODULES.filter((item) => item.group === group).forEach((item) => {
        const row = make('li'); const words = make('div'); words.append(make('strong', item.title), make('p', item.text)); if (done()[item.id]) words.append(make('small', 'Done'));
        const go = make('button', done()[item.id] ? 'Repeat' : 'Start', item === upNext ? 'dialog-primary' : 'dialog-secondary'); go.type = 'button'; go.setAttribute('aria-label', `${go.textContent}: ${item.title}`);
        go.addEventListener('click', async () => { dialog.close(); await play(item.id); if (!document.querySelector('dialog[open]')) openList(); });
        row.append(words, go); rows.append(row);
      });
      box.append(rows); body.append(box);
    });
    const foot = make('div', '', 'dialog-actions'); const close = make('button', 'Close', 'dialog-secondary'); close.type = 'button'; close.addEventListener('click', () => dialog.close()); foot.append(close);
    dialog.append(title, make('p', `${learnt} of ${list.MODULES.length} done. Each one takes about a minute and points at the real controls. If nothing is open, the demo song is used.`), body, foot);
    dialog.addEventListener('close', () => dialog.remove()); dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); }); dialog.addEventListener('keydown', (event) => event.stopPropagation());
    document.body.append(dialog); dialog.showModal();
    const first = dialog.querySelector('.dialog-primary'); if (first) first.focus({ preventScroll: true });
  }

  // The first time in the studio, once its window is there.
  async function studioReady() {
    if (!seen.setup || seen.studio || open) return;
    mark('studio');
    await wait(600);
    if (open || document.querySelector('dialog[open]') || host.mode() !== 'studio') return;
    let list; try { list = await modules(); } catch (error) { return; }
    if (await run(list.STUDIO_START(host))) return;
  }

  window.AudioEditorTour = { init(value) { host = value; $('tourBtn').addEventListener('click', () => { $('settingsDialog').close(); openList(); }); }, start, songReady, studioReady, openList, get running() { return Boolean(open); } };
})();

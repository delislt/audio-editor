'use strict';

// First visit: language, editor and performance in one dialog, then short
// balloons that point at the real controls of Simple Mode. The first part runs on entering the studio, the
// second when a song is open, because the tools only exist then. Each part is
// shown once per browser; Settings can start it again.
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
    { target: () => $('uploadSection'), title: 'Start with a song', text: 'Drop a file here or choose one. It stays on this device.', action: { label: 'Use the demo song', run: () => host.demo() }, last: 'I will choose one' },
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

  // Shows the steps one by one. Resolves to false when the person skips.
  function run(steps) {
    if (open) return Promise.resolve(false);
    const list = steps.filter((step) => visible(step.target()));
    if (!list.length) return Promise.resolve(true);
    return new Promise((resolve) => {
      const shade = document.createElement('div'); shade.className = 'tour-shade';
      const ring = document.createElement('div'); ring.className = 'tour-ring';
      const balloon = document.createElement('div'); balloon.className = 'tour-balloon'; balloon.setAttribute('role', 'dialog'); balloon.setAttribute('aria-modal', 'true'); balloon.setAttribute('aria-labelledby', 'tourTitle'); balloon.setAttribute('aria-describedby', 'tourText');
      const title = document.createElement('strong'); title.id = 'tourTitle';
      const text = document.createElement('p'); text.id = 'tourText';
      const foot = document.createElement('div'); foot.className = 'tour-foot';
      const count = document.createElement('span');
      const skip = document.createElement('button'); skip.type = 'button'; skip.className = 'text-btn'; skip.textContent = 'Skip';
      const next = document.createElement('button'); next.type = 'button'; next.className = 'tour-next';
      const tail = document.createElement('i'); tail.setAttribute('aria-hidden', 'true');
      foot.append(count, skip, next);
      balloon.append(title, text, foot, tail);
      document.body.append(shade, ring, balloon);
      const before = document.activeElement;
      let index = -1;
      let frame = 0;
      let timer = 0;

      function place() {
        frame = 0;
        const box = list[index].target().getBoundingClientRect();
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

      function show(position) {
        index = position;
        const step = list[index];
        const last = index === list.length - 1;
        title.textContent = step.title;
        text.textContent = step.text;
        count.textContent = `${index + 1} / ${list.length}`;
        skip.textContent = step.action ? step.last : 'Skip';
        skip.hidden = last && !step.action;
        next.textContent = step.action ? step.action.label : last ? 'Got it' : 'Next';
        const target = step.target();
        const box = target.getBoundingClientRect();
        if (box.top < 90 || box.bottom > window.innerHeight - 90) target.scrollIntoView({ block: 'center', behavior: still() ? 'instant' : 'smooth' });
        place();
        next.focus({ preventScroll: true });
      }

      const advance = () => {
        const step = list[index];
        if (index < list.length - 1) { show(index + 1); return; }
        finish(true);
        if (step.action) step.action.run();
      };
      // The song's own shortcuts wait while a balloon is open.
      const keys = (event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); return; }
        if (event.key === 'Tab') { event.preventDefault(); const other = document.activeElement === next && !skip.hidden ? skip : next; other.focus({ preventScroll: true }); return; }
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
    pick('welcomeMode', host.mode() || 'simple');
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
    if (seen.start || host.mode() === 'studio') return;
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

  async function replay() {
    delete seen.start; delete seen.editor;
    if (host.hasSong()) { mark('start', 'editor'); if (await run(START.slice(0, 1))) await run(EDITOR); } else await start();
  }

  window.AudioEditorTour = { init(value) { host = value; $('tourBtn').addEventListener('click', () => { $('settingsDialog').close(); host.setMode('simple'); replay(); }); }, start, songReady };
})();

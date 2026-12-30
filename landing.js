'use strict';

(function () {
  // The demo clips are eight bars of "Okie Dokie" by Scandinavianz (0:20 to 0:39)
  // rendered through the studio's own export graph with each factory preset. Every file has 0.25 s of lead-in, so
  // the loop points never touch the encoder's padding.
  const LEAD = 0.25;
  const CLIPS = {
    'normal': { label: 'Normal', note: 'Clean reference', length: 19.012, colors: ['#8b5cf6', '#22d3ee'], peaks: [63, 53, 81, 80, 71, 70, 88, 68, 64, 62, 97, 58, 59, 73, 79, 58, 49, 78, 84, 78, 83, 92, 67, 59, 58, 98, 61, 65, 74, 78, 64, 57, 83, 79, 69, 71, 88, 67, 68, 62, 98, 56, 59, 77, 77, 59, 50, 81, 81, 76, 82, 91, 66, 59, 56, 99, 61, 63, 76, 77, 63, 53, 83, 79, 70, 70, 89, 68, 69, 61, 98, 59, 62, 76, 77, 57, 50, 82, 78, 75, 81, 91, 67, 67, 67, 93, 66, 72, 82, 81, 72, 75, 87, 79, 75, 78, 91, 76, 71, 78, 17, 24, 32, 13, 23, 30, 36, 25, 27, 45, 28, 27, 32, 37, 50, 94, 58, 60, 76, 81] },
    'slowedreverb': { label: 'Slowed + Reverb', note: 'Natural slow spacious mix', length: 22.10698, colors: ['#8b5cf6', '#38bdf8'], peaks: [57, 52, 84, 79, 70, 70, 87, 66, 62, 60, 99, 55, 57, 70, 79, 53, 45, 81, 82, 74, 81, 93, 61, 53, 52, 99, 61, 64, 74, 81, 60, 56, 86, 80, 68, 70, 87, 66, 63, 62, 99, 53, 57, 72, 77, 57, 47, 83, 78, 73, 82, 91, 61, 52, 51, 97, 62, 65, 75, 80, 58, 51, 85, 78, 68, 70, 87, 67, 68, 59, 98, 57, 60, 73, 77, 54, 45, 85, 76, 72, 77, 90, 62, 66, 64, 95, 68, 71, 74, 81, 62, 74, 87, 76, 71, 77, 89, 74, 71, 77, 17, 21, 26, 10, 19, 24, 30, 21, 23, 39, 25, 28, 26, 30, 39, 93, 60, 62, 78, 83] },
    'clubbathroom': { label: 'Club Bathroom', note: 'Club bass through the door, tiled room', length: 19.012, colors: ['#06b6d4', '#f43f5e'], peaks: [37, 31, 57, 93, 47, 48, 69, 77, 50, 37, 94, 54, 44, 46, 94, 30, 36, 55, 87, 53, 66, 73, 74, 34, 30, 99, 55, 33, 38, 86, 37, 31, 56, 91, 51, 50, 70, 75, 50, 36, 95, 53, 45, 47, 93, 38, 40, 55, 85, 50, 53, 70, 74, 33, 30, 98, 56, 32, 36, 85, 37, 34, 57, 90, 49, 49, 71, 73, 55, 39, 97, 56, 46, 48, 93, 37, 35, 57, 82, 52, 68, 76, 72, 43, 39, 93, 60, 45, 56, 86, 51, 47, 66, 85, 49, 66, 73, 68, 46, 54, 26, 12, 6, 3, 3, 5, 5, 5, 5, 11, 7, 13, 9, 11, 10, 91, 50, 33, 36, 98] },
    'nightcore': { label: 'Nightcore', note: 'Fast, bright and controlled', length: 14.62462, colors: ['#ff56c7', '#22d3ee'], peaks: [68, 64, 78, 75, 68, 67, 83, 62, 67, 68, 98, 69, 76, 75, 82, 68, 69, 83, 84, 86, 98, 98, 70, 74, 70, 88, 66, 76, 73, 84, 72, 71, 80, 78, 69, 71, 81, 58, 66, 63, 93, 71, 74, 78, 84, 67, 70, 88, 82, 90, 95, 99, 68, 74, 70, 95, 66, 75, 78, 75, 71, 61, 80, 75, 68, 66, 89, 69, 70, 63, 91, 70, 78, 78, 88, 64, 68, 82, 86, 81, 95, 95, 61, 69, 67, 89, 60, 75, 74, 82, 76, 71, 87, 80, 85, 93, 97, 77, 81, 89, 42, 20, 34, 17, 11, 34, 28, 32, 28, 41, 33, 33, 31, 43, 47, 88, 67, 70, 71, 80] },
    '8daudio': { label: '8D Orbit', note: 'Wide moving panorama', length: 19.012, colors: ['#06b6d4', '#8b5cf6'], peaks: [67, 52, 75, 70, 57, 66, 94, 93, 73, 55, 86, 49, 50, 71, 98, 66, 52, 71, 73, 68, 80, 98, 82, 69, 55, 84, 53, 57, 77, 96, 77, 58, 76, 73, 61, 65, 94, 91, 76, 57, 88, 49, 51, 75, 96, 68, 54, 72, 72, 66, 74, 96, 81, 69, 54, 86, 54, 58, 77, 94, 68, 53, 77, 71, 60, 65, 96, 87, 77, 52, 87, 53, 54, 74, 95, 67, 53, 73, 70, 66, 77, 98, 81, 77, 62, 84, 55, 62, 81, 96, 77, 78, 79, 72, 65, 76, 98, 86, 78, 72, 23, 22, 24, 11, 22, 29, 30, 19, 22, 33, 22, 29, 31, 36, 39, 84, 52, 57, 74, 99] },
  };
  const translate = (text) => (window.AudioEditorI18n ? window.AudioEditorI18n.t(text) : text);
  const root = document.documentElement;
  const canvas = document.getElementById('wave');
  const context = canvas.getContext('2d');
  const playButton = document.getElementById('play');
  const tabs = document.getElementById('demoTabs');
  const note = document.getElementById('demoNote');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');

  let current = 'normal';
  let playing = false;
  let audio = null;
  let voice = null;
  let phase = 0;
  let frame = 0;
  let visible = true;
  let request = 0;
  const levels = CLIPS.normal.peaks.slice();
  const buffers = {};

  // ---------------- Colour ----------------
  function luminance(hex) {
    const channel = (start) => {
      const value = parseInt(hex.slice(start, start + 2), 16) / 255;
      return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  }

  function paint(colors) {
    root.style.setProperty('--vibe-primary', colors[0]);
    root.style.setProperty('--vibe-secondary', colors[1]);
    root.style.setProperty('--on-vibe', luminance(colors[0]) > 0.26 ? '#121318' : '#ffffff');
  }

  // ---------------- Waveform ----------------
  function position() {
    if (!playing || !voice) return phase;
    return (voice.phase + (audio.context.currentTime - voice.startedAt) / voice.length) % 1;
  }

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    const goal = CLIPS[current].peaks;
    let moving = false;
    for (let i = 0; i < levels.length; i++) {
      const next = still.matches ? goal[i] : levels[i] + (goal[i] - levels[i]) * 0.14;
      if (Math.abs(next - goal[i]) > 0.3) moving = true;
      levels[i] = next;
    }
    const group = width < 560 ? 2 : 1;
    const count = levels.length / group;
    const step = width / count;
    const barWidth = Math.max(2, step * 0.56);
    const head = position();
    const style = getComputedStyle(root);
    const gradient = context.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0, style.getPropertyValue('--vibe-primary'));
    gradient.addColorStop(1, style.getPropertyValue('--vibe-secondary'));
    let beat = 0;
    if (playing && audio && !still.matches) {
      audio.analyser.getFloatTimeDomainData(audio.samples);
      let sum = 0;
      for (let i = 0; i < audio.samples.length; i++) sum += audio.samples[i] * audio.samples[i];
      beat = Math.min(1, Math.sqrt(sum / audio.samples.length) * 3);
    }
    for (let i = 0; i < count; i++) {
      const value = group === 2 ? Math.max(levels[i * 2], levels[i * 2 + 1]) : levels[i];
      const near = Math.max(0, 1 - Math.abs(i / count - head) * 16);
      const bar = Math.max(barWidth, value / 99 * height * 0.86 * (1 + near * beat * 0.16));
      const played = playing || phase > 0 ? i / count <= head : false;
      context.fillStyle = gradient;
      context.globalAlpha = played ? 1 : playing || phase > 0 ? 0.34 : 0.78;
      context.beginPath();
      if (context.roundRect) context.roundRect(i * step + (step - barWidth) / 2, (height - bar) / 2, barWidth, bar, barWidth / 2);
      else context.rect(i * step, (height - bar) / 2, barWidth, bar);
      context.fill();
    }
    context.globalAlpha = 1;
    return moving;
  }

  let settle = 0;
  function loop() {
    frame = 0;
    const moving = draw();
    if (moving) settle = 90;
    else if (settle > 0) settle--;
    if (visible && (playing || moving || settle > 0)) frame = requestAnimationFrame(loop);
  }
  function wake() { settle = 90; if (!frame && visible) frame = requestAnimationFrame(loop); }

  // ---------------- Demo playback ----------------
  function ensureAudio() {
    if (audio) return audio;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) throw new Error('This browser cannot play the demo.');
    const audioContext = new Context();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    analyser.connect(audioContext.destination);
    audio = { context: audioContext, analyser, samples: new Float32Array(analyser.fftSize) };
    return audio;
  }

  function loadClip(key) {
    if (!buffers[key]) {
      buffers[key] = fetch(`demo/${key}.mp3?v=2`)
        .then((response) => { if (!response.ok) throw new Error('missing clip'); return response.arrayBuffer(); })
        .then((bytes) => new Promise((resolve, reject) => audio.context.decodeAudioData(bytes, resolve, reject)))
        .catch((error) => { delete buffers[key]; throw error; });
    }
    return buffers[key];
  }

  function stopVoice(fade) {
    if (!voice) return;
    const now = audio.context.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
    voice.gain.gain.linearRampToValueAtTime(0, now + fade);
    voice.source.stop(now + fade + 0.02);
    voice = null;
  }

  async function start(key) {
    const id = ++request;
    ensureAudio();
    const resumed = audio.context.resume();
    const buffer = await loadClip(key);
    await resumed;
    if (id !== request) return;
    const from = position();
    stopVoice(0.12);
    const clip = CLIPS[key];
    const now = audio.context.currentTime;
    const source = audio.context.createBufferSource();
    const gain = audio.context.createGain();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LEAD;
    source.loopEnd = LEAD + clip.length;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.12);
    source.connect(gain);
    gain.connect(audio.analyser);
    source.start(now, LEAD + from * clip.length);
    voice = { source, gain, startedAt: now, phase: from, length: clip.length };
    setPlaying(true);
  }

  function setPlaying(value) {
    playing = value;
    playButton.classList.toggle('playing', value);
    playButton.setAttribute('aria-pressed', String(value));
    playButton.setAttribute('aria-label', value ? 'Pause the demo' : 'Play the demo');
    wake();
  }

  function pause() {
    request++;
    phase = position();
    stopVoice(0.08);
    setPlaying(false);
  }

  function describe(key) { note.textContent = `${translate(CLIPS[key].label)}. ${translate(CLIPS[key].note)}.`; }

  function play(key) {
    start(key).then(() => describe(key)).catch(() => { note.textContent = 'The demo could not be loaded. Check your connection, or go straight to the editor.'; if (!voice) setPlaying(false); });
  }

  playButton.addEventListener('click', () => { if (playing) pause(); else play(current); });
  const tabButtons = [...tabs.querySelectorAll('[role="tab"]')];
  function choose(button) {
    if (!button || button.dataset.key === current) return;
    tabButtons.forEach((other) => { other.setAttribute('aria-selected', String(other === button)); other.tabIndex = other === button ? 0 : -1; });
    tabs.style.setProperty('--tab', String(tabButtons.indexOf(button)));
    current = button.dataset.key;
    paint(CLIPS[current].colors);
    describe(current);
    wake();
    if (playing) play(current);
  }
  tabButtons.forEach((button, index) => { button.tabIndex = index ? -1 : 0; });
  tabs.addEventListener('click', (event) => choose(event.target.closest('[role="tab"]')));
  tabs.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const at = tabButtons.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabButtons.length - 1 : step && at >= 0 ? (at + step + tabButtons.length) % tabButtons.length : -1;
    if (next < 0) return;
    event.preventDefault();
    tabButtons[next].focus();
    choose(tabButtons[next]);
  });
  window.addEventListener('pagehide', () => { if (playing) pause(); });
  window.addEventListener('resize', wake);

  // ---------------- Preset wall ----------------
  const wall = document.querySelector('.wall');
  const presetNote = document.getElementById('presetNote');
  const defaultNote = 'Pick one and the editor opens with it already on.';
  const preview = (event) => {
    const link = event.target.closest && event.target.closest('a[data-colors]');
    if (!link) return;
    paint(link.dataset.colors.split(','));
    presetNote.textContent = `${link.textContent}. ${translate(link.dataset.note)}.`;
    wake();
  };
  const restore = () => { paint(CLIPS[current].colors); presetNote.textContent = defaultNote; wake(); };
  wall.addEventListener('pointerover', preview);
  wall.addEventListener('focusin', preview);
  wall.addEventListener('pointerleave', restore);
  wall.addEventListener('focusout', (event) => { if (!wall.contains(event.relatedTarget)) restore(); });

  // ---------------- Scenes run only while they are on screen ----------------
  if ('IntersectionObserver' in window) {
    const watcher = new IntersectionObserver((entries) => entries.forEach((entry) => entry.target.classList.toggle('live', entry.isIntersecting)), { rootMargin: '-8% 0px' });
    document.querySelectorAll('.scene').forEach((scene) => watcher.observe(scene));
    new IntersectionObserver((entries) => { visible = entries[0].isIntersecting; if (visible) wake(); }).observe(canvas);
  } else {
    document.querySelectorAll('.scene').forEach((scene) => scene.classList.add('live'));
  }

  wake();
})();

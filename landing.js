'use strict';

(function () {
  // The demo clips are one original loop rendered through the studio's own
  // export graph with each factory preset. Every file has 0.25 s of lead-in, so
  // the loop points never touch the encoder's padding.
  const LEAD = 0.25;
  const CLIPS = {
    'normal': { label: 'Normal', note: 'Clean reference', length: 9.6, colors: ['#8b5cf6', '#22d3ee'], peaks: [87, 54, 62, 41, 41, 34, 32, 23, 16, 26, 41, 40, 39, 66, 79, 56, 41, 34, 20, 90, 35, 64, 38, 43, 35, 20, 30, 40, 37, 33, 76, 82, 55, 44, 38, 33, 32, 23, 17, 26, 39, 39, 39, 79, 77, 55, 41, 34, 20, 88, 65, 53, 47, 41, 35, 20, 31, 41, 37, 33, 81, 66, 55, 41, 40, 34, 30, 24, 21, 27, 41, 37, 34, 80, 78, 57, 41, 35, 19, 81, 64, 46, 44, 36, 33, 23, 32, 41, 37, 33, 93, 74, 56, 44, 37, 32, 30, 23, 17, 26, 40, 38, 33, 77, 75, 52, 38, 31, 19, 99, 67, 52, 43, 36, 32, 19, 34, 43, 38, 34] },
    'slowedreverb': { label: 'Slowed + Reverb', note: 'Natural slow spacious mix', length: 11.16279, colors: ['#8b5cf6', '#38bdf8'], peaks: [87, 52, 73, 46, 54, 49, 46, 29, 17, 37, 56, 53, 49, 71, 88, 62, 46, 41, 27, 88, 46, 72, 42, 54, 49, 26, 39, 49, 50, 47, 81, 81, 58, 51, 46, 39, 37, 24, 17, 35, 52, 48, 45, 80, 78, 61, 50, 42, 27, 93, 72, 56, 52, 45, 40, 20, 37, 51, 48, 43, 81, 72, 61, 54, 54, 48, 43, 27, 20, 36, 56, 57, 48, 82, 81, 66, 50, 43, 25, 81, 71, 54, 58, 48, 46, 25, 39, 49, 48, 44, 92, 78, 62, 53, 45, 42, 39, 23, 17, 33, 50, 47, 40, 80, 82, 59, 42, 35, 26, 99, 73, 58, 52, 45, 41, 21, 36, 41, 37, 32] },
    'clubbathroom': { label: 'Club Bathroom', note: 'Club bass through the door, tiled room', length: 9.6, colors: ['#06b6d4', '#f43f5e'], peaks: [67, 70, 75, 65, 62, 46, 45, 33, 8, 28, 65, 66, 52, 44, 94, 79, 36, 33, 11, 92, 49, 82, 62, 58, 48, 26, 26, 28, 27, 23, 53, 99, 73, 39, 33, 32, 30, 17, 10, 19, 31, 29, 27, 48, 90, 72, 28, 21, 9, 76, 94, 60, 34, 34, 31, 16, 19, 24, 19, 16, 58, 77, 81, 39, 37, 25, 28, 14, 12, 24, 51, 41, 33, 53, 93, 74, 32, 20, 11, 64, 92, 61, 36, 35, 26, 17, 22, 34, 27, 29, 74, 95, 71, 35, 30, 26, 20, 13, 8, 21, 38, 28, 28, 51, 91, 72, 29, 21, 9, 83, 95, 59, 30, 29, 23, 12, 14, 13, 9, 7] },
    'nightcore': { label: 'Nightcore', note: 'Fast, bright and controlled', length: 7.38462, colors: ['#ff56c7', '#22d3ee'], peaks: [69, 87, 47, 51, 36, 38, 29, 29, 41, 22, 38, 24, 43, 50, 96, 66, 64, 52, 40, 74, 74, 41, 49, 52, 40, 29, 23, 50, 45, 43, 68, 86, 56, 48, 47, 36, 38, 31, 42, 22, 36, 41, 44, 62, 97, 61, 56, 52, 32, 79, 74, 54, 47, 58, 42, 36, 21, 45, 45, 33, 66, 75, 63, 55, 50, 44, 41, 32, 43, 22, 48, 51, 49, 55, 96, 59, 40, 42, 27, 77, 61, 58, 53, 57, 44, 40, 26, 51, 46, 44, 65, 99, 60, 51, 48, 39, 39, 31, 43, 21, 47, 48, 46, 57, 95, 46, 45, 29, 27, 88, 77, 57, 51, 54, 41, 36, 23, 69, 61, 64] },
    '8daudio': { label: '8D Orbit', note: 'Wide moving panorama', length: 9.6, colors: ['#06b6d4', '#8b5cf6'], peaks: [90, 56, 60, 43, 35, 34, 19, 18, 14, 19, 40, 39, 39, 61, 83, 62, 45, 38, 22, 79, 27, 48, 32, 34, 30, 16, 27, 39, 39, 37, 75, 81, 60, 42, 43, 31, 27, 19, 14, 19, 31, 34, 35, 75, 83, 63, 45, 33, 21, 75, 54, 42, 35, 37, 29, 18, 27, 35, 35, 33, 83, 67, 62, 39, 40, 29, 23, 18, 15, 19, 30, 33, 32, 76, 81, 63, 43, 41, 22, 67, 50, 35, 32, 31, 22, 17, 28, 39, 37, 35, 99, 83, 62, 48, 33, 26, 23, 18, 14, 23, 37, 36, 33, 77, 81, 59, 38, 35, 22, 81, 54, 40, 32, 25, 22, 17, 29, 38, 36, 32] },
  };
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
    if (!window.LiquidGlass) return;
    document.querySelectorAll('[data-glass-tint]').forEach((element) => {
      try { window.LiquidGlass.apply(element, { tint: colors[0] }); } catch (error) {}
    });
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
      buffers[key] = fetch(`demo/${key}.mp3`)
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

  function describe(key) { note.textContent = `${CLIPS[key].label}. ${CLIPS[key].note}.`; }

  function play(key) {
    start(key).then(() => describe(key)).catch(() => { note.textContent = 'The demo could not be loaded. Check your connection, or go straight to the studio.'; if (!voice) setPlaying(false); });
  }

  playButton.addEventListener('click', () => { if (playing) pause(); else play(current); });
  tabs.addEventListener('lg:change', (event) => {
    const button = tabs.querySelectorAll('[role="tab"]')[event.detail.index];
    if (!button || button.dataset.key === current) return;
    current = button.dataset.key;
    paint(CLIPS[current].colors);
    describe(current);
    wake();
    if (playing) play(current);
  });
  window.addEventListener('pagehide', () => { if (playing) pause(); });
  window.addEventListener('resize', wake);

  // ---------------- Preset wall ----------------
  const wall = document.querySelector('.wall');
  const presetNote = document.getElementById('presetNote');
  const defaultNote = presetNote.textContent;
  const preview = (event) => {
    const link = event.target.closest && event.target.closest('a[data-colors]');
    if (!link) return;
    paint(link.dataset.colors.split(','));
    presetNote.textContent = `${link.textContent}. ${link.dataset.note}.`;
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

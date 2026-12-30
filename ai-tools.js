'use strict';

// AI panel: split a song into vocals, drums, bass and the rest, and clean up
// voice recordings. The heavy work happens in ai-worker.js, on this device.
// Pure helpers are exported for the tests; the panel starts with init(host).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorAI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const PARTS = ['vocals', 'drums', 'bass', 'other'];
  const LABELS = { vocals: 'Vocals', drums: 'Drums', bass: 'Bass', other: 'Everything else' };
  const MIXES = {
    all: { vocals: 1, drums: 1, bass: 1, other: 1 },
    karaoke: { vocals: 0, drums: 1, bass: 1, other: 1 },
    acapella: { vocals: 1, drums: 0, bass: 0, other: 0 },
    drumless: { vocals: 1, drums: 0, bass: 1, other: 1 },
  };
  const MAX_SECONDS = 600;
  const WORKER_URL = typeof document !== 'undefined' && document.currentScript ? new URL('ai-worker.js?v=1', document.currentScript.src).href : 'ai-worker.js';

  // Parts are kept as 16-bit with 6 dB of headroom: half the memory of floats.
  function pack(channel) {
    const packed = new Int16Array(channel.length);
    for (let i = 0; i < channel.length; i++) packed[i] = Math.max(-32768, Math.min(32767, Math.round(channel[i] * 16384)));
    return packed;
  }

  // 'other' is not stored. It is the song minus the other three, so with every
  // part at 100% the mix is the original, sample for sample.
  function mixStems(source, stems, gains) {
    const rest = gains.other;
    const parts = ['vocals', 'drums', 'bass'].map((name) => ({ channels: stems[name], gain: (gains[name] - rest) / 16384 })).filter((part) => part.gain !== 0);
    return {
      sampleRate: source.sampleRate,
      channels: source.channels.map((channel, index) => {
        const mixed = new Float32Array(channel.length);
        for (let i = 0; i < mixed.length; i++) mixed[i] = channel[i] * rest;
        parts.forEach(({ channels, gain }) => { const part = channels[index]; for (let i = 0; i < mixed.length; i++) mixed[i] += part[i] * gain; });
        return mixed;
      }),
    };
  }

  function effectiveGains(rows) {
    const solo = PARTS.some((name) => rows[name].solo);
    const gains = {};
    PARTS.forEach((name) => { const row = rows[name]; gains[name] = (solo ? row.solo : !row.muted) ? row.level : 0; });
    return gains;
  }

  const freshRows = () => Object.fromEntries(PARTS.map((name) => [name, { level: 1, muted: false, solo: false }]));
  const copyRows = (rows) => Object.fromEntries(PARTS.map((name) => [name, { ...rows[name] }]));

  function formatWait(seconds) {
    if (seconds < 60) return `about ${Math.max(5, Math.ceil(seconds / 5) * 5)} seconds left`;
    const minutes = Math.ceil(seconds / 60);
    return `about ${minutes} minute${minutes === 1 ? '' : 's'} left`;
  }

  async function resample(channels, from, to, length) {
    if (from === to) return channels;
    const context = new OfflineAudioContext(channels.length, length || Math.ceil(channels[0].length * to / from), to);
    const buffer = context.createBuffer(channels.length, channels[0].length, from);
    channels.forEach((channel, index) => buffer.copyToChannel(channel, index));
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
    const rendered = await context.startRendering();
    return channels.map((_, index) => rendered.getChannelData(index));
  }

  function init(host) {
    const $ = (id) => document.getElementById(id);
    let worker = null;
    let split = null; // { id, source, stems }
    let rows = freshRows();
    let mixTimer = 0;
    let nextId = 1;
    let cancel = null;

    function setProgress(text, percent) {
      $('aiProgress').hidden = !text;
      $('aiStatus').textContent = text || '';
      const bar = $('aiBar');
      if (Number.isFinite(percent)) bar.value = percent; else bar.removeAttribute('value');
    }

    function run(message, transfer, onProgress) {
      return new Promise((resolve, reject) => {
        const finish = (settle, value) => { if (worker) worker.terminate(); worker = null; cancel = null; settle(value); };
        worker = new Worker(WORKER_URL);
        cancel = () => finish(reject, Object.assign(new Error('Stopped.'), { cancelled: true }));
        worker.addEventListener('message', ({ data }) => {
          if (data.type === 'progress') onProgress(data);
          else if (data.type === 'error') finish(reject, new Error(data.message));
          else finish(resolve, data);
        });
        worker.addEventListener('error', () => finish(reject, new Error('The AI could not start in this browser.')));
        worker.postMessage(message, transfer);
      });
    }

    async function withBusy(job) {
      if (!host.begin()) return;
      $('splitBtn').disabled = $('denoiseBtn').disabled = true;
      let done = '';
      try { done = await job(); } catch (error) {
        host.end();
        if (!error.cancelled) host.message(error.message || 'The AI could not finish.', 'error', 0);
        done = '';
      } finally {
        host.end();
        setProgress('');
        $('splitBtn').disabled = $('denoiseBtn').disabled = false;
        refresh();
        checkModel();
      }
      if (done) host.message(done, 'success', 5000);
    }

    function splitSong() {
      return withBusy(async () => {
        const source = host.data();
        const length = source.channels[0].length;
        if (length / source.sampleRate > MAX_SECONDS) throw new Error('Splitting works with up to 10 minutes. Trim the track first.');
        setProgress('Getting the song ready...');
        const at44 = await resample(source.channels.map((channel) => channel.slice()), source.sampleRate, 44100);
        const left = at44[0].slice();
        const right = (at44[1] || at44[0]).slice();
        const result = await run({ type: 'split', left, right }, [left.buffer, right.buffer], (progress) => {
          if (progress.stage === 'download') setProgress(`Downloading the AI model, only this once: ${Math.round(progress.loaded / 1e6)} of ${Math.round(progress.total / 1e6)} MB`, progress.loaded / progress.total * 100);
          else if (progress.stage === 'loading') setProgress('Starting the AI...');
          else {
            const left = progress.count - progress.done;
            const slow = progress.backend === 'wasm' ? ' No graphics acceleration here, so this is slow.' : '';
            setProgress(progress.done ? left ? `Splitting the song, ${formatWait(left * progress.seconds)}.${slow}` : 'Finishing...' : `Listening to the song.${slow}`, progress.done / progress.count * 100);
          }
        });
        const stems = {};
        for (const name of Object.keys(result.stems)) {
          let channels = result.stems[name];
          if (source.channels.length === 1) channels = [channels[0].map((value, i) => (value + channels[1][i]) / 2)];
          channels = await resample(channels, 44100, source.sampleRate, length);
          stems[name] = channels.map(pack);
        }
        split = { id: nextId++, source, stems };
        rows = freshRows();
        source.stemMix = { id: split.id, rows: copyRows(rows), touched: false };
        return 'Song split. Mute, solo or change each part.';
      });
    }

    function cleanVoice() {
      return withBusy(async () => {
        const source = host.data();
        const length = source.channels[0].length;
        setProgress('Getting the recording ready...');
        const at48 = (await resample(source.channels.map((channel) => channel.slice()), source.sampleRate, 48000)).map((channel) => channel.slice());
        const result = await run({ type: 'denoise', channels: at48 }, at48.map((channel) => channel.buffer), (progress) => setProgress('Removing noise...', progress.done / progress.count * 100));
        const cleaned = await resample(result.channels, 48000, source.sampleRate, length);
        const amount = Number($('denoiseAmount').value) / 100;
        host.end();
        host.edit('Remove noise', {
          sampleRate: source.sampleRate,
          channels: source.channels.map((channel, index) => { const wet = cleaned[index]; return channel.map((value, i) => value + ((wet[i] || 0) - value) * amount); }),
        });
        return '';
      });
    }

    const live = () => { const data = host.data(); return Boolean(split && data && data.stemMix && data.stemMix.id === split.id); };

    function applyMix() {
      clearTimeout(mixTimer);
      if (!live()) return;
      if (host.busy()) { mixTimer = setTimeout(applyMix, 300); return; }
      host.replace(mixStems(split.source, split.stems, effectiveGains(rows)), !host.data().stemMix.touched, { id: split.id, rows: copyRows(rows), touched: true });
    }

    function change(delay) {
      renderRows();
      clearTimeout(mixTimer);
      mixTimer = setTimeout(applyMix, delay);
    }

    function renderRows() {
      const gains = effectiveGains(rows);
      PARTS.forEach((name) => {
        const row = document.querySelector(`.stem-row[data-stem="${name}"]`);
        row.classList.toggle('silent', gains[name] === 0);
        row.querySelector('.stem-mute').setAttribute('aria-pressed', String(rows[name].muted));
        row.querySelector('.stem-solo').setAttribute('aria-pressed', String(rows[name].solo));
        row.querySelector('output').textContent = `${Math.round(rows[name].level * 100)}%`;
        const input = row.querySelector('input');
        const value = String(Math.round(rows[name].level * 100));
        if (input.value !== value) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }
      });
      document.querySelectorAll('[data-stem-mix]').forEach((button) => button.setAttribute('aria-pressed', String(PARTS.every((name) => gains[name] === MIXES[button.dataset.stemMix][name]))));
    }

    // Called whenever the audio changes: after an undo the faders go back too.
    function refresh() {
      const data = host.data();
      const active = live();
      if (active) rows = copyRows(data.stemMix.rows);
      $('stemMixer').hidden = !active;
      $('splitIntro').hidden = active;
      $('splitStale').hidden = active || !split;
      if (active) renderRows();
    }

    function load() { split = null; rows = freshRows(); clearTimeout(mixTimer); if (cancel) cancel(); refresh(); }

    async function checkModel() {
      let saved = false;
      try { saved = await caches.has('audio-editor-ai-v1') && (await (await caches.open('audio-editor-ai-v1')).keys()).length > 0; } catch (error) {}
      $('modelNote').textContent = saved ? 'The AI model is saved on this device.' : 'The first time, it downloads an AI model of about 172 MB. After that it is saved on this device.';
      $('modelRemoveBtn').hidden = !saved;
    }

    function saveStem(name) {
      if (!live() || host.busy()) return;
      const only = Object.fromEntries(PARTS.map((part) => [part, part === name ? 1 : 0]));
      host.download(mixStems(split.source, split.stems, only), LABELS[name].toLowerCase());
    }

    $('splitBtn').addEventListener('click', splitSong);
    $('denoiseBtn').addEventListener('click', cleanVoice);
    $('aiCancelBtn').addEventListener('click', () => { if (cancel) cancel(); });
    $('modelRemoveBtn').addEventListener('click', async () => { try { await caches.delete('audio-editor-ai-v1'); } catch (error) {} checkModel(); });
    $('denoiseAmount').addEventListener('input', () => { $('denoiseAmountValue').textContent = `${$('denoiseAmount').value}%`; });
    document.querySelectorAll('[data-stem-mix]').forEach((button) => button.addEventListener('click', () => {
      rows = freshRows();
      PARTS.forEach((name) => { rows[name].muted = MIXES[button.dataset.stemMix][name] === 0; });
      change(0);
    }));
    document.querySelectorAll('.stem-row').forEach((row) => {
      const name = row.dataset.stem;
      row.querySelector('input').addEventListener('input', (event) => { if (!event.isTrusted) return; rows[name].level = Number(event.target.value) / 100; change(140); });
      row.querySelector('.stem-mute').addEventListener('click', () => { rows[name].muted = !rows[name].muted; change(0); });
      row.querySelector('.stem-solo').addEventListener('click', () => { rows[name].solo = !rows[name].solo; change(0); });
      row.querySelector('.stem-save').addEventListener('click', () => saveStem(name));
    });
    checkModel();
    refresh();
    return { refresh, load };
  }

  return { PARTS, MIXES, pack, mixStems, effectiveGains, freshRows, formatWait, init };
});

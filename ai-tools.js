'use strict';

// AI panel: split a song into parts, clean up voice recordings, and choose the
// model for each. The heavy work happens in ai-worker.js, on this device.
// Pure helpers are exported for the tests; the panel starts with init(host).
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./ai-models.js') : root.AudioEditorModels);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorAI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Models) {
  const PARTS = ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'];
  const LABELS = { vocals: 'Vocals', drums: 'Drums', bass: 'Bass', guitar: 'Guitar', piano: 'Piano', other: 'Everything else' };
  const MIXES = {
    all: () => 1,
    karaoke: (name) => (name === 'vocals' ? 0 : 1),
    acapella: (name) => (name === 'vocals' ? 1 : 0),
    drumless: (name) => (name === 'drums' ? 0 : 1),
  };
  const CHOICE_KEY = 'audio-editor-ai-choice';
  const MEASURED_KEY = 'audio-editor-ai-measured';
  const CACHE = 'audio-editor-ai-v1';
  const RESAMPLE_URL = typeof document !== 'undefined' && document.currentScript ? new URL('resample-worker.js?v=1', document.currentScript.src).href : 'resample-worker.js';
  const WORKER_URL = typeof document !== 'undefined' && document.currentScript ? new URL('ai-worker.js?v=14', document.currentScript.src).href : 'ai-worker.js';
  const WARNING = 'This AI model requires significant computational resources. On lower-end computers and mobile devices, processing may cause severe performance degradation, freezing, browser crashes, or system instability. Make sure your device meets the recommended hardware requirements before proceeding.';

  // Parts are kept as 16-bit with 6 dB of headroom: half the memory of floats.
  function pack(channel) {
    const packed = new Int16Array(channel.length);
    for (let i = 0; i < channel.length; i++) packed[i] = Math.max(-32768, Math.min(32767, Math.round(channel[i] * 16384)));
    return packed;
  }

  function unpack(packed) {
    const channel = new Float32Array(packed.length);
    for (let i = 0; i < packed.length; i++) channel[i] = packed[i] / 16384;
    return channel;
  }

  // 'other' is not stored. It is the song minus the other parts, so with every
  // part at 100% the mix is the original, sample for sample.
  function mixStems(source, stems, gains) {
    const rest = gains.other;
    const parts = Object.keys(stems).map((name) => ({ channels: stems[name], gain: (gains[name] - rest) / 16384 })).filter((part) => part.gain !== 0);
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

  function effectiveGains(rows, parts) {
    const names = parts || PARTS;
    const solo = names.some((name) => rows[name].solo);
    const gains = {};
    names.forEach((name) => { const row = rows[name]; gains[name] = (solo ? row.solo : !row.muted) ? row.level : 0; });
    return gains;
  }

  const freshRows = () => Object.fromEntries(PARTS.map((name) => [name, { level: 1, muted: false, solo: false }]));
  const copyRows = (rows) => Object.fromEntries(PARTS.map((name) => [name, { ...rows[name] }]));

  function formatWait(seconds) {
    if (seconds < 60) return `about ${Math.max(5, Math.ceil(seconds / 5) * 5)} seconds left`;
    const minutes = Math.ceil(seconds / 60);
    return minutes === 1 ? 'about 1 minute left' : `about ${minutes} minutes left`;
  }

  const formatBytes = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

  function read(key) { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (error) { return {}; } }
  function write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) {} }

  async function resample(channels, from, to, length) {
    if (from === to) return channels;
    const size = length || Math.ceil(channels[0].length * to / from);
    try {
      return await new Promise((resolve, reject) => {
        const worker = new Worker(RESAMPLE_URL);
        worker.onmessage = ({ data }) => { worker.terminate(); resolve(data); };
        worker.onerror = (error) => { worker.terminate(); reject(error); };
        const copies = channels.map((channel) => channel.slice());
        worker.postMessage({ channels: copies, ratio: to / from, length: size }, copies.map((copy) => copy.buffer));
      });
    } catch (error) { /* the browser's own way still works */ }
    const context = new OfflineAudioContext(channels.length, size, to);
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
    const Device = window.AudioEditorDevice;
    const { MODELS } = Models;
    let worker = null;
    let split = null; // { id, source, stems, parts }
    let rows = freshRows();
    let mixTimer = 0;
    let nextId = 1;
    let cancel = null;
    let gpu = null;
    let saved = new Set(); // models already on this device
    const accepted = new Set(); // models whose warning was accepted in this visit

    // ---------------- Which model ----------------
    const device = () => ({ ...Device.profile, crashed: Device.crashed, gpu });
    const isSaved = (model) => model.files.length > 0 && model.files.every((file) => saved.has(file.url));

    function chosen(task) {
      const model = MODELS[read(CHOICE_KEY)[task]];
      return model && model.task === task ? model : Models.recommend(task, device());
    }

    function warn(model) {
      if (!Models.needsWarning(model, device()) || accepted.has(model.id)) return Promise.resolve(true);
      const better = Models.recommend(model.task, device());
      return host.confirm({
        title: 'Performance Warning',
        text: WARNING,
        detail: better.id === model.id ? '' : `Recommended for this device: ${better.name}.`,
        confirm: 'Use this model',
      }).then((yes) => { if (yes) accepted.add(model.id); return yes; });
    }

    const FITS = { recommended: 'Recommended for this device', ok: 'Runs well on this device', heavy: 'Heavy for this device', blocked: 'Needs a graphics card with WebGPU' };
    const RUNS = { unused: 'Processor (CPU). No graphics card needed.', optional: 'Graphics card (GPU) or processor (CPU)', required: 'Graphics card (GPU) only' };

    function lastRun(model) {
      const run = read(MEASURED_KEY)[model.id];
      if (!run) return '';
      const seconds = Math.max(1, Math.round(run.ratio * 60));
      const time = seconds < 90 ? `${seconds} seconds` : `${Math.round(seconds / 60)} minutes`;
      return `Last time on this device: ${time} per minute of audio, ${formatBytes(run.peak)} of memory.`;
    }

    function describeLines() {
      [['split', 'splitModel'], ['denoise', 'denoiseModel']].forEach(([task, prefix]) => {
        const model = chosen(task);
        $(`${prefix}Name`).textContent = model.name;
        $(`${prefix}Level`).textContent = model.level;
        $(`${prefix}Note`).textContent = !model.files.length ? 'Nothing to download.' : isSaved(model) ? 'Saved on this device.' : `Downloads ${formatBytes(model.bytes)} the first time.`;
      });
    }

    async function checkSaved() {
      saved = new Set();
      try { if (await caches.has(CACHE)) (await (await caches.open(CACHE)).keys()).forEach((request) => saved.add(request.url)); } catch (error) {}
      describeLines();
    }

    async function checkGpu() { gpu = await Device.gpu(); describeLines(); }

    function row(list, name, value) {
      if (!value) return;
      const title = document.createElement('dt'); title.textContent = name;
      const text = document.createElement('dd'); text.textContent = value;
      list.append(title, text);
    }

    function renderModels(task) {
      const current = chosen(task);
      const info = device();
      const facts = [info.mobile ? 'Phone or tablet' : 'Computer', info.memory ? info.memory >= 8 ? '8 GB of memory or more' : `${info.memory} GB of memory` : '', info.cores ? `${info.cores} processor threads` : '', Device.softwareGraphics ? '' : Device.graphics()].filter(Boolean);
      $('modelDevice').replaceChildren(...facts.map((fact) => { const item = document.createElement('li'); item.textContent = fact; return item; }));
      const card = Device.graphics();
      $('modelGpu').textContent = gpu ? 'The AI can use the graphics card.' : Device.softwareGraphics ? 'Graphics acceleration is off in this browser. Turn it on in the browser settings to make the AI faster.' : card ? 'This browser does not let the AI use the graphics card. A recent Chrome or Edge does.' : 'The AI will use the processor: this browser offers no graphics card.';
      $('modelDialogTitle').textContent = { split: 'AI model for splitting songs', denoise: 'AI model for removing noise', transcribe: 'AI model for transcribing', notes: 'AI model for finding notes', speak: 'AI model for reading text aloud', room: 'AI model for removing echo', highs: 'AI model for rebuilding highs' }[task];
      const missing = Models.LEVELS.filter((level) => !Models.forTask(task).some((model) => model.level === level));
      $('modelMissing').hidden = task !== 'denoise' || !missing.length;
      $('modelList').replaceChildren(...Models.forTask(task).map((model) => {
        const fit = Models.fit(model, info);
        const card = document.createElement('label'); card.className = 'model-card'; card.dataset.fit = fit;
        const input = document.createElement('input'); input.type = 'radio'; input.name = 'aiModel'; input.value = model.id; input.checked = model.id === current.id; input.disabled = fit === 'blocked';
        input.setAttribute('aria-labelledby', `model-${model.id}`);
        const head = document.createElement('span'); head.className = 'model-head'; head.id = `model-${model.id}`;
        const name = document.createElement('strong'); name.textContent = model.name; name.translate = false;
        const level = document.createElement('small'); level.textContent = model.level;
        const badge = document.createElement('em'); badge.textContent = FITS[fit];
        head.append(name, level, badge);
        const summary = document.createElement('span'); summary.className = 'model-summary'; summary.textContent = model.strengths;
        const list = document.createElement('dl');
        row(list, 'Quality', model.quality);
        row(list, 'Speed', model.speed);
        row(list, 'Memory (RAM)', model.ram);
        row(list, 'Graphics memory (VRAM)', model.vram);
        row(list, 'Recommended hardware', model.hardware);
        row(list, 'Runs on', RUNS[model.gpu]);
        row(list, 'Limits', model.limits);
        row(list, 'Where it runs', 'On this device. Your audio is never uploaded.');
        row(list, 'Download', !model.files.length ? 'Nothing to download.' : isSaved(model) ? `${formatBytes(model.bytes)}, saved on this device` : `${formatBytes(model.bytes)}, only the first time`);
        row(list, 'Made by', model.author);
        row(list, 'Licence', model.licence);
        row(list, 'Version', version(model));
        row(list, 'Measured', lastRun(model));
        const more = document.createElement('details'); more.open = input.checked;
        const label = document.createElement('summary'); label.textContent = 'Details';
        more.append(label, list);
        card.append(input, head, summary, more);
        if (isSaved(model)) {
          const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'text-btn'; remove.textContent = 'Delete this download';
          remove.addEventListener('click', async (event) => {
            event.preventDefault();
            try { const cache = await caches.open(CACHE); for (const file of filesOf(model)) await cache.delete(file.url); } catch (error) {}
            await checkSaved(); renderModels(task);
          });
          more.append(remove);
        }
        input.addEventListener('change', async () => {
          if (!(await warn(model))) { renderModels(task); $('modelList').querySelector('input:checked').focus(); return; }
          more.open = true;
          write(CHOICE_KEY, { ...read(CHOICE_KEY), [task]: model.id });
          describeLines();
        });
        return card;
      }));
    }

    // The exact revision in use, from the pinned address.
    function version(model) { const url = model.files[0] && model.files[0].url; const found = url && (/resolve\/([0-9a-f]{7})/.exec(url) || /@([\d.]+)\//.exec(url)); return found ? found[1] : 'Comes with the editor'; }
    // Everything a model may have left on the device.
    const filesOf = (model) => [...model.files.filter((file) => !file.data || !Object.values(MODELS).some((other) => other !== model && other.files.includes(file) && isSaved(other))), ...Object.values(model.voices || {}).map((item) => item.file), ...(model.dictionary ? [model.dictionary] : [])];

    // Resolves when the dialog is closed.
    async function chooseModel(task) {
      await Promise.all([checkGpu(), checkSaved()]);
      openTask = task;
      renderModels(task);
      $('modelDialog').showModal();
      await new Promise((resolve) => $('modelDialog').addEventListener('close', resolve, { once: true }));
    }

    // ---------------- Running ----------------
    function setProgress(text, percent, resources) {
      $('aiProgress').hidden = !text;
      $('aiStatus').textContent = text || '';
      $('aiResources').textContent = resources || '';
      const bar = $('aiBar');
      if (Number.isFinite(percent)) bar.value = percent; else bar.removeAttribute('value');
    }

    function resources(progress) {
      const place = progress.backend === 'webgpu' ? 'Running on the graphics card' : 'Running on the processor';
      return progress.memory ? `${place}. Memory in use by the AI: ${formatBytes(progress.memory)}.` : '';
    }

    // `show` writes the progress somewhere else than this panel (the studio).
    function run(message, transfer, onProgress, show) {
      const write = show || setProgress;
      return new Promise((resolve, reject) => {
        const finish = (settle, value) => { if (worker) worker.terminate(); worker = null; cancel = null; settle(value); };
        worker = new Worker(WORKER_URL);
        cancel = () => finish(reject, Object.assign(new Error('Stopped.'), { cancelled: true }));
        worker.addEventListener('message', ({ data }) => {
          if (data.type === 'progress') {
            if (data.stage === 'download') write(`Downloading the AI model, only this once: ${Math.round(data.loaded / 1e6)} of ${Math.round(data.total / 1e6)} MB`, data.loaded / data.total * 100);
            else if (data.stage === 'loading') write('Starting the AI...');
            else onProgress(data);
          } else if (data.type === 'error') { if (data.detail) Device.logError(`AI: ${data.detail}`); finish(reject, new Error(data.message)); }
          else finish(resolve, data);
        });
        worker.addEventListener('error', () => finish(reject, new Error('The AI could not start in this browser.')));
        worker.postMessage(message, transfer);
      });
    }

    function remember(model, result, seconds) {
      write(MEASURED_KEY, { ...read(MEASURED_KEY), [model.id]: { ratio: result.seconds / seconds, peak: result.peak, backend: result.backend } });
    }

    async function withModel(task, job) {
      if (host.busy() || !host.data()) { host.begin(); return; } // says what is missing
      await checkGpu();
      const model = chosen(task);
      if (Models.fit(model, device()) === 'blocked') return host.message('This AI model needs a graphics card that the browser can use (WebGPU).', 'error', 0);
      const data = host.data();
      const seconds = data.channels[0].length / data.sampleRate;
      const limit = task === 'split' ? Device.budgets.aiSeconds * (model.parts.length > 4 && Device.profile.tier === 'low' ? 0.5 : 1) : Device.budgets.aiSeconds * 6;
      if (seconds > limit) return host.message(`On this device this AI model works with up to ${Math.floor(limit / 60)} minutes. Trim the track first.`, 'error', 0);
      if (!(await warn(model))) return;
      await host.save(); // if the page dies, the project is already safe
      if (!host.begin()) return;
      $('splitBtn').disabled = $('denoiseBtn').disabled = true;
      let done = '';
      try { done = await job(model, seconds); } catch (error) {
        host.end();
        if (!error.cancelled) {
          const lighter = /memory|stopped on this device/i.test(error.message) ? Models.lighter(model) : null;
          host.message(`${error.message || 'The AI could not finish.'}${lighter ? ` Try ${lighter.name}, which is lighter.` : ''}`, 'error', 0);
        }
        done = '';
      } finally {
        host.end();
        setProgress('');
        $('splitBtn').disabled = $('denoiseBtn').disabled = false;
        refresh();
        checkSaved();
      }
      if (done) host.message(done, 'success', 5000);
    }

    // Runs a splitting model over some audio. Resolves to 16-bit parts at the
    // rate and with the channels of the source.
    async function splitAudio(source, model, show) {
      const write = show || setProgress;
      const length = source.channels[0].length;
      write('Getting the song ready...');
      let at44 = await resample(source.channels, source.sampleRate, 44100);
      const left = at44[0].slice();
      const right = (at44[1] || at44[0]).slice();
      at44 = null;
      const result = await run({ type: 'split', modelId: model.id, left, right }, [left.buffer, right.buffer], (progress) => {
        const slow = progress.backend === 'wasm' && model.gpu !== 'unused' ? ' No graphics acceleration here, so this is slow.' : '';
        const remaining = progress.count - progress.done;
        if (!progress.done) write(`Listening to the song.${slow}`, 0, resources(progress));
        else if (remaining) write(`Splitting the song, ${formatWait(remaining * progress.seconds)}.${slow}`, progress.done / progress.count * 100, resources(progress));
        else write('Finishing...', 100, resources(progress));
      }, show);
      remember(model, result, length / source.sampleRate);
      const stems = {};
      for (const name of Object.keys(result.stems)) {
        let channels = result.stems[name];
        delete result.stems[name];
        if (source.channels.length === 1) channels = [channels[0].map((value, i) => (value + channels[1][i]) >> 1)];
        if (source.sampleRate !== 44100) channels = (await resample(channels.map(unpack), 44100, source.sampleRate, length)).map(pack);
        stems[name] = channels;
      }
      return stems;
    }

    const splitSong = () => withModel('split', async (model) => {
      const source = host.data();
      const stems = await splitAudio(source, model);
      split = { id: nextId++, source, stems, parts: PARTS.filter((name) => model.parts.includes(name)) };
      rows = freshRows();
      source.stemMix = { id: split.id, rows: copyRows(rows), touched: false };
      return 'Song split. Mute, solo or change each part.';
    });

    async function cleanAudio(source, model, amount, show) {
      const write = show || setProgress;
      const length = source.channels[0].length;
      write('Getting the recording ready...');
      const at48 = (await resample(source.channels, source.sampleRate, 48000)).map((channel) => channel.slice());
      const result = await run({ type: 'denoise', modelId: model.id, channels: at48 }, at48.map((channel) => channel.buffer), (progress) => write('Removing noise...', progress.done / progress.count * 100, resources(progress)), show);
      remember(model, result, length / source.sampleRate);
      const cleaned = await resample(result.channels, 48000, source.sampleRate, length);
      return source.channels.map((channel, index) => { const wet = cleaned[index]; return channel.map((value, i) => value + ((wet[i] || 0) - value) * amount); });
    }

    const cleanVoice = () => withModel('denoise', async (model) => {
      const source = host.data();
      const channels = await cleanAudio(source, model, Number($('denoiseAmount').value) / 100);
      host.end();
      host.edit('Remove noise', { sampleRate: source.sampleRate, channels });
      return '';
    });

    // ---------------- For the studio ----------------
    // The same models, warnings and limits, on audio that is not in this editor.
    const studioJob = (task, source, ui, work) => job(task, source.channels[0].length / source.sampleRate, ui, work);
    async function job(task, seconds, ui, work) {
      await checkGpu();
      const model = chosen(task);
      if (Models.fit(model, device()) === 'blocked') throw new Error('This AI model needs a graphics card that the browser can use (WebGPU).');
      const limit = task === 'split' ? Device.budgets.aiSeconds * (model.parts.length > 4 && Device.profile.tier === 'low' ? 0.5 : 1) : Device.budgets.aiSeconds * (model.heavy >= 2 ? 1 : 6);
      if (seconds > limit) throw new Error(`On this device this AI model works with up to ${Math.floor(limit / 60)} minutes. Trim the track first.`);
      if (cancel) throw new Error('Wait for the AI to finish, or cancel it.');
      if (!(await warn(model))) return null;
      const stop = () => { if (cancel) cancel(); };
      ui.signal.addEventListener('abort', stop);
      try { return await work(model); } catch (error) {
        const lighter = !error.cancelled && /memory|stopped on this device/i.test(error.message) ? Models.lighter(model) : null;
        if (lighter) throw new Error(`${error.message} Try ${lighter.name}, which is lighter.`);
        throw error;
      } finally { ui.signal.removeEventListener('abort', stop); checkSaved(); }
    }

    const studioSplit = async (source, ui) => (await studioJob('split', source, ui, async (model) => {
      const packed = await splitAudio(source, model, ui.report);
      const stems = {};
      // 'other' is the song minus the parts, so together they are the original.
      const parts = Object.keys(packed);
      const rest = Object.fromEntries(parts.map((name) => [name, 0]));
      PARTS.filter((name) => model.parts.includes(name)).forEach((name) => { stems[name] = name === 'other' ? mixStems(source, packed, { ...rest, other: 1 }).channels : packed[name].map(unpack); });
      return { stems, labels: { ...LABELS, other: model.parts.length === 2 ? 'Instrumental' : LABELS.other } };
    })) || {};
    const studioClean = (source, amount, ui) => studioJob('denoise', source, ui, (model) => cleanAudio(source, model, amount, ui.report));

    // ---------------- For the tools in ai-lab.js ----------------
    // One run of one model: warning, limits, progress in words and cancelling.
    const WORDS = { transcribe: 'Listening to the words', notes: 'Listening to the notes', speak: 'Reading the text', room: 'Removing the echo', highs: 'Rebuilding the highs' };
    const labJob = (task, seconds, ui, message, transfer) => job(task, seconds, ui, async (model) => {
      let began = 0;
      const result = await run({ ...message, type: task, modelId: model.id }, transfer || [], (progress) => {
        const { done, count } = progress; const now = performance.now();
        if (!done) began = now;
        const slow = progress.backend === 'wasm' && model.gpu === 'optional' && model.heavy ? ' No graphics acceleration here, so this is slow.' : '';
        const left = done && done < count ? `, ${formatWait((now - began) / 1000 / done * (count - done))}` : '';
        ui.report(`${WORDS[task]}${left}.${slow}`, count ? done / count * 100 : 0, resources(progress), progress);
      }, ui.report);
      if (seconds) remember(model, result, seconds);
      return { model, ...result };
    });
    const lab = { MODELS, chosen, check: checkSaved, choose: chooseModel, job: labJob, resample, note: (model) => (!model.files.length ? 'Nothing to download.' : isSaved(model) ? 'Saved on this device.' : `Downloads ${formatBytes(model.bytes)} the first time.`), parts: () => (live() ? split.parts.map((name) => ({ id: name, label: partLabel(name), audio: () => mixStems(split.source, split.stems, Object.fromEntries(split.parts.map((part) => [part, part === name ? 1 : 0]))) })) : []) };

    // Every model in one place: what is on this device, how much room it takes,
    // downloading ahead of time and deleting.
    async function manage() {
      await Promise.all([checkGpu(), checkSaved()]);
      const dialog = $('managerDialog');
      const list = $('managerList');
      let busy = '';
      const draw = () => {
        const info = device();
        const stored = Object.values(MODELS).filter(isSaved);
        $('managerTotal').textContent = stored.length ? `${formatBytes(stored.reduce((total, model) => total + model.bytes, 0))} of AI models on this device.` : 'No AI models on this device yet.';
        $('managerClearBtn').disabled = !stored.length || Boolean(busy);
        const items = [];
        Object.entries(Models.TASKS).forEach(([task, title]) => { const head = document.createElement('h3'); head.textContent = title; items.push(head, ...Models.forTask(task).map((model) => {
          const item = document.createElement('div'); item.className = 'manager-item';
          const text = document.createElement('div');
          const name = document.createElement('strong'); name.textContent = model.name; name.translate = false;
          const level = document.createElement('small'); level.textContent = model.level;
          const what = document.createElement('p'); what.textContent = model.strengths;
          const facts = document.createElement('p'); facts.className = 'ai-note';
          facts.textContent = `${model.files.length ? `${formatBytes(model.bytes)}. ` : 'Comes with the editor. '}${FITS[Models.fit(model, info)]}.`;
          const more = document.createElement('details'); const label = document.createElement('summary'); label.textContent = 'Details';
          const facts2 = document.createElement('dl');
          row(facts2, 'Made by', model.author); row(facts2, 'Licence', model.licence); row(facts2, 'Version', version(model)); row(facts2, 'Recommended hardware', model.hardware); row(facts2, 'Memory (RAM)', model.ram); row(facts2, 'Runs on', RUNS[model.gpu]); row(facts2, 'Limits', model.limits); row(facts2, 'Measured', lastRun(model));
          more.append(label, facts2);
          if (model.heavy >= 2) { const warning = document.createElement('p'); warning.className = 'ai-note'; warning.textContent = 'Heavy: it can slow down or close the page on modest devices.'; more.append(warning); }
          text.append(name, ' ', level, what, facts, more);
          item.append(text);
          if (model.files.length) {
            const button = document.createElement('button'); button.type = 'button'; button.className = 'compact-btn'; button.dataset.model = model.id;
            button.textContent = busy === model.id ? 'Cancel' : isSaved(model) ? 'Delete' : 'Download';
            button.disabled = Boolean(busy) && busy !== model.id;
            button.setAttribute('aria-label', `${button.textContent} ${model.name}`);
            button.addEventListener('click', async () => {
              if (busy === model.id) { if (cancel) cancel(); return; }
              if (isSaved(model)) { try { const cache = await caches.open(CACHE); for (const file of filesOf(model)) await cache.delete(file.url); } catch (error) {} await checkSaved(); draw(); return; }
              if (cancel) { $('managerStatus').textContent = 'Wait for the AI to finish, or cancel it.'; return; }
              busy = model.id; draw();
              try { await run({ type: 'download', modelId: model.id }, [], () => {}, (words) => { $('managerStatus').textContent = words; }); $('managerStatus').textContent = 'Saved on this device.'; } catch (error) { $('managerStatus').textContent = error.cancelled ? '' : error.message; }
              busy = ''; await checkSaved(); draw();
            });
            item.append(button);
          }
          return item;
        })); });
        list.replaceChildren(...items);
      };
      $('managerStatus').textContent = '';
      $('managerClearBtn').onclick = async () => { try { await caches.delete(CACHE); } catch (error) {} await checkSaved(); draw(); };
      draw();
      dialog.showModal();
      await new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
      if (busy && cancel) cancel();
    }

    // ---------------- Part mixer ----------------
    const live = () => { const data = host.data(); return Boolean(split && data && data.stemMix && data.stemMix.id === split.id); };

    function applyMix() {
      clearTimeout(mixTimer);
      if (!live()) return;
      if (host.busy()) { mixTimer = setTimeout(applyMix, 300); return; }
      host.replace(mixStems(split.source, split.stems, effectiveGains(rows, split.parts)), !host.data().stemMix.touched, { id: split.id, rows: copyRows(rows), touched: true });
    }

    function change(delay) {
      renderRows();
      clearTimeout(mixTimer);
      mixTimer = setTimeout(applyMix, delay);
    }

    const rowOf = (name) => document.querySelector(`.stem-row[data-stem="${name}"]`);
    const partLabel = (name) => (name === 'other' && split && split.parts.length === 2 ? 'Instrumental' : LABELS[name]);

    // Shows the parts this split has. With two parts, the rest is the backing track.
    function layoutRows() {
      PARTS.forEach((name) => {
        const element = rowOf(name);
        element.hidden = !split.parts.includes(name);
        const label = partLabel(name);
        element.querySelector('strong').textContent = label;
        element.querySelector('input').setAttribute('aria-label', `${label} level`);
        element.querySelector('.stem-mute').setAttribute('aria-label', `Mute ${label.toLowerCase()}`);
        element.querySelector('.stem-solo').setAttribute('aria-label', `Solo ${label.toLowerCase()}`);
        element.querySelector('.stem-save').setAttribute('aria-label', `Save ${label.toLowerCase()} as WAV`);
      });
      document.querySelector('[data-stem-mix="drumless"]').hidden = !split.parts.includes('drums');
    }

    function renderRows() {
      const gains = effectiveGains(rows, split.parts);
      split.parts.forEach((name) => {
        const element = rowOf(name);
        element.classList.toggle('silent', gains[name] === 0);
        element.querySelector('.stem-mute').setAttribute('aria-pressed', String(rows[name].muted));
        element.querySelector('.stem-solo').setAttribute('aria-pressed', String(rows[name].solo));
        element.querySelector('output').textContent = `${Math.round(rows[name].level * 100)}%`;
        const input = element.querySelector('input');
        const value = String(Math.round(rows[name].level * 100));
        if (input.value !== value) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }
      });
      document.querySelectorAll('[data-stem-mix]').forEach((button) => button.setAttribute('aria-pressed', String(split.parts.every((name) => gains[name] === MIXES[button.dataset.stemMix](name)))));
    }

    // Called whenever the audio changes: after an undo the faders go back too.
    function refresh() {
      const data = host.data();
      const active = live();
      if (active) rows = copyRows(data.stemMix.rows);
      $('stemMixer').hidden = !active;
      $('splitIntro').hidden = active;
      $('splitStale').hidden = active || !split;
      if (active) { layoutRows(); renderRows(); }
    }

    function load() { split = null; rows = freshRows(); clearTimeout(mixTimer); if (cancel) cancel(); refresh(); }

    function saveStem(name) {
      if (!live() || host.busy()) return;
      const only = Object.fromEntries(split.parts.map((part) => [part, part === name ? 1 : 0]));
      host.download(mixStems(split.source, split.stems, only), partLabel(name).toLowerCase());
    }

    // Back to the whole song, to split it again, maybe with another model.
    function splitAgain() {
      if (!live() || host.busy()) return;
      clearTimeout(mixTimer);
      if (host.data().stemMix.touched) host.replace(mixStems(split.source, split.stems, effectiveGains(freshRows(), split.parts)), false, undefined);
      split = null;
      refresh();
      $('splitModelBtn').focus();
    }

    $('splitBtn').addEventListener('click', splitSong);
    $('splitAgainBtn').addEventListener('click', splitAgain);
    $('denoiseBtn').addEventListener('click', cleanVoice);
    $('splitModelBtn').addEventListener('click', () => chooseModel('split'));
    $('denoiseModelBtn').addEventListener('click', () => chooseModel('denoise'));
    $('modelDialog').addEventListener('click', (event) => { if (event.target === $('modelDialog')) $('modelDialog').close(''); });
    $('aiPanel').addEventListener('toggle', () => { if ($('aiPanel').open) checkGpu(); });
    $('aiCancelBtn').addEventListener('click', () => { if (cancel) cancel(); });
    $('denoiseAmount').addEventListener('input', () => { $('denoiseAmountValue').textContent = `${$('denoiseAmount').value}%`; });
    document.querySelectorAll('[data-stem-mix]').forEach((button) => button.addEventListener('click', () => {
      rows = freshRows();
      split.parts.forEach((name) => { rows[name].muted = MIXES[button.dataset.stemMix](name) === 0; });
      change(0);
    }));
    document.querySelectorAll('.stem-row').forEach((element) => {
      const name = element.dataset.stem;
      element.querySelector('input').addEventListener('input', (event) => { if (!event.isTrusted) return; rows[name].level = Number(event.target.value) / 100; change(140); });
      element.querySelector('.stem-mute').addEventListener('click', () => { rows[name].muted = !rows[name].muted; change(0); });
      element.querySelector('.stem-solo').addEventListener('click', () => { rows[name].solo = !rows[name].solo; change(0); });
      element.querySelector('.stem-save').addEventListener('click', () => saveStem(name));
    });
    let openTask = '';
    Device.onChange(() => { describeLines(); if ($('modelDialog').open) renderModels(openTask); });
    describeLines();
    checkSaved();
    refresh();
    return {
      refresh,
      load,
      lab,
      studio: { split: studioSplit, clean: studioClean, choose: chooseModel, manage, chosen, lab },
      report: () => Object.values(MODELS).map((model) => ({ name: model.name, saved: isSaved(model), bytes: model.bytes })),
      // After a crash during AI work the next try starts from the recommended model.
      backToRecommended() { try { localStorage.removeItem(CHOICE_KEY); } catch (error) {} describeLines(); },
    };
  }

  return { PARTS, MIXES, WARNING, pack, unpack, mixStems, effectiveGains, freshRows, formatWait, formatBytes, init };
});

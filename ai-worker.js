// Runs the AI models away from the page (see ai-models.js for the list). Audio
// only moves between the page and this worker. Model files are the one thing
// that comes from the network, once: they are checked before use and cached.
// Stopping the worker gives all of its memory back.
importScripts('ai-models.js?v=8', 'ai-dsp.js?v=4');

const { MODELS } = self.AudioEditorModels;
const Dsp = self.AudioEditorDsp;
const ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const MODEL_CACHE = 'audio-editor-ai-v1';
const PIECE = 32 * 1024 * 1024;

const post = (type, detail, transfer) => self.postMessage({ type, ...detail }, transfer || []);

// ---- Memory in use: every WebAssembly heap made from here on is counted ----
const heaps = [];
const memoryInUse = () => heaps.reduce((sum, heap) => sum + heap.buffer.byteLength, 0);
const RealMemory = WebAssembly.Memory;
WebAssembly.Memory = new Proxy(RealMemory, { construct(Target, args) { const heap = new Target(...args); heaps.push(heap); return heap; } });
const realInstantiate = WebAssembly.instantiate;
WebAssembly.instantiate = async function (...args) {
  const result = await realInstantiate.apply(WebAssembly, args);
  const { exports } = result.instance || result;
  if (exports && exports.memory instanceof RealMemory && !heaps.includes(exports.memory)) heaps.push(exports.memory);
  return result;
};

// ---- Model files ----
async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, '0')).join('');
}

async function openCache() {
  try { return await caches.open(MODEL_CACHE); } catch (error) { return null; }
}

async function loadFile(file, before, total) {
  const cache = await openCache();
  const saved = cache && await cache.match(file.url);
  if (saved) {
    post('progress', { stage: 'loading' });
    const bytes = new Uint8Array(await saved.arrayBuffer());
    if (bytes.length === file.bytes) return bytes;
    await cache.delete(file.url);
  }
  // Written straight into its final place, so a large model never exists twice,
  // and asked for in pieces, so a dropped connection only repeats one of them.
  const bytes = new Uint8Array(file.bytes);
  let loaded = 0;
  let reported = 0;
  let failures = 0;
  post('progress', { stage: 'download', loaded: before, total });
  while (loaded < bytes.length) {
    const start = loaded;
    // A connection that goes quiet for 25 seconds is dropped and asked for again.
    const quiet = new AbortController(); let timer = 0;
    const alive = () => { self.clearTimeout(timer); timer = self.setTimeout(() => quiet.abort(), 25000); };
    alive();
    try {
      const response = await fetch(file.url, bytes.length > PIECE ? { signal: quiet.signal, headers: { Range: `bytes=${start}-${Math.min(start + PIECE, bytes.length) - 1}` } } : { signal: quiet.signal });
      if (!response.ok) throw new Error(String(response.status));
      if (response.status !== 206) loaded = 0; // the server sent the whole file
      const reader = response.body.getReader();
      for (;;) {
        const part = await reader.read(); alive();
        if (part.done) break;
        if (loaded + part.value.length > bytes.length) throw new Error('size');
        bytes.set(part.value, loaded);
        loaded += part.value.length;
        if (Math.abs(loaded - reported) > 1e6) { reported = loaded; post('progress', { stage: 'download', loaded: before + loaded, total }); }
      }
      if (loaded <= start && start) throw new Error('empty');
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures > 5 || error.message === '404') throw new Error(loaded ? 'The AI model download was interrupted. Try again.' : 'The AI model could not be downloaded. Check your connection and try again.');
      await new Promise((resolve) => self.setTimeout(resolve, 1000 * failures));
    } finally { self.clearTimeout(timer); }
  }
  post('progress', { stage: 'loading' });
  if (await digest(bytes) !== file.sha256) throw new Error('The AI model arrived damaged. Try again.');
  if (cache) {
    try { await cache.put(file.url, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })); } catch (error) { /* no room: it downloads again next time */ }
  }
  return bytes;
}

// ---- ONNX Runtime ----
async function hasGpu() {
  try { const adapter = self.navigator.gpu && await self.navigator.gpu.requestAdapter(); return Boolean(adapter && !adapter.isFallbackAdapter && !(adapter.info && adapter.info.isFallbackAdapter)); } catch (error) { return false; }
}

const OUT_OF_MEMORY = 'This device does not have enough memory for this AI model.';
// Says "memory" only when it was memory; the browser's own words go to Diagnostics.
function broken(error) {
  const words = String((error && error.message) || error);
  const memory = error instanceof RangeError || /alloc|memory|bad_alloc|Aborted/i.test(words) || /^\d+$/.test(words);
  const result = new Error(memory ? OUT_OF_MEMORY : 'This AI model does not run in this browser. Settings, Diagnostics says why.');
  result.detail = words.slice(0, 280); return result;
}

async function startModel(model, optimize) {
  let ort;
  try { ort = await import(`${ORT_BASE}ort.webgpu.min.mjs`); } catch (error) { throw new Error('The AI engine could not be downloaded. Check your connection and try again.'); }
  ort.env.wasm.wasmPaths = ORT_BASE;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, self.navigator.hardwareConcurrency || 1) : 1;
  ort.env.logLevel = 'error';
  ort.env.webgpu.powerPreference = 'high-performance'; // the dedicated card, when there are two
  let backend = model.gpu !== 'unused' && await hasGpu() ? 'webgpu' : 'wasm';
  if (model.gpu === 'required' && backend !== 'webgpu') throw new Error('This AI model needs a graphics card that the browser can use (WebGPU).');
  const sessions = {};
  // The file is dropped as soon as the session has it.
  const open = async (provider) => {
    if (model.id === 'basicpitch') { const response = await fetch('vendor/basic-pitch-0.4.0/nmp.onnx?v=1'); if (!response.ok) throw new Error('The AI model could not be downloaded. Check your connection and try again.'); sessions.model = await ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: optimize || 'basic' }); return; }
    let before = 0; let weights = null;
    for (const file of model.files) {
      // Some networks keep their weights in a file of their own.
      if (file.goesWith) { weights = [{ path: file.as, data: await loadFile(file, before, model.bytes) }]; before += file.bytes; continue; }
      if (file.data) continue; // not a network: the task reads it itself
      const bytes = await loadFile(file, before, model.bytes);
      before += file.bytes;
      if (file.repair) self.AudioEditorHighs.floatConstants(bytes);
      post('progress', { stage: 'loading' });
      sessions[file.name] = await ort.InferenceSession.create(bytes, { executionProviders: [provider], graphOptimizationLevel: optimize || 'basic', enableCpuMemArena: false, ...(weights ? { externalData: weights } : {}) });
      weights = null;
    }
  };
  const isDownloadError = (error) => /download|damaged/.test(error.message);
  const fallBack = async (error) => {
    if (backend === 'wasm' || model.gpu === 'required') throw isDownloadError(error) ? error : broken(error);
    backend = 'wasm';
    Object.values(sessions).forEach((session) => { try { session.release(); } catch (problem) {} });
    try { await open(backend); } catch (problem) { throw isDownloadError(problem) ? problem : broken(problem); }
  };
  try { await open(backend); } catch (error) { if (isDownloadError(error)) throw error; await fallBack(error); }

  let worked = false;
  // `inputs` are [data, shape] pairs in the order the model lists them.
  async function run(name, ...inputs) {
    const go = () => { const session = sessions[name]; return session.run(Object.fromEntries(inputs.slice(0, session.inputNames.length).map(([data, dims], i) => [session.inputNames[i], new ort.Tensor('float32', data, dims)]))); };
    let result;
    try { result = await go(); } catch (error) {
      // A graphics card that fails on the very first section gets a second chance on the processor.
      if (worked) throw new Error('The AI stopped on this device. Close other tabs, or try a shorter track.');
      try { await fallBack(error); result = await go(); } catch (problem) { throw problem.detail ? problem : broken(problem); }
    }
    worked = true;
    return result;
  }
  // The same, with every input by name: { name: [type, data, shape] } or a tensor.
  async function call(name, feeds, wanted) {
    const go = () => { const ready = {}; Object.entries(feeds()).forEach(([key, value]) => { ready[key] = Array.isArray(value) ? new ort.Tensor(...value) : value; }); return wanted ? sessions[name].run(ready, wanted) : sessions[name].run(ready); };
    try { const result = await go(); worked = true; return result; } catch (error) {
      if (worked) throw new Error('The AI stopped on this device. Close other tabs, or try a shorter track.');
      try { await fallBack(error); const result = await go(); worked = true; return result; } catch (problem) { throw problem.detail ? problem : broken(problem); }
    }
  }
  return { run, call, sessions, get backend() { return backend; } };
}

const free = (result) => Object.values(result).forEach((tensor) => { try { tensor.dispose(); } catch (error) {} });

// ---- Splitting ----
async function split({ modelId, left, right }) {
  const model = MODELS[modelId];
  const engine = await startModel(model);
  let began = performance.now();
  let peak = memoryInUse();
  const report = (done, count) => {
    const now = performance.now();
    peak = Math.max(peak, memoryInUse());
    post('progress', { stage: 'split', done, count, backend: engine.backend, seconds: done ? (now - began) / 1000 : 0, memory: memoryInUse() });
    began = now;
  };
  report(0, 0);
  const start = performance.now();
  let stems;
  if (modelId === 'spleeter') {
    stems = await Dsp.spleeter({ left, right }, async (magnitudes) => {
      const answer = {};
      for (const name of ['vocals', 'accompaniment']) {
        const result = await engine.run(name, [magnitudes, [2, 1, Dsp.SPLEETER.frames, Dsp.SPLEETER.bins]]);
        answer[name] = result[engine.sessions[name].outputNames[0]].data;
      }
      return answer;
    }, report);
  } else if (modelId === 'roformer') {
    const { bins, frames } = Dsp.ROFORMER;
    stems = await Dsp.roformer({ left, right }, async (spectrum) => {
      const result = await engine.run('model', [spectrum, [1, 4, bins, frames]]);
      const { data } = result[engine.sessions.model.outputNames[0]];
      if (data.length !== spectrum.length) throw new Error('The AI model gave an unexpected result.');
      const copy = data.slice();
      free(result);
      return copy;
    }, report);
  } else if (modelId === 'kara2') {
    // Hears only vocals. Its answer is everything but the lead voice.
    const { bins, frames, level } = Dsp.KARAOKE; const size = bins * frames;
    const { backing } = await Dsp.roformer({ left, right }, async (spectrum) => {
      for (let c = 0; c < 4; c++) spectrum.fill(0, c * size, c * size + 3 * frames); // it was trained without the lowest bins
      const result = await engine.run('model', [spectrum, [1, 4, bins, frames]]);
      const { data } = result[engine.sessions.model.outputNames[0]];
      if (data.length !== spectrum.length) throw new Error('The AI model gave an unexpected result.');
      const copy = data.map((value) => value * level);
      free(result);
      return [copy];
    }, report, Dsp.KARAOKE, ['backing']);
    stems = Dsp.voices([left, right], backing, 16384);
  } else if (modelId === 'duality') {
    const { bins, frames } = Dsp.VOICES;
    const { vocals, backing } = await Dsp.roformer({ left, right }, async (spectrum) => {
      const result = await engine.run('model', [Dsp.voicesInput(spectrum), [1, bins * 2, frames, 2]]);
      const { data } = result[engine.sessions.model.outputNames[0]];
      if (data.length !== spectrum.length * 2) throw new Error('The AI model gave an unexpected result.');
      const answer = Dsp.voicesOutput(spectrum, data);
      free(result);
      return answer;
    }, report, Dsp.VOICES, ['vocals', 'backing']);
    stems = Dsp.voices(vocals, backing, 1);
  } else {
    const { segment } = Dsp.DEMUCS;
    // The last part is whatever the others leave behind, so the parts always
    // add up to the original song.
    const wanted = model.parts.filter((name) => name !== 'other').map((name) => [name, model.order[name]]);
    const sources = Object.keys(model.order).length;
    // The four-part export also wants the spectrum as a second input.
    const { prepareModelInput } = await import('./vendor/demucs-web-1.0.2/processor.js');
    stems = await Dsp.demucs({ left, right }, wanted, async (a, b) => {
      const { waveform, magSpec } = prepareModelInput(a, b);
      const result = await engine.run('model', [waveform, [1, 2, segment]], [magSpec, [1, 4, Dsp.DEMUCS.n / 2, Math.ceil(segment / Dsp.DEMUCS.hop)]]);
      let time = null; let frequency = null; let bins = 0; let frames = 0;
      for (const name of engine.sessions.model.outputNames) {
        const { dims, data } = result[name];
        if (dims.length === 4 && dims[1] === sources && dims[2] === 2) time = data;
        else if (dims.length === 5 && dims[1] === sources) { frequency = data; [, , , bins, frames] = dims; }
      }
      if (!time) throw new Error('The AI model gave an unexpected result.');
      return { time, frequency, bins, frames };
    }, report);
  }
  const transfer = [];
  Object.values(stems).forEach((channels) => channels.forEach((channel) => transfer.push(channel.buffer)));
  post('split', { stems, backend: engine.backend, seconds: (performance.now() - start) / 1000, peak }, transfer);
}

// ---- Voice clean-up: 48 kHz, one short frame at a time ----
async function denoise({ modelId, channels }) {
  const engine = modelId === 'deepfilter' ? await deepFilter() : await rnnoise();
  const { size, delay } = engine;
  const count = Math.ceil((channels[0].length + delay) / size);
  const frame = new Float32Array(size);
  const start = performance.now();
  const cleaned = channels.map((channel, index) => {
    const state = engine.open();
    const output = new Float32Array(channel.length);
    for (let f = 0; f < count; f++) {
      const at = f * size;
      for (let i = 0; i < size; i++) frame[i] = channel[at + i] || 0;
      const result = state.process(frame);
      const target = at - delay;
      for (let i = 0; i < size; i++) if (target + i >= 0 && target + i < output.length) output[target + i] = result[i];
      if (f % 400 === 0) post('progress', { stage: 'denoise', done: index * count + f, count: channels.length * count, memory: memoryInUse() });
    }
    state.close();
    return output;
  });
  post('denoise', { channels: cleaned, backend: 'wasm', seconds: (performance.now() - start) / 1000, peak: memoryInUse() }, cleaned.map((channel) => channel.buffer));
}

// RNNoise works in 16-bit scale and answers two frames late.
async function rnnoise() {
  const { Rnnoise } = await import('./vendor/rnnoise-wasm-2025.1.5/rnnoise.js');
  const library = await Rnnoise.load();
  return {
    size: library.frameSize, delay: 960,
    open() {
      const state = library.createDenoiseState();
      const scaled = new Float32Array(library.frameSize);
      return {
        process(frame) { for (let i = 0; i < frame.length; i++) scaled[i] = frame[i] * 32767; state.processFrame(scaled); for (let i = 0; i < frame.length; i++) scaled[i] /= 32767; return scaled; },
        close() { state.destroy(); },
      };
    },
  };
}

// DeepFilterNet 3 looks ahead, so it answers late too.
async function deepFilter() {
  const [file] = MODELS.deepfilter.files;
  const bytes = await loadFile(file, 0, file.bytes);
  const { DeepFilter } = await import('./vendor/deepfilternet-web-0.1.0/index.js');
  const module = await WebAssembly.compile(bytes);
  let filter;
  const open = () => DeepFilter.create({ wasmUrl: { module_or_path: module } });
  try { filter = await open(); } catch (error) { throw broken(error); }
  const first = filter;
  const pool = [first, await open()];
  return { size: first.frameLength, delay: DEEPFILTER_DELAY, open() { const state = pool.shift(); return { process: (frame) => state.process(frame), close() { state.destroy(); } }; } };
}
const DEEPFILTER_DELAY = 1440;

// ---- Transcription: 16 kHz, one channel ----
const asText = (bytes) => new TextDecoder().decode(bytes);

async function transcribe({ modelId, audio, language }) {
  importScripts('ai-whisper.js?v=1');
  const Whisper = self.AudioEditorWhisper;
  const model = MODELS[modelId];
  const words = model.files.find((file) => file.data);
  const text = Whisper.reader(JSON.parse(asText(await loadFile(words, 0, model.bytes))).model.vocab);
  const engine = await startModel(model, 'all');
  const { layers, heads, size, voice } = model.shape;
  const names = []; for (let l = 0; l < layers; l++) for (const side of ['decoder', 'encoder']) for (const part of ['key', 'value']) names.push(`${l}.${side}.${part}`);
  const nothing = () => ['float32', new Float32Array(0), [1, heads, 0, size]];
  const drop = (tensor) => { try { tensor.dispose(); } catch (error) {} };
  const start = performance.now(); let peak = 0;
  const listener = {
    async encode(mel) { const result = await engine.call('encoder', () => ({ input_features: ['float32', mel, [1, Whisper.MELS, Whisper.FRAMES]] })); return { hidden: result.last_hidden_state, past: null }; },
    async fork(state) { return { hidden: state.hidden, past: null, borrowed: true }; },
    async free(state) { if (state.past) names.forEach((name) => drop(state.past[name])); state.past = null; if (!state.borrowed) drop(state.hidden); },
    async step(state, ids) {
      const { past } = state;
      const result = await engine.call('decoder', () => {
        const feeds = { input_ids: ['int64', BigInt64Array.from(ids, BigInt), [1, ids.length]], encoder_hidden_states: state.hidden, use_cache_branch: ['bool', [Boolean(past)], [1]] };
        names.forEach((name) => { feeds[`past_key_values.${name}`] = past ? past[name] : nothing(); });
        return feeds;
      });
      const next = {};
      names.forEach((name) => { if (past && name.includes('encoder')) { next[name] = past[name]; drop(result[`present.${name}`]); } else { next[name] = result[`present.${name}`]; if (past) drop(past[name]); } });
      state.past = next;
      const attention = new Float32Array(voice.length * 1500);
      voice.forEach(([layer, head], i) => { const { dims, data } = result[`cross_attentions.${layer}`]; const [rows, frames] = dims.slice(-2); const at = (head * rows + rows - 1) * frames; attention.set(data.subarray(at, at + 1500), i * 1500); });
      peak = Math.max(peak, memoryInUse());
      return { logits: result.logits.data, attention };
    },
  };
  post('progress', { stage: 'transcribe', done: 0, count: audio.length / Whisper.RATE, text: '', backend: engine.backend });
  const result = await Whisper.transcribe(audio, listener, { language: language || '', text, heads: voice.length, suppress: Whisper.SUPPRESS, onProgress: (done, count, latest) => post('progress', { stage: 'transcribe', done, count, text: latest, backend: engine.backend, memory: memoryInUse() }) });
  post('transcribe', { ...result, backend: engine.backend, seconds: (performance.now() - start) / 1000, peak });
}

// ---- Notes: 22.05 kHz, one channel ----
async function findNotes({ modelId, audio }) {
  importScripts('ai-midi.js?v=1');
  const Midi = self.AudioEditorMidi;
  const engine = await startModel(MODELS[modelId], 'all');
  const start = performance.now();
  const heard = await Midi.listen(audio, async (window) => {
    const result = await engine.call('model', () => ({ 'serving_default_input_2:0': ['float32', window, [1, Midi.WINDOW, 1]] }));
    return { notes: result['StatefulPartitionedCall:1'].data, onsets: result['StatefulPartitionedCall:2'].data };
  }, (done, count) => { if (done % 4 === 0 || done === count) post('progress', { stage: 'notes', done, count, backend: engine.backend, memory: memoryInUse() }); });
  post('notes', { heard, backend: engine.backend, seconds: (performance.now() - start) / 1000, peak: memoryInUse() }, [heard.notes.buffer, heard.onsets.buffer]);
}

// ---- Speech from text: 24 kHz ----
async function speak({ modelId, text, language, voice, speed }) {
  importScripts('ai-speech.js?v=1');
  const Speech = self.AudioEditorSpeech;
  const model = MODELS[modelId];
  const extra = [model.voices[voice].file, ...(language === 'en' ? [model.dictionary] : [])];
  const total = model.bytes + extra.reduce((sum, file) => sum + file.bytes, 0);
  const [style, dictionary] = [await loadFile(extra[0], 0, total), extra[1] ? Speech.readDictionary(asText(await loadFile(extra[1], extra[0].bytes, total))) : null];
  const parts = Speech.plan(text, language, dictionary);
  if (!parts.length) throw new Error('There is nothing to read in this text.');
  const styles = new Float32Array(style.buffer, style.byteOffset, style.byteLength / 4);
  const engine = await startModel(model, 'all');
  const start = performance.now(); const pieces = []; let peak = 0;
  post('progress', { stage: 'speak', done: 0, count: parts.length, backend: engine.backend, seconds: 0 });
  for (let i = 0; i < parts.length; i++) {
    const { ids, pause } = parts[i]; const began = performance.now();
    const row = Math.min(ids.length, 509) * 256;
    const result = await engine.call('model', () => ({ input_ids: ['int64', BigInt64Array.from([0, ...ids, 0], BigInt), [1, ids.length + 2]], style: ['float32', styles.slice(row, row + 256), [1, 256]], speed: ['float32', Float32Array.of(speed), [1]] }));
    pieces.push(Speech.trimSilence(result.waveform.data).slice(), i < parts.length - 1 ? new Float32Array(Math.round(Speech.RATE * pause / speed)) : new Float32Array(0));
    free(result); peak = Math.max(peak, memoryInUse());
    post('progress', { stage: 'speak', done: i + 1, count: parts.length, backend: engine.backend, seconds: (performance.now() - began) / 1000, memory: memoryInUse() });
  }
  const audio = new Float32Array(pieces.reduce((sum, piece) => sum + piece.length, 0)); let at = 0; pieces.forEach((piece) => { audio.set(piece, at); at += piece.length; });
  post('speak', { audio, sampleRate: Speech.RATE, backend: engine.backend, seconds: (performance.now() - start) / 1000, peak }, [audio.buffer]);
}

// ---- Room off a voice ----
// The mathematical method works at any rate; the network at 44.1 kHz.
async function removeRoom({ modelId, channels, sampleRate }) {
  const start = performance.now(); let done;
  let backend = 'wasm';
  if (modelId === 'wpe') {
    const { default: dereverb } = await import('./vendor/denoise-dereverb-0.6.1/dereverb.js');
    done = [];
    for (let c = 0; c < channels.length; c++) { post('progress', { stage: 'room', done: c, count: channels.length }); done.push(dereverb(channels[c], { fs: sampleRate })); }
  } else {
    const engine = await startModel(MODELS[modelId]); ({ backend } = engine);
    const { bins, frames } = Dsp.ROOM; const half = 2 * bins * frames; const both = channels.length > 1;
    const answer = new Float32Array(half * 2);
    let began = performance.now();
    post('progress', { stage: 'room', done: 0, count: 0, backend });
    const { vocals } = await Dsp.roformer({ left: channels[0], right: channels[1] || channels[0] }, async (spectrum) => {
      for (let c = 0; c < (both ? 2 : 1); c++) { const part = spectrum.slice(c * half, (c + 1) * half); const result = await engine.call('model', () => ({ mix_spec: ['float32', part, [1, 2, bins, frames]] })); answer.set(result.stems_spec.data, c * half); free(result); }
      ({ backend } = engine);
      return answer;
    }, (n, count) => { const now = performance.now(); post('progress', { stage: 'room', done: n, count, backend, seconds: (now - began) / 1000, memory: memoryInUse() }); began = now; }, Dsp.ROOM);
    done = vocals.slice(0, channels.length).map((packed) => Float32Array.from(packed, (value) => value / 16384));
  }
  const same = done.every((channel, c) => { for (let i = 0; i < channel.length; i += 97) if (channel[i] !== channels[c][i]) return false; return true; });
  post('room', { channels: done, untouched: same, backend, seconds: (performance.now() - start) / 1000, peak: memoryInUse() }, done.map((channel) => channel.buffer));
}

// ---- High frequencies of a voice: 48 kHz ----
async function rebuildHighs({ modelId, channels, edge }) {
  importScripts('ai-highs.js?v=3');
  const Highs = self.AudioEditorHighs;
  // Both sides together, so the new highs do not wander between them.
  const mono = new Float32Array(channels[0].length); channels.forEach((channel) => { for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / channels.length; });
  const found = Highs.findEdge(mono);
  const from = edge || found;
  if (!edge && from > 17500) throw new Error('This recording already has its high frequencies. To replace them anyway, choose where to start.');
  const engine = await startModel(MODELS[modelId]);
  const start = performance.now(); let began = start;
  post('progress', { stage: 'highs', done: 0, count: 0, backend: engine.backend });
  const highs = await Highs.rebuild(mono, from, {
    async flow(x, time, cond, frames) { const result = await engine.call('flow', () => ({ x: ['float32', x, [1, frames, Highs.MELS]], times: ['float32', Float32Array.of(time), [1]], cond: ['float32', cond, [1, frames, Highs.MELS]] })); const copy = Object.values(result)[0].data.slice(); free(result); return copy; },
    async voice(mel, frames) { const result = await engine.call('voice', () => ({ mel: ['float32', mel, [1, Highs.MELS, frames]] })); const copy = Object.values(result)[0].data.slice(); free(result); return copy; },
  }, (done, count) => { const now = performance.now(); post('progress', { stage: 'highs', done, count, backend: engine.backend, seconds: Number.isInteger(done) ? (now - began) / 1000 : 0, memory: memoryInUse() }); if (Number.isInteger(done)) began = now; });
  const low = channels.map((channel) => Highs.band(channel, from, false));
  post('highs', { low, highs, edge: from, backend: engine.backend, seconds: (performance.now() - start) / 1000, peak: memoryInUse() }, [highs.buffer, ...low.map((channel) => channel.buffer)]);
}

const TASKS = { split, voices: split, denoise, transcribe, notes: findNotes, speak, room: removeRoom, highs: rebuildHighs };

self.addEventListener('message', async (event) => {
  try {
    const { type } = event.data;
    if (type === 'download') {
      const model = MODELS[event.data.modelId]; let before = 0;
      for (const file of model.files) { await loadFile(file, before, model.bytes); before += file.bytes; }
      if (!(await openCache()) || !(await (await openCache()).match(model.files[0].url))) throw new Error('There is not enough space on this device.');
      post('download', {});
    } else await TASKS[type](event.data);
  } catch (error) {
    const message = error && error.message ? error.message : 'The AI could not finish.';
    post('error', { message: error instanceof RangeError || /allocation|out of memory/i.test(message) ? OUT_OF_MEMORY : message, detail: error && error.detail });
  }
});

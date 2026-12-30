// Runs the AI models away from the page (see ai-models.js for the list). Audio
// only moves between the page and this worker. Model files are the one thing
// that comes from the network, once: they are checked before use and cached.
// Stopping the worker gives all of its memory back.
importScripts('ai-models.js?v=5', 'ai-dsp.js?v=1');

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
    try {
      const response = await fetch(file.url, bytes.length > PIECE ? { headers: { Range: `bytes=${start}-${Math.min(start + PIECE, bytes.length) - 1}` } } : {});
      if (!response.ok) throw new Error(String(response.status));
      if (response.status !== 206) loaded = 0; // the server sent the whole file
      const reader = response.body.getReader();
      for (;;) {
        const part = await reader.read();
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
      if (failures > 3 || error.message === '404') throw new Error(loaded ? 'The AI model download was interrupted. Try again.' : 'The AI model could not be downloaded. Check your connection and try again.');
      await new Promise((resolve) => self.setTimeout(resolve, 1000 * failures));
    }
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

async function startModel(model) {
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
    let before = 0;
    for (const file of model.files) {
      const bytes = await loadFile(file, before, model.bytes);
      before += file.bytes;
      post('progress', { stage: 'loading' });
      sessions[file.name] = await ort.InferenceSession.create(bytes, { executionProviders: [provider], graphOptimizationLevel: 'basic', enableCpuMemArena: false });
    }
  };
  const isDownloadError = (error) => /download|damaged/.test(error.message);
  const fallBack = async (error) => {
    if (backend === 'wasm' || model.gpu === 'required') throw isDownloadError(error) ? error : new Error(OUT_OF_MEMORY);
    backend = 'wasm';
    Object.values(sessions).forEach((session) => { try { session.release(); } catch (problem) {} });
    try { await open(backend); } catch (problem) { throw isDownloadError(problem) ? problem : new Error(OUT_OF_MEMORY); }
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
      try { await fallBack(error); result = await go(); } catch (problem) { throw new Error(OUT_OF_MEMORY); }
    }
    worked = true;
    return result;
  }
  return { run, sessions, get backend() { return backend; } };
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
  try { filter = await open(); } catch (error) { throw new Error(OUT_OF_MEMORY); }
  const first = filter;
  const pool = [first, await open()];
  return { size: first.frameLength, delay: DEEPFILTER_DELAY, open() { const state = pool.shift(); return { process: (frame) => state.process(frame), close() { state.destroy(); } }; } };
}
const DEEPFILTER_DELAY = 1440;

self.addEventListener('message', async (event) => {
  try {
    if (event.data.type === 'split') await split(event.data);
    else if (event.data.type === 'download') {
      const model = MODELS[event.data.modelId]; let before = 0;
      for (const file of model.files) { await loadFile(file, before, model.bytes); before += file.bytes; }
      if (!(await openCache()) || !(await (await openCache()).match(model.files[0].url))) throw new Error('There is not enough space on this device.');
      post('download', {});
    }
    else await denoise(event.data);
  } catch (error) {
    const message = error && error.message ? error.message : 'The AI could not finish.';
    post('error', { message: error instanceof RangeError || /allocation|out of memory/i.test(message) ? OUT_OF_MEMORY : message });
  }
});

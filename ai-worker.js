// Runs the AI tools away from the page: song splitting (HTDemucs, by Meta,
// through ONNX Runtime Web) and voice clean-up (RNNoise). Audio only moves
// between the page and this worker. The splitting model is the one thing that
// comes from the network, once, and it is checked before use and then cached.
const ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const MODEL_URL = 'https://huggingface.co/timcsy/demucs-web-onnx/resolve/92e33df61cfc9eb820272aaa62d2ef6dcf4d950d/htdemucs_embedded.onnx';
const MODEL_SHA256 = 'e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077';
const MODEL_CACHE = 'audio-editor-ai-v1';
const MODEL_BYTES = 172e6;

const post = (type, detail, transfer) => self.postMessage({ type, ...detail }, transfer || []);

async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, '0')).join('');
}

async function openCache() {
  try { return await caches.open(MODEL_CACHE); } catch (error) { return null; }
}

async function loadModel() {
  const cache = await openCache();
  const saved = cache && await cache.match(MODEL_URL);
  if (saved) {
    post('progress', { stage: 'loading' });
    const bytes = await saved.arrayBuffer();
    if (await digest(bytes) === MODEL_SHA256) return bytes;
    await cache.delete(MODEL_URL);
  }
  post('progress', { stage: 'download', loaded: 0, total: MODEL_BYTES });
  let response;
  try { response = await fetch(MODEL_URL); } catch (error) { response = null; }
  if (!response || !response.ok) throw new Error('The AI model could not be downloaded. Check your connection and try again.');
  const total = Number(response.headers.get('Content-Length')) || MODEL_BYTES;
  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  let reported = 0;
  for (;;) {
    let part;
    try { part = await reader.read(); } catch (error) { throw new Error('The AI model download was interrupted. Try again.'); }
    if (part.done) break;
    chunks.push(part.value);
    loaded += part.value.length;
    if (loaded - reported > 1e6) { reported = loaded; post('progress', { stage: 'download', loaded, total: Math.max(total, loaded) }); }
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  while (chunks.length) { const chunk = chunks.shift(); bytes.set(chunk, offset); offset += chunk.length; }
  post('progress', { stage: 'loading' });
  if (await digest(bytes) !== MODEL_SHA256) throw new Error('The AI model arrived damaged. Try again.');
  if (cache) {
    try { await cache.put(MODEL_URL, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })); } catch (error) { /* no room: it downloads again next time */ }
  }
  return bytes.buffer;
}

async function hasGpu() {
  try { return Boolean(self.navigator.gpu && await self.navigator.gpu.requestAdapter()); } catch (error) { return false; }
}

async function split({ left, right }) {
  const [ort, demucs, { CONSTANTS }] = await Promise.all([
    import(`${ORT_BASE}ort.webgpu.min.mjs`).catch(() => { throw new Error('The AI engine could not be downloaded. Check your connection and try again.'); }),
    import('./vendor/demucs-web-1.0.2/processor.js'),
    import('./vendor/demucs-web-1.0.2/constants.js'),
  ]);
  ort.env.wasm.wasmPaths = ORT_BASE;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, self.navigator.hardwareConcurrency || 1) : 1;
  ort.env.logLevel = 'error';
  const model = await loadModel();
  const create = (provider) => ort.InferenceSession.create(new Uint8Array(model), { executionProviders: [provider], graphOptimizationLevel: 'basic' });
  let backend = await hasGpu() ? 'webgpu' : 'wasm';
  let session;
  try { session = await create(backend); } catch (error) {
    if (backend === 'wasm') throw new Error('This device does not have enough memory for the AI model.');
    backend = 'wasm';
    session = await create(backend);
  }

  const SEGMENT = CONSTANTS.TRAINING_SAMPLES;
  const stride = Math.floor(SEGMENT * 0.75);
  const length = left.length;
  const starts = [0];
  while (starts[starts.length - 1] + SEGMENT < length) starts.push(starts[starts.length - 1] + stride);
  // The fourth part is whatever these three leave behind, so the parts always
  // add up to the original song.
  const wanted = [['drums', 0], ['bass', 1], ['vocals', 3]];
  const out = wanted.map(() => [new Float32Array(length), new Float32Array(length)]);
  const weights = new Float32Array(length);

  async function infer(input) {
    const feeds = { [session.inputNames[0]]: new ort.Tensor('float32', input.waveform, [1, 2, SEGMENT]) };
    if (session.inputNames.length > 1) feeds[session.inputNames[1]] = new ort.Tensor('float32', input.magSpec, [1, 4, CONSTANTS.MODEL_SPEC_BINS, CONSTANTS.MODEL_SPEC_FRAMES]);
    return session.run(feeds);
  }

  post('progress', { stage: 'split', done: 0, count: starts.length, backend });
  for (let index = 0; index < starts.length; index++) {
    const start = starts[index];
    const size = Math.min(SEGMENT, length - start);
    const input = demucs.prepareModelInput(left.subarray(start, start + size), right.subarray(start, start + size));
    const began = performance.now();
    let result;
    try { result = await infer(input); } catch (error) {
      if (backend === 'wasm' || index > 0) throw new Error('The AI stopped on this device. Close other tabs, or try a shorter track.');
      backend = 'wasm';
      session = await create(backend);
      result = await infer(input);
    }
    let time = null;
    let frequency = null;
    for (const name of session.outputNames) {
      const tensor = result[name];
      if (tensor.dims.length === 4 && tensor.dims[2] === 2) time = tensor.data;
      else if (tensor.dims.length === 5) frequency = tensor.data;
    }
    if (!time) throw new Error('The AI model gave an unexpected result.');
    const spectra = frequency ? demucs.standaloneMask(frequency) : null;
    const window = new Float32Array(size);
    const ramp = SEGMENT - stride;
    for (let i = 0; i < size; i++) {
      const fadeIn = index === 0 ? 1 : Math.min(1, (i + 1) / ramp);
      const fadeOut = index === starts.length - 1 ? 1 : Math.min(1, (size - i) / ramp);
      window[i] = Math.min(fadeIn, fadeOut);
      weights[start + i] += window[i];
    }
    wanted.forEach(([, source], slot) => {
      const wave = spectra ? demucs.standaloneIspec(spectra[source], SEGMENT) : null;
      const base = source * 2 * SEGMENT;
      const [outLeft, outRight] = out[slot];
      for (let i = 0; i < size; i++) {
        outLeft[start + i] += (time[base + i] + (wave ? wave.left[i] : 0)) * window[i];
        outRight[start + i] += (time[base + SEGMENT + i] + (wave ? wave.right[i] : 0)) * window[i];
      }
    });
    post('progress', { stage: 'split', done: index + 1, count: starts.length, backend, seconds: (performance.now() - began) / 1000 });
  }
  const stems = {};
  const transfer = [];
  wanted.forEach(([name], slot) => {
    out[slot].forEach((channel) => { for (let i = 0; i < length; i++) channel[i] /= weights[i] || 1; transfer.push(channel.buffer); });
    stems[name] = out[slot];
  });
  post('split', { stems, backend }, transfer);
}

// RNNoise listens to 48 kHz frames of 480 samples in 16-bit scale.
async function denoise({ channels }) {
  const { Rnnoise } = await import('./vendor/rnnoise-wasm-2025.1.5/rnnoise.js');
  const rnnoise = await Rnnoise.load();
  const size = rnnoise.frameSize;
  const frame = new Float32Array(size);
  const count = Math.ceil(channels[0].length / size) + 2;
  const cleaned = channels.map((channel, index) => {
    const state = rnnoise.createDenoiseState();
    const output = new Float32Array(channel.length);
    for (let f = 0; f < count; f++) {
      const start = f * size;
      for (let i = 0; i < size; i++) frame[i] = (channel[start + i] || 0) * 32767;
      state.processFrame(frame);
      const target = start - DENOISE_DELAY;
      for (let i = 0; i < size; i++) if (target + i >= 0 && target + i < output.length) output[target + i] = frame[i] / 32767;
      if (f % 400 === 0) post('progress', { stage: 'denoise', done: index * count + f, count: channels.length * count });
    }
    state.destroy();
    return output;
  });
  post('denoise', { channels: cleaned }, cleaned.map((channel) => channel.buffer));
}
// RNNoise answers two frames late; shifting it back keeps the timing.
const DENOISE_DELAY = 960;

self.addEventListener('message', async (event) => {
  try {
    if (event.data.type === 'split') await split(event.data);
    else await denoise(event.data);
  } catch (error) {
    post('error', { message: error && error.message ? error.message : 'The AI could not finish.' });
  }
});

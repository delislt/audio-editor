'use strict';

// Every AI model the editor offers. They are real, published models that run
// on this device; nothing here sends audio anywhere. Files are pinned to a
// revision and checked by SHA-256. Quality, speed and memory are estimates; the
// page also shows what it measured the last time a model ran on the device.
// Loaded by the page, by ai-worker.js and by the tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorModels = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const HF = 'https://huggingface.co';
  const LEVELS = ['Lightweight', 'Balanced', 'Advanced', 'Professional'];

  const MODELS = {
    spleeter: {
      task: 'split', level: 'Lightweight', name: 'Spleeter', author: 'Deezer', licence: 'MIT',
      files: [
        { name: 'vocals', bytes: 19681017, sha256: '24cef84aedcd1fe87c0b743ef3370ad34dc1fabf6c9014d6128a75a538c7b668', url: `${HF}/csukuangfj/sherpa-onnx-spleeter-2stems-fp16/resolve/93ba771920ade509f8cbd6825b1a90856c797e08/vocals.fp16.onnx` },
        { name: 'accompaniment', bytes: 19681024, sha256: 'd14cea55793cc531a5875f5f4da08207d1c5ab9292e8e0099a104eecb014fcc0', url: `${HF}/csukuangfj/sherpa-onnx-spleeter-2stems-fp16/resolve/93ba771920ade509f8cbd6825b1a90856c797e08/accompaniment.fp16.onnx` },
      ],
      parts: ['vocals', 'other'], gpu: 'unused', ram: 'About 300 MB', vram: 'None', heavy: 0,
      quality: 'Fair. Some music stays in the vocals.',
      speed: 'Fast',
      hardware: 'Any recent phone or computer',
      strengths: 'Quick karaoke and vocals, even on a phone.',
      limits: 'Two parts only: vocals and instrumental. Less precise above 11 kHz.',
    },
    htdemucs: {
      task: 'split', level: 'Balanced', name: 'HTDemucs', author: 'Meta', licence: 'MIT',
      files: [{ name: 'model', bytes: 180534758, sha256: 'e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077', url: `${HF}/timcsy/demucs-web-onnx/resolve/92e33df61cfc9eb820272aaa62d2ef6dcf4d950d/htdemucs_embedded.onnx` }],
      parts: ['vocals', 'drums', 'bass', 'other'], order: { drums: 0, bass: 1, other: 2, vocals: 3 }, gpu: 'optional', ram: 'About 2.5 GB', vram: 'About 2 GB', heavy: 1,
      quality: 'Good. Clean drums and bass, clear vocals.',
      speed: 'Medium with a graphics card, slow without one',
      hardware: 'Computer with 8 GB of memory. A graphics card helps a lot.',
      strengths: 'Four parts to mute, solo or save.',
      limits: 'Slow without a graphics card. Phones usually run out of memory.',
    },
    htdemucs6: {
      task: 'split', level: 'Advanced', name: 'HTDemucs 6 parts', author: 'Meta', licence: 'MIT',
      files: [{ name: 'model', bytes: 216370774, sha256: '3f1faadee943cabdd749506f5e120278553889e0b4154df372a23b3f3f4fe592', url: `${HF}/yanivbl/stem-splitter-htdemucs-6s/resolve/c418299614350c266011295e85c46dd3b3858529/htdemucs_6s_core.onnx` }],
      parts: ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'], order: { drums: 0, bass: 1, other: 2, vocals: 3, guitar: 4, piano: 5 }, gpu: 'optional', ram: 'About 2.5 GB', vram: 'About 2 GB', heavy: 2,
      quality: 'Good, with two more parts. The vocals are not cleaner than in HTDemucs.',
      speed: 'Medium with a graphics card, very slow without one',
      hardware: 'Computer with 16 GB of memory and a graphics card',
      strengths: 'The only one that separates guitar and piano.',
      limits: 'The piano is often mixed with other instruments. Phones usually run out of memory.',
    },
    roformer: {
      task: 'split', level: 'Professional', name: 'Mel-Band RoFormer', author: 'Kimberley Jensen', licence: 'MIT',
      files: [{ name: 'model', bytes: 464050097, sha256: 'adcbbb826f12453fbb86652b503242d565a9c81cdef1bca2fe0e54752eba91ef', url: `${HF}/audiojs/mel-roformer/resolve/c1aba02c00a0bee852d6754fe6ede8164f90a4b3/mel-roformer.fp16.onnx` }],
      parts: ['vocals', 'other'], gpu: 'required', ram: 'About 3 GB', vram: '4 GB or more', heavy: 3,
      quality: 'The best vocals here: 12.1 dB in its author\'s test on MUSDB18.',
      speed: 'Slow, even with a strong graphics card',
      hardware: 'Computer with 16 GB of memory and a dedicated or Apple M graphics card',
      strengths: 'The cleanest vocals and the cleanest karaoke.',
      limits: 'Two parts only: vocals and instrumental. Does not run without WebGPU. Large download.',
    },
    rnnoise: {
      task: 'denoise', level: 'Lightweight', name: 'RNNoise', author: 'Xiph.Org', licence: 'BSD-3-Clause',
      files: [], parts: [], gpu: 'unused', ram: 'Under 50 MB', vram: 'None', heavy: 0,
      quality: 'Fair. Good with steady noise, such as fans and hiss.',
      speed: 'Very fast',
      hardware: 'Any phone or computer',
      strengths: 'Nothing to download.',
      limits: 'Speech only. The voice can sound a little thin.',
    },
    deepfilter: {
      task: 'denoise', level: 'Balanced', name: 'DeepFilterNet 3', author: 'Hendrik Schröter', licence: 'MIT or Apache-2.0',
      files: [{ name: 'model', bytes: 34135648, sha256: '596034b83a03b546f33daa14b791bcdb59655cb3a07053ac39ddb0ba42c52fa4', url: 'https://cdn.jsdelivr.net/npm/@lofcz/deepfilternet-web@0.1.0/dist/df_bg.wasm' }],
      parts: [], gpu: 'unused', ram: 'About 150 MB', vram: 'None', heavy: 0,
      quality: 'Good. Keeps the voice fuller and removes changing noise, such as traffic.',
      speed: 'Fast',
      hardware: 'Any recent phone or computer',
      strengths: 'Best choice here for street, keyboard and room noise.',
      limits: 'Speech only. It damages music.',
    },
  };
  Object.keys(MODELS).forEach((id) => { MODELS[id].id = id; MODELS[id].bytes = MODELS[id].files.reduce((sum, file) => sum + file.bytes, 0); });

  const forTask = (task) => Object.values(MODELS).filter((model) => model.task === task);

  // How a model suits a device: 'recommended', 'ok', 'heavy' or 'blocked'.
  // `gpu` is null when the browser has no usable WebGPU.
  function fit(model, device) {
    if (recommend(model.task, device).id === model.id) return 'recommended';
    if (model.gpu === 'required' && !device.gpu) return 'blocked';
    if (model.heavy === 0) return 'ok';
    if (device.mobile || device.tier === 'low') return 'heavy';
    if (model.heavy === 1) return device.gpu ? 'ok' : 'heavy';
    return device.tier === 'high' && device.gpu ? 'ok' : 'heavy';
  }

  function recommend(task, device) {
    // Performance Mode is about how the page looks, so it does not count here.
    const weak = device.mobile || device.tier === 'low' || device.crashed;
    if (task === 'denoise') return weak ? MODELS.rnnoise : MODELS.deepfilter;
    return !weak && (device.gpu || device.tier === 'high') ? MODELS.htdemucs : MODELS.spleeter;
  }

  // The Performance Warning is for models that can bring a device down.
  function needsWarning(model, device) { return model.heavy >= 2 || (model.heavy === 1 && fit(model, device) === 'heavy'); }

  // The next lighter model for the same job, to suggest after a failure.
  function lighter(model) {
    const lower = forTask(model.task).filter((other) => other.heavy < model.heavy || LEVELS.indexOf(other.level) < LEVELS.indexOf(model.level));
    return lower[lower.length - 1] || null;
  }

  return { LEVELS, MODELS, forTask, fit, recommend, needsWarning, lighter };
});

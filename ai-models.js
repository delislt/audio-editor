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

  // Whisper's words, the same file for every size.
  const TOKENS = { name: 'words', data: true, bytes: 2480466, sha256: '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566', url: `${HF}/onnx-community/whisper-base/resolve/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c/tokenizer.json` };
  const KOKORO = '1939ad2a8e416c0acfeecc08a694d14ef25f2231';
  const voice = (id, name, language, kind, sha256) => ({ name, language, kind, file: { name: id, bytes: 522240, sha256, url: `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${KOKORO}/voices/${id}.bin` } });
  // What each kind of model is for.
  const TASKS = { split: 'Split songs into parts', voices: 'Separate lead and backing vocals', denoise: 'Remove noise from a voice', transcribe: 'Transcribe speech', notes: 'Find the notes', speak: 'Read a text aloud', room: 'Remove the echo of a room', highs: 'Rebuild the highs of a voice' };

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
    kara2: {
      task: 'voices', level: 'Balanced', name: 'UVR MDX-NET KARA 2', author: 'Ultimate Vocal Remover', licence: 'MIT',
      files: [{ name: 'model', bytes: 52786726, sha256: 'bf32e15105a09c0f7dddd2b67346146334d6f3ecb399ed7638eba2ab07cbf5f4', url: `${HF}/TheDailyOWO/splitwave-models/resolve/195447d741329f217f9d253fce6a22892c1a165f/mdx_kara_2.onnx` }],
      from: 'vocals', parts: ['lead', 'backing'], gpu: 'optional', ram: 'About 900 MB', vram: 'About 1 GB', heavy: 1,
      quality: 'Good. The lead can leak a little when the voices sing the same notes.',
      speed: 'Medium with a graphics card, slow without one',
      hardware: 'Computer with 8 GB of memory. A graphics card helps a lot.',
      strengths: 'Small download. Works on the vocals of any splitting model.',
      limits: 'Needs the vocals first: if the song is not split yet, the splitting model runs before it.',
    },
    duality: {
      task: 'voices', level: 'Professional', name: 'Musetric Duality + KARA 2', author: 'Musetric, from Ultimate Vocal Remover models', licence: 'Apache-2.0',
      files: [
        { name: 'weights', data: true, goesWith: 'model', as: 'duality_kara2_student_core_t1100.onnx.data', bytes: 235400588, sha256: '176673d2446d8578976dd1a17ebca5fa0651dd23446967ff44fad5bf22c45d5c', url: `${HF}/musetric/mel-band-roformer-duality-kara2-student-onnx/resolve/48a53200678a45f88e21dc1af957f1e4b55ba5ae/duality_kara2_student_core_t1100.onnx.data` },
        { name: 'model', bytes: 6230015, sha256: '86a884e0225233a7d77f88e60d9a7e2febdb0d386d19ddc9476fcf51ed858228', url: `${HF}/musetric/mel-band-roformer-duality-kara2-student-onnx/resolve/48a53200678a45f88e21dc1af957f1e4b55ba5ae/duality_kara2_student_core_t1100.onnx` },
      ],
      parts: ['lead', 'backing'], gpu: 'optional', ram: 'About 3 GB', vram: '2 GB or more', heavy: 3,
      quality: 'Very good. Finds the vocals and tells the voices apart in one go.',
      speed: 'Medium with a graphics card, very slow without one',
      hardware: 'Computer with 16 GB of memory and a dedicated or Apple M graphics card',
      strengths: 'Listens to the whole song, so it does not depend on a splitting model.',
      limits: 'Large download. Phones usually run out of memory.',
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
    whisperbase: {
      task: 'transcribe', level: 'Lightweight', name: 'Whisper Base', author: 'OpenAI', licence: 'Apache-2.0',
      files: [
        { name: 'encoder', bytes: 23159150, sha256: '152da96dd8ff3f28f3fadabc2e8960405a277846453ff94ed411fe935a72917f', url: `${HF}/onnx-community/whisper-base_timestamped/resolve/608c49e61301901684bc36cac8f74b95ff6b5a8e/onnx/encoder_model_int8.onnx` },
        { name: 'decoder', bytes: 53712708, sha256: 'cf9a8d5bcddc0917a0078135b484cedcaf44f28909cd91910abd29dced9171db', url: `${HF}/onnx-community/whisper-base_timestamped/resolve/608c49e61301901684bc36cac8f74b95ff6b5a8e/onnx/decoder_model_merged_int8.onnx` },
        TOKENS,
      ],
      shape: { layers: 6, heads: 8, size: 64, voice: [[3, 1], [4, 2], [4, 3], [4, 7], [5, 1], [5, 2], [5, 4], [5, 6]] },
      parts: [], gpu: 'unused', ram: 'About 500 MB', vram: 'None', heavy: 0,
      quality: 'Good with clear speech. More mistakes with noise, strong accents and singing.',
      speed: 'Fast',
      hardware: 'Any recent phone or computer',
      strengths: 'Quick transcripts and captions, with the time of each word.',
      limits: 'Singing over music is often misheard. Taking the vocals out first helps.',
    },
    whispersmall: {
      task: 'transcribe', level: 'Balanced', name: 'Whisper Small', author: 'OpenAI', licence: 'Apache-2.0',
      files: [
        { name: 'encoder', bytes: 66178491, sha256: '433fc34451d145ff5cc3e80cfeef42f9d0d91886fdcba02ec6e70075f1d1d53f', url: `${HF}/onnx-community/whisper-small_timestamped/resolve/65caa70f294b46e1c33ff820aae6b16d048ab818/onnx/encoder_model_q4.onnx` },
        { name: 'decoder', bytes: 233421212, sha256: '333bf5560a548e89b03abab5c4d33a7057129b08782707cebcbdf25b63588915', url: `${HF}/onnx-community/whisper-small_timestamped/resolve/65caa70f294b46e1c33ff820aae6b16d048ab818/onnx/decoder_model_merged_q4.onnx` },
        TOKENS,
      ],
      shape: { layers: 12, heads: 12, size: 64, voice: [[5, 3], [5, 9], [8, 0], [8, 4], [8, 7], [8, 8], [9, 0], [9, 7], [9, 9], [10, 5]] },
      parts: [], gpu: 'optional', ram: 'About 1.5 GB', vram: 'About 1 GB', heavy: 1,
      quality: 'Better than Whisper Base, above all outside English.',
      speed: 'Medium with a graphics card, slow without one',
      hardware: 'Computer with 8 GB of memory',
      strengths: 'Fewer mistakes in Portuguese and in difficult recordings.',
      limits: 'Singing over music is still hard. Phones may run out of memory.',
    },
    basicpitch: {
      task: 'notes', level: 'Lightweight', name: 'Basic Pitch', author: 'Spotify', licence: 'Apache-2.0',
      files: [], source: 'https://github.com/spotify/basic-pitch',
      parts: [], gpu: 'unused', ram: 'About 200 MB', vram: 'None', heavy: 0,
      quality: 'Good with one instrument at a time. A full song gives extra and wrong notes.',
      speed: 'Very fast',
      hardware: 'Any phone or computer',
      strengths: 'Nothing to download. Hears several notes at once.',
      limits: 'Drums have no notes. It does not tell instruments apart.',
    },
    kokoro: {
      task: 'speak', level: 'Balanced', name: 'Kokoro', author: 'hexgrad', licence: 'Apache-2.0',
      files: [{ name: 'model', bytes: 92361116, sha256: 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478', url: `${HF}/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${KOKORO}/onnx/model_quantized.onnx` }],
      // The American dictionary comes from CMUdict (BSD), as HeadTTS (MIT) prepares it.
      dictionary: { name: 'dictionary', bytes: 2792055, sha256: '5edf7f0e8e8c49fdf5fa1d27481980d9a83edf2c9a89de5898a1a88eb215cd2e', url: 'https://cdn.jsdelivr.net/npm/@met4citizen/headtts@2.0.0/dictionaries/en-us.txt' },
      voices: {
        pf_dora: voice('pf_dora', 'Dora', 'pt', 'woman', '3da7b5b2d91847ebf5646f57631af6ececae3c29a89cd300f06edf9aa6cfe9ee'),
        pm_alex: voice('pm_alex', 'Alex', 'pt', 'man', '0175c753f59c54e7fd5a995bedef0c5ff2fb67e0043dd3dcb2ae74ec2acbeb2a'),
        pm_santa: voice('pm_santa', 'Santa', 'pt', 'man', '8b012db3185778afe2e45a62cbad69db73021774fe68dda634bcc748a982eede'),
        af_heart: voice('af_heart', 'Heart', 'en', 'woman', 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b'),
        af_bella: voice('af_bella', 'Bella', 'en', 'woman', 'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b'),
        af_nicole: voice('af_nicole', 'Nicole', 'en', 'woman', 'cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a'),
        am_michael: voice('am_michael', 'Michael', 'en', 'man', '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1'),
        am_fenrir: voice('am_fenrir', 'Fenrir', 'en', 'man', 'c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43'),
        am_puck: voice('am_puck', 'Puck', 'en', 'man', 'fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0'),
      },
      parts: [], gpu: 'unused', ram: 'About 600 MB', vram: 'None', heavy: 0,
      quality: 'Natural in English. Good in Portuguese, with a less even rhythm.',
      speed: 'About as long as the narration itself, or a little more',
      hardware: 'Any recent phone or computer',
      strengths: 'Narration in Portuguese and English, with nine voices.',
      limits: 'Uncommon names can be read wrong: write them the way they sound.',
    },
    wpe: {
      task: 'room', level: 'Lightweight', name: 'WPE', author: 'Nakatani and others, by Dmitry Iv', licence: 'MIT',
      files: [], source: 'https://github.com/audiojs/audio',
      parts: [], gpu: 'unused', ram: 'Under 200 MB', vram: 'None', heavy: 0,
      quality: 'Fair. Shortens the tail of the room and keeps the voice as it is.',
      speed: 'Very fast',
      hardware: 'Any phone or computer',
      strengths: 'Nothing to download. It is mathematics, not a trained AI, so it never invents sound.',
      limits: 'Leaves some of the room. Recordings that seem dry, or music, come back unchanged.',
    },
    roomoff: {
      task: 'room', level: 'Advanced', name: 'BS-RoFormer Dereverb', author: 'anvuew', licence: 'GPL-3.0',
      files: [{ name: 'model', bytes: 60241089, sha256: '99797e086a71d1cb57d50f3b5be93dcb7c89c49d1537c60487a488a24aaee9ee', url: `${HF}/audiojs/dereverb-room/resolve/b4c2d14da9f2199099656195b06fd8253fd16e1d/dereverb-room.fp16.onnx` }],
      parts: [], gpu: 'optional', ram: 'About 2 GB', vram: '2 GB or more', heavy: 2,
      quality: 'Very good. Takes off the echo and the sound of the room.',
      speed: 'Medium with a graphics card, very slow without one',
      hardware: 'Computer with 16 GB of memory and a graphics card',
      strengths: 'For voices recorded in empty rooms, halls and bathrooms.',
      limits: 'Voices only. It takes a little of the low end, and it damages music.',
    },
    flowhigh: {
      task: 'highs', level: 'Advanced', name: 'FLowHigh', author: 'Jun-Hak Yun and others, with NVIDIA BigVGAN', licence: 'MIT',
      files: [
        { name: 'flow', repair: true, bytes: 141891849, sha256: '6c3ebcabdfa51ef12be7f7a18dc7e12bbc06bd4535d011f7c11cfd9d1a2c909a', url: `${HF}/AudioSRonnx/flowhigh/resolve/0e9984c96ee5e61188c4506ebb4743e061c557cb/flowfield.onnx` },
        { name: 'voice', bytes: 57256240, sha256: 'd4955bea5340dc20184fd1a73efffd04beedd212d6f762a2750782ee467e948f', url: `${HF}/AudioSRonnx/flowhigh/resolve/0e9984c96ee5e61188c4506ebb4743e061c557cb/bigvgan.onnx` },
      ],
      parts: [], gpu: 'optional', ram: 'About 2 GB', vram: '2 GB or more', heavy: 2,
      quality: 'Good with speech. The new highs are plausible, not the ones that were lost.',
      speed: 'Medium with a graphics card, very slow without one',
      hardware: 'Computer with 16 GB of memory and a graphics card',
      strengths: 'Makes muffled or phone-like voices clear again.',
      limits: 'Made for speech: music can sound harsh or strange.',
    },
  };
  Object.keys(MODELS).forEach((id) => { MODELS[id].id = id; MODELS[id].bytes = MODELS[id].files.reduce((sum, file) => sum + file.bytes, 0); });

  const forTask = (task) => Object.values(MODELS).filter((model) => model.task === task);

  // How a model suits a device: 'recommended', 'ok', 'heavy' or 'blocked'.
  // `gpu` is null when the browser has no usable WebGPU.
  function fit(model, device) {
    if (model.gpu === 'required' && !device.gpu) return 'blocked';
    if (model.heavy >= 2 && (device.mobile || device.tier === 'low' || !device.gpu)) return 'heavy';
    if (recommend(model.task, device).id === model.id) return 'recommended';
    if (model.heavy === 0) return 'ok';
    if (device.mobile || device.tier === 'low') return 'heavy';
    if (model.heavy === 1) return device.gpu ? 'ok' : 'heavy';
    return device.tier === 'high' && device.gpu ? 'ok' : 'heavy';
  }

  function recommend(task, device) {
    // Performance Mode is about how the page looks, so it does not count here.
    const weak = device.mobile || device.tier === 'low' || device.crashed;
    if (task === 'denoise') return weak ? MODELS.rnnoise : MODELS.deepfilter;
    if (task === 'transcribe') return !weak && device.gpu ? MODELS.whispersmall : MODELS.whisperbase;
    if (task === 'room') return !weak && device.gpu && device.tier === 'high' ? MODELS.roomoff : MODELS.wpe;
    if (task !== 'split') return forTask(task)[0];
    return !weak && (device.gpu || device.tier === 'high') ? MODELS.htdemucs : MODELS.spleeter;
  }

  // The Performance Warning is for models that can bring a device down.
  function needsWarning(model, device) { return model.heavy >= 2 || (model.heavy === 1 && fit(model, device) === 'heavy'); }

  // The next lighter model for the same job, to suggest after a failure.
  function lighter(model) {
    const lower = forTask(model.task).filter((other) => other.heavy < model.heavy || LEVELS.indexOf(other.level) < LEVELS.indexOf(model.level));
    return lower[lower.length - 1] || null;
  }

  return { LEVELS, TASKS, MODELS, forTask, fit, recommend, needsWarning, lighter };
});

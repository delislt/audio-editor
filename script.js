'use strict';

(function () {
  const Core = window.AudioEditorCore;
  const EngineApi = window.AudioEditorEngine;
  const ExportApi = window.AudioEditorExport;
  const Motion = window.AudioEditorMotion;
  if (!Core || !EngineApi || !ExportApi || !Motion) {
    document.addEventListener('DOMContentLoaded', () => {
      const message = document.getElementById('appMessage');
      if (message) { message.hidden = false; message.textContent = 'Required audio components could not be loaded. Reload the page.'; }
    });
    return;
  }

  const I18n = window.AudioEditorI18n;
  const Tour = window.AudioEditorTour;
  const Device = window.AudioEditorDevice;
  const Store = window.AudioEditorStore;
  const Icons = window.AudioEditorIcons;
  const Dialogs = window.AudioEditorSettings;
  const $ = (id) => document.getElementById(id);
  const PRESET_STORAGE_KEY = 'audio-editor-presets-v1';
  const ENVIRONMENT_KEY = 'audio-editor-environment';
  const simpleTitle = document.title;
  const CLEAN_BASS_STORAGE_KEY = 'audio-editor-clean-bass-v1';
  const SUPPORTED_EXTENSION = /\.(mp3|wav|ogg|m4a|aac|flac)$/i;
  const DEFAULT_ADVANCED_EQ = [
    { id: 'eq-1', enabled: false, type: 'lowshelf', frequency: 100, gain: 0, q: 0.7 },
    { id: 'eq-2', enabled: false, type: 'bell', frequency: 250, gain: 0, q: 1 },
    { id: 'eq-3', enabled: false, type: 'bell', frequency: 1000, gain: 0, q: 1 },
    { id: 'eq-4', enabled: false, type: 'bell', frequency: 4000, gain: 0, q: 1 },
    { id: 'eq-5', enabled: false, type: 'highshelf', frequency: 12000, gain: 0, q: 0.7 },
  ];

  function defaultEffects() {
    return {
      speed: 1, pitch: 0, fineTune: 0, volume: 100, gainDb: 0,
      bass: 0, mid: 0, treble: 0, reverb: 0, reverbDecay: 0, echo: 0, pan: 0,
      eightD: false, eightDSpeed: 2, advancedEq: JSON.parse(JSON.stringify(DEFAULT_ADVANCED_EQ)),
      vocalBoost: 0, stereoWidth: 100, distortionDrive: 0, distortionMix: 0,
      highPassEnabled: false, highPassFrequency: 80,
      lowPassEnabled: false, lowPassFrequency: 18000,
      compressorEnabled: false, compressorThreshold: -18, compressorRatio: 3,
      limiterEnabled: true, limiterThreshold: -1,
    };
  }

  function presetEq(overrides) {
    return DEFAULT_ADVANCED_EQ.map((band, index) => Object.assign({}, band, overrides[index] || {}));
  }

  function factoryPreset(meta, effects) {
    return Object.assign(defaultEffects(), meta, effects || {});
  }

  const FACTORY_PRESETS = {
    normal: factoryPreset({ label: 'Normal', category: 'essential', icon: 'circle-dot', description: 'Clean reference', colors: ['#8b5cf6', '#22d3ee'] }),
    nightcore: factoryPreset({ label: 'Nightcore', category: 'extreme', icon: 'zap', description: 'Fast, bright and controlled', colors: ['#ff56c7', '#22d3ee'] }, { speed: 1.3, pitch: 3, fineTune: 12, gainDb: -4, bass: 1, mid: -1, treble: 5, reverb: 8, stereoWidth: 118, compressorEnabled: true, compressorThreshold: -16, compressorRatio: 2.5, advancedEq: presetEq([{ enabled: true, gain: -1.5 }, {}, {}, { enabled: true, gain: 2.5 }, { enabled: true, gain: 2 }]) }),
    deepbass: factoryPreset({ label: 'Deep Bass', category: 'character', icon: 'waves', description: 'Tight sub and solid punch', colors: ['#7c3aed', '#f43f5e'] }, { speed: 0.9, pitch: -3, gainDb: -7, bass: 12, mid: -2, treble: -3, reverb: 9, echo: 4, compressorEnabled: true, compressorThreshold: -18, compressorRatio: 3.5, advancedEq: presetEq([{ enabled: true, frequency: 85, gain: 5 }, { enabled: true, frequency: 240, gain: -2 }, {}, {}, { enabled: true, gain: -1.5 }]) }),
    '8daudio': factoryPreset({ label: '8D Orbit', category: 'space', icon: 'orbit', description: 'Wide moving panorama', colors: ['#06b6d4', '#8b5cf6'] }, { gainDb: -4, bass: 2, treble: 2, reverb: 24, echo: 14, eightD: true, eightDSpeed: 2.4, stereoWidth: 155, highPassEnabled: true, highPassFrequency: 40, advancedEq: presetEq([{ enabled: true, gain: -1 }, {}, {}, { enabled: true, gain: 1.5 }, {}]) }),
    concert: factoryPreset({ label: 'Concert Hall', category: 'space', icon: 'music', description: 'Natural hall with presence', colors: ['#f59e0b', '#ec4899'] }, { gainDb: -6, bass: 4, mid: 1, treble: 3, reverb: 58, echo: 16, stereoWidth: 160, compressorEnabled: true, compressorThreshold: -18, compressorRatio: 2, advancedEq: presetEq([{ enabled: true, gain: 2 }, {}, { enabled: true, gain: -1 }, { enabled: true, gain: 2 }, {}]) }),
    clubbathroom: factoryPreset({ label: 'Club Bathroom', category: 'space', icon: 'door-open', description: 'Club bass through the door, tiled room', colors: ['#06b6d4', '#f43f5e'] }, { gainDb: -9, bass: 7, mid: -3, treble: -12, reverb: 72, reverbDecay: 1.6, echo: 0, stereoWidth: 25, highPassEnabled: true, highPassFrequency: 30, lowPassEnabled: true, lowPassFrequency: 800, advancedEq: presetEq([{ enabled: true, type: 'bell', frequency: 58, gain: 7, q: 0.9 }, { enabled: true, type: 'bell', frequency: 110, gain: 2, q: 1 }, {}, {}, {}]) }),
    slowcore: factoryPreset({ label: 'Slowcore', category: 'character', icon: 'cloud-rain', description: 'Smooth, dark and spacious', colors: ['#6366f1', '#94a3b8'] }, { speed: 0.76, gainDb: -5, bass: 4, mid: -1.5, treble: -2, reverb: 54, echo: 0, stereoWidth: 132, lowPassEnabled: true, lowPassFrequency: 15200, compressorEnabled: true, compressorThreshold: -20, compressorRatio: 2.3 }),
    lofi: factoryPreset({ label: 'Lo-Fi', category: 'character', icon: 'coffee', description: 'Warm tape and soft highs', colors: ['#f59e0b', '#84cc16'] }, { speed: 0.92, pitch: -1, fineTune: -14, gainDb: -4, bass: 5, mid: -2, treble: -5, pan: -5, reverb: 22, echo: 7, stereoWidth: 88, distortionDrive: 14, distortionMix: 16, highPassEnabled: true, highPassFrequency: 55, lowPassEnabled: true, lowPassFrequency: 11500, compressorEnabled: true, compressorThreshold: -22, compressorRatio: 2.2, advancedEq: presetEq([{ enabled: true, gain: 2 }, { enabled: true, gain: -1.5 }, {}, {}, { enabled: true, gain: -3 }]) }),
    vaporwave: factoryPreset({ label: 'Vaporwave', category: 'character', icon: 'sunset', description: 'Wide retro dream drift', colors: ['#ff56c7', '#22d3ee'] }, { speed: 0.8, pitch: -4, fineTune: -18, gainDb: -5, bass: 4, mid: -1, pan: 10, reverb: 48, echo: 18, stereoWidth: 155, lowPassEnabled: true, lowPassFrequency: 15500, compressorEnabled: true, compressorThreshold: -18, compressorRatio: 2.2, advancedEq: presetEq([{ enabled: true, gain: 2 }, {}, { enabled: true, gain: -1 }, {}, { enabled: true, gain: 1.5 }]) }),
    phonecall: factoryPreset({ label: 'Phone Call', category: 'essential', icon: 'radio', description: 'Focused narrow-band voice', colors: ['#10b981', '#facc15'] }, { pitch: 1.5, gainDb: -3, mid: 4, treble: 3, vocalBoost: 34, stereoWidth: 35, distortionDrive: 8, distortionMix: 8, highPassEnabled: true, highPassFrequency: 320, lowPassEnabled: true, lowPassFrequency: 3900, compressorEnabled: true, compressorThreshold: -24, compressorRatio: 4, advancedEq: presetEq([{}, { enabled: true, frequency: 650, gain: 2 }, { enabled: true, frequency: 1400, gain: 3 }, { enabled: true, frequency: 2800, gain: 2 }, {}]) }),
    underwater: factoryPreset({ label: 'Underwater', category: 'space', icon: 'droplets', description: 'Submerged low-pass haze', colors: ['#0284c7', '#22d3ee'] }, { speed: 0.85, pitch: -5, gainDb: -8, bass: 8, mid: -4, treble: -12, pan: -6, reverb: 72, reverbDecay: 1.8, echo: 24, stereoWidth: 132, lowPassEnabled: true, lowPassFrequency: 420, compressorEnabled: true, compressorThreshold: -20, compressorRatio: 3, advancedEq: presetEq([{ enabled: true, gain: 4 }, { enabled: true, gain: -2 }, {}, {}, { enabled: true, gain: -6 }]) }),
    hyperpop: factoryPreset({ label: 'Hyperpop', category: 'extreme', icon: 'sparkles', description: 'Polished, loud and electric', colors: ['#f43f5e', '#a855f7'] }, { speed: 1.15, pitch: 4, fineTune: 16, gainDb: -7, bass: 3, mid: 2, treble: 7, reverb: 14, stereoWidth: 132, distortionDrive: 13, distortionMix: 11, compressorEnabled: true, compressorThreshold: -18, compressorRatio: 5, advancedEq: presetEq([{ enabled: true, gain: 1.5 }, {}, { enabled: true, gain: 1 }, { enabled: true, gain: 3 }, { enabled: true, gain: 2.5 }]) }),
    cinematic: factoryPreset({ label: 'Cinematic', category: 'space', icon: 'clapperboard', description: 'Large dramatic soundstage', colors: ['#f97316', '#7c3aed'] }, { speed: 0.92, pitch: -2, gainDb: -7, bass: 8, mid: -1, treble: 2, reverb: 54, stereoWidth: 165, compressorEnabled: true, compressorThreshold: -16, compressorRatio: 3, advancedEq: presetEq([{ enabled: true, gain: 3 }, { enabled: true, gain: -1 }, {}, { enabled: true, gain: 2 }, { enabled: true, gain: 1 }]) }),
    dreamscape: factoryPreset({ label: 'Dreamscape', category: 'space', icon: 'moon-star', description: 'Airy, soft and extra wide', colors: ['#818cf8', '#f0abfc'] }, { speed: 0.82, pitch: -3, fineTune: -8, gainDb: -6, bass: 2, treble: 2, pan: 8, reverb: 74, echo: 8, stereoWidth: 178, highPassEnabled: true, highPassFrequency: 45, advancedEq: presetEq([{ enabled: true, gain: -1 }, {}, { enabled: true, gain: -1 }, { enabled: true, gain: 2 }, { enabled: true, gain: 2.5 }]) }),
    cathedral: factoryPreset({ label: 'Cathedral', category: 'space', icon: 'landmark', description: 'Huge clean sacred space', colors: ['#fbbf24', '#a78bfa'] }, { gainDb: -8, bass: 1, mid: 1, treble: 4, reverb: 90, stereoWidth: 175, highPassEnabled: true, highPassFrequency: 65, compressorEnabled: true, compressorThreshold: -17, compressorRatio: 2, advancedEq: presetEq([{ enabled: true, gain: -1 }, {}, { enabled: true, gain: 1 }, { enabled: true, gain: 2 }, { enabled: true, gain: 2 }]) }),
    subterranean: factoryPreset({ label: 'Subterranean', category: 'extreme', icon: 'chevrons-down', description: 'Controlled seismic low end', colors: ['#ef4444', '#581c87'] }, { speed: 0.68, pitch: -7, gainDb: -10, bass: 14, mid: -5, treble: -9, reverb: 16, stereoWidth: 112, distortionDrive: 18, distortionMix: 14, lowPassEnabled: true, lowPassFrequency: 10500, compressorEnabled: true, compressorThreshold: -22, compressorRatio: 5, advancedEq: presetEq([{ enabled: true, gain: 6 }, { enabled: true, gain: -3 }, {}, {}, { enabled: true, gain: -4 }]) }),
    crystal: factoryPreset({ label: 'Crystal', category: 'character', icon: 'gem', description: 'Detailed highs without harshness', colors: ['#67e8f9', '#c4b5fd'] }, { speed: 1.05, pitch: 5, fineTune: 14, gainDb: -6, bass: -2, mid: 1, treble: 8, pan: 5, reverb: 32, stereoWidth: 145, compressorEnabled: true, compressorThreshold: -15, compressorRatio: 2.4, advancedEq: presetEq([{ enabled: true, gain: -2 }, {}, { enabled: true, gain: 1 }, { enabled: true, gain: 3 }, { enabled: true, gain: 3 }]) }),
    alienradio: factoryPreset({ label: 'Alien Radio', category: 'extreme', icon: 'satellite', description: 'Animated sci-fi transmission', colors: ['#84cc16', '#22d3ee'] }, { speed: 1.1, pitch: 7, fineTune: 36, gainDb: -8, mid: 3, treble: 6, pan: -16, reverb: 14, eightD: true, eightDSpeed: 3.6, stereoWidth: 158, distortionDrive: 28, distortionMix: 23, highPassEnabled: true, highPassFrequency: 220, lowPassEnabled: true, lowPassFrequency: 7400, compressorEnabled: true, compressorThreshold: -20, compressorRatio: 4 }),
    tapewarmth: factoryPreset({ label: 'Tape Warmth', category: 'character', icon: 'cassette-tape', description: 'Rounded analog saturation', colors: ['#fb923c', '#eab308'] }, { speed: 0.96, pitch: -0.5, fineTune: -8, gainDb: -3, bass: 4, mid: 1, treble: -3, pan: -3, reverb: 10, stereoWidth: 92, distortionDrive: 17, distortionMix: 19, lowPassEnabled: true, lowPassFrequency: 14500, compressorEnabled: true, compressorThreshold: -20, compressorRatio: 2.4, advancedEq: presetEq([{ enabled: true, gain: 2 }, { enabled: true, gain: 1 }, {}, {}, { enabled: true, gain: -2 }]) }),
    slowedreverb: factoryPreset({ label: 'Slowed + Reverb', category: 'slowed', icon: 'cloud-moon', description: 'Natural slow spacious mix', colors: ['#8b5cf6', '#38bdf8'] }, { speed: 0.86, gainDb: -4, bass: 1.5, mid: -0.5, treble: 0.5, reverb: 43, echo: 0, stereoWidth: 134, compressorEnabled: true, compressorThreshold: -18, compressorRatio: 2.1, advancedEq: presetEq([{ enabled: true, gain: 1 }, {}, { enabled: true, gain: -0.5 }, {}, { enabled: true, gain: 0.5 }]) }),
    softslowed: factoryPreset({ label: 'Soft Slowed', category: 'slowed', icon: 'feather', description: 'Clean gentle slow ambience', colors: ['#a78bfa', '#67e8f9'] }, { speed: 0.93, gainDb: -3, bass: 0.5, treble: 0.5, reverb: 24, echo: 0, stereoWidth: 120, highPassEnabled: true, highPassFrequency: 32, advancedEq: presetEq([{}, {}, {}, { enabled: true, gain: 1 }, { enabled: true, gain: 0.5 }]) }),
    deepslowed: factoryPreset({ label: 'Deep Slowed', category: 'slowed', icon: 'moon', description: 'Smooth deep cinematic weight', colors: ['#6366f1', '#0ea5e9'] }, { speed: 0.78, gainDb: -6, bass: 4, mid: -1.5, treble: -1.5, reverb: 55, echo: 0, stereoWidth: 144, lowPassEnabled: true, lowPassFrequency: 15800, compressorEnabled: true, compressorThreshold: -20, compressorRatio: 2.7, advancedEq: presetEq([{ enabled: true, gain: 2.5 }, { enabled: true, gain: -1 }, {}, {}, { enabled: true, gain: -0.5 }]) }),
    ultraslowed: factoryPreset({ label: 'Ultra Slowed', category: 'slowed', icon: 'cloud-fog', description: 'Deep enveloping slow motion', colors: ['#4f46e5', '#7dd3fc'] }, { speed: 0.7, gainDb: -8, bass: 5, mid: -2, treble: -2, reverb: 68, echo: 0, stereoWidth: 156, lowPassEnabled: true, lowPassFrequency: 13500, compressorEnabled: true, compressorThreshold: -22, compressorRatio: 3.2, advancedEq: presetEq([{ enabled: true, gain: 2.5 }, { enabled: true, gain: -1.5 }, {}, {}, { enabled: true, gain: -1.5 }]) }),
    vocalboost: factoryPreset({ label: 'Vocal Boost', category: 'voice', icon: 'mic-2', description: 'Present vocals with clean dynamics', colors: ['#ec4899', '#22d3ee'] }, { gainDb: -3, bass: -2, mid: 2, treble: 2, vocalBoost: 72, stereoWidth: 105, highPassEnabled: true, highPassFrequency: 75, compressorEnabled: true, compressorThreshold: -20, compressorRatio: 2.8, advancedEq: presetEq([{ enabled: true, gain: -2 }, { enabled: true, gain: -1 }, { enabled: true, frequency: 1600, gain: 2 }, { enabled: true, frequency: 4200, gain: 3 }, {}]) }),
    podcast: factoryPreset({ label: 'Podcast', category: 'voice', icon: 'podcast', description: 'Clear consistent spoken voice', colors: ['#14b8a6', '#8b5cf6'] }, { gainDb: -2, bass: -3, mid: 2, treble: 1, vocalBoost: 60, stereoWidth: 90, highPassEnabled: true, highPassFrequency: 75, lowPassEnabled: true, lowPassFrequency: 16500, compressorEnabled: true, compressorThreshold: -23, compressorRatio: 3.8, advancedEq: presetEq([{ enabled: true, gain: -2 }, { enabled: true, frequency: 280, gain: -2 }, { enabled: true, frequency: 1500, gain: 2 }, { enabled: true, frequency: 3800, gain: 2 }, {}]) }),
  };

  // Undo budgets follow the device. The original audio costs nothing extra to
  // keep, because Original/Modified needs it anyway.
  function createHistory() {
    const budgets = Device.budgets;
    return new Core.AudioHistory({
      maxEntries: 12, maxBytes: budgets.history, maxSingleBytes: budgets.singleStep, cloneBuffers: false,
      sizeOf: (buffer) => (state.originalBuffer && buffer.native === state.originalBuffer ? 0 : Core.bufferByteLength(buffer)),
    });
  }

  const state = {
    originalData: null, workingData: null, originalBuffer: null, workingBuffer: null,
    clipboard: null, selection: null, playhead: 0, zoom: 1, compareMode: 'modified',
    effects: defaultEffects(), history: createHistory(),
    file: null, activePreset: 'normal', userPresets: [], lastEffectKeys: [], draggingSelection: false,
    pointerStartX: 0, pointerStartTime: 0, animationFrame: 0, transportRestartTimer: 0,
    lastSection: 'basic', loading: false, exporting: false, editorMode: 'simple',
    vibeColors: ['#8b5cf6', '#22d3ee'], cover: null, coverUrl: '', fileMetadata: {}, metadataToken: 0, seeking: false, previewPlayhead: 0, cleanBass: false, clipHintShown: false, loop: false, recorder: null, recordChunks: [], recordStream: null, recordTimer: 0, recordStartedAt: 0, pendingTrackMode: 'overlay', spectrumLevels: null, spectrumFrame: 0,
  };

  let engine;
  let canvas;
  let canvasContext;
  let waveformBaseCanvas;
  let waveformCacheKey = '';
  let waveformPeaks;
  let waveformPeakCacheKey = '';
  let waveformScrollFrame = 0;

  function normalizeEffects(input) {
    const defaults = defaultEffects();
    const source = input && typeof input === 'object' ? input : {};
    Object.keys(defaults).forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) defaults[key] = JSON.parse(JSON.stringify(source[key]));
    });
    return defaults;
  }

  function formatTime(seconds, precise) {
    const value = Math.max(0, Number(seconds) || 0);
    const minutes = Math.floor(value / 60);
    const wholeSeconds = Math.floor(value % 60);
    if (!precise) return `${minutes}:${String(wholeSeconds).padStart(2, '0')}`;
    const milliseconds = Math.floor((value % 1) * 1000);
    return `${minutes}:${String(wholeSeconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`;
  }

  function showMessage(text, type, timeout) {
    const element = $('appMessage');
    if (!element) return;
    element.hidden = !text;
    element.textContent = text || '';
    element.dataset.type = type || 'info';
    clearTimeout(showMessage.timer);
    if (text && timeout !== 0) showMessage.timer = setTimeout(() => { element.hidden = true; }, timeout || 5000);
  }

  // Browsers report running out of memory in several unhelpful ways.
  function friendlyError(error, fallback) {
    const text = String(error && error.message || '');
    if (error instanceof RangeError || /allocation|out of memory|not enough memory|createBuffer/i.test(`${error && error.name} ${text}`)) {
      Device.forceLite();
      return 'This device ran out of memory for this step. Your project is still open. Close other tabs, trim the track or try a shorter one.';
    }
    return text || fallback;
  }

  // Long work that can be stopped shows a Cancel button.
  function setCancel(action) {
    const button = $('processingCancelBtn');
    button.hidden = !action;
    button.onclick = action ? () => { button.hidden = true; $('processingText').textContent = 'Cancelling...'; action(); } : null;
  }

  function setProcessing(active, text, percent) {
    state.loading = active && !state.exporting;
    // setProcessing(false, 'Done text') closes the ring and draws its checkmark
    // before the overlay goes away; the editor is usable again immediately.
    const overlay = $('processingOverlay');
    const done = !active && Boolean(text);
    const value = done ? 100 : Number.isFinite(percent) ? percent : 0;
    clearTimeout(setProcessing.timer);
    overlay.hidden = !active && !done;
    overlay.classList.toggle('done', done);
    if (done) setProcessing.timer = setTimeout(() => { overlay.hidden = true; overlay.classList.remove('done'); }, 1500);
    $('processingText').textContent = text || 'Processing audio...';
    $('processingProgress').value = value;
    $('progressRing').style.setProperty('--ring', String(value));
    document.body.classList.toggle('is-processing', active);
    document.body.setAttribute('aria-busy', String(Boolean(active)));
    if (!active) setCancel(null);
  }

  // A view over an AudioBuffer, without copying it. Browsers may hand out new
  // arrays after playback (the old ones become empty), so check before reusing.
  function nativeToData(buffer) {
    let channels = null;
    return {
      sampleRate: buffer.sampleRate,
      native: buffer,
      get channels() {
        if (!channels || channels[0].length !== buffer.length) channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
        return channels;
      },
    };
  }

  function dataToNative(data) {
    if (data.native) return data.native;
    Core.assertBufferData(data);
    const context = engine.context.rawContext;
    const channels = data.channels;
    const buffer = context.createBuffer(channels.length, channels[0].length, data.sampleRate);
    // Edited audio is new and only needed here: let go of each channel as soon
    // as it is copied, so both copies never exist in full.
    for (let index = 0; index < channels.length; index++) { buffer.copyToChannel(channels[index], index); channels[index] = null; }
    return buffer;
  }

  function currentDuration() { return state.workingData ? Core.bufferDuration(state.workingData) : 0; }
  function isBusy() { return state.loading || state.exporting || state.aiRunning; }
  function showBusyMessage() {
    showMessage(state.aiRunning ? 'Wait for the AI to finish, or cancel it.' : state.exporting ? 'Wait for the export to finish.' : 'Wait for the current operation to finish.', 'error', 2500);
  }
  function playbackDuration() {
    return state.compareMode === 'original' && state.originalBuffer ? state.originalBuffer.duration : currentDuration();
  }

  function currentSnapshot(label) {
    return { buffer: state.workingData, selection: state.selection, playhead: state.playhead, label: label || '' };
  }

  function restoreSnapshot(snapshot) {
    if (!snapshot) return;
    engine.stop();
    const tag = snapshot.buffer.stemMix; const { transcript } = snapshot.buffer;
    state.workingBuffer = dataToNative(snapshot.buffer);
    state.workingData = nativeToData(state.workingBuffer);
    state.workingData.stemMix = tag; state.workingData.transcript = transcript;
    state.selection = Core.normalizeSelection(snapshot.selection, currentDuration());
    state.playhead = Core.clamp(snapshot.playhead, 0, currentDuration());
    engine.setWorkingBuffer(state.workingBuffer);
    updateAfterBufferChange();
  }

  function setWorkingData(data, selection, playhead) {
    Core.assertBufferData(data);
    engine.stop();
    const duration = Core.bufferDuration(data);
    state.workingBuffer = dataToNative(data);
    state.workingData = nativeToData(state.workingBuffer);
    state.selection = Core.normalizeSelection(selection, duration);
    state.playhead = Core.clamp(playhead, 0, duration);
    engine.setWorkingBuffer(state.workingBuffer);
    updateAfterBufferChange();
  }

  function performEdit(label, operation, allowWhileProcessing) {
    if (isBusy() && !allowWhileProcessing) return showBusyMessage();
    if (!state.workingData) return showMessage('Load an audio file first.', 'error');
    // Stop first: some browsers copy the audio while it plays.
    engine.stop();
    try {
      const previous = currentSnapshot(label);
      const result = operation();
      if (!result || !result.buffer) throw new Error('The edit did not produce audio.');
      state.history.push(previous, result.buffer);
      const transcript = followTranscript(previous.buffer, result);
      setWorkingData(result.buffer, result.selection, result.playhead);
      state.workingData.transcript = transcript;
      updateHistoryButtons();
      showMessage(`${label} applied.`, 'success', 2500);
    } catch (error) {
      showMessage(friendlyError(error, `Could not apply ${label}.`), 'error', 0);
    }
  }

  // The transcript goes along with edits that say what time they took out, and
  // with those that leave every sound where it was. Others drop it.
  function followTranscript(before, result) {
    if (result.transcript) return result.transcript;
    const old = before.transcript; const words = window.AudioEditorTranscript;
    if (!old || !words) return undefined;
    if (result.removed) return { ...old, words: result.removed.reduceRight((list, [from, to]) => words.removeTime(list, from, to), old.words) };
    return !result.moved && result.buffer.channels[0].length === before.channels[0].length ? old : undefined;
  }

  async function performHeavyEdit(label, operation) {
    if (isBusy()) return showBusyMessage();
    setProcessing(true, `${label}...`, 25);
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    try { performEdit(label, operation, true); } finally { setProcessing(false); }
  }

  function updateHistoryButtons() {
    $('undoBtn').disabled = !state.history.canUndo;
    $('redoBtn').disabled = !state.history.canRedo;
  }

  function updateAfterBufferChange() {
    waveformBaseCanvas = null;
    waveformCacheKey = '';
    waveformPeaks = null;
    waveformPeakCacheKey = '';
    $('totalTime').textContent = formatTime(playbackDuration());
    $('fileDuration').textContent = formatTime(currentDuration());
    updateProgress(state.playhead);
    updateSelectionUI();
    resizeWaveform();
    scheduleSilenceAnalysis();
    scheduleMusicAnalysis();
    syncLoopRegion();
    if (aiTools) aiTools.refresh();
    queueSave(true);
  }

  // Playback moves the seek bar without an event: only its value and fill change.
  function setSeekBar(time, duration) {
    const bar = $('progressBar');
    const max = Math.max(0.001, duration || 0);
    if (Number(bar.max) !== max) bar.max = String(max);
    const value = Core.clamp(time, 0, max);
    if (Math.abs(Number(bar.value) - value) < 0.004) return;
    bar.value = String(value);
    bar.setAttribute('aria-valuetext', `${formatTime(value)} of ${formatTime(duration)}`);
    updateRangeFill(bar);
  }

  let lastSeekMove = 0;
  function updateProgress(time) {
    const duration = playbackDuration();
    state.playhead = Core.clamp(time, 0, duration);
    // Each move paints the bar again, so Performance Mode moves it less often.
    const now = performance.now();
    if (!state.seeking && (!Device.lite || !engine.playing || now - lastSeekMove > 500)) { lastSeekMove = now; setSeekBar(state.playhead, duration); }
    $('currentTime').textContent = formatTime(state.playhead);
    drawWaveform();
  }

  function setPlayIcon(playing) {
    Motion.swapIcon($('playIcons'), playing ? 'pause' : 'play');
    $('playBtn').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('navPlayBtn').setAttribute('aria-label', playing ? 'Pause' : 'Play'); Motion.swapIcon($('navPlayIcons'), playing ? 'pause' : 'play');
  }

  let playerInView = true;
  function watchPlayer() {
    if (!('IntersectionObserver' in window)) return;
    new IntersectionObserver((entries) => {
      playerInView = entries[entries.length - 1].isIntersecting || !state.workingBuffer;
      if (playerInView && state.workingBuffer) updateProgress(engine.playing ? engine.currentOffset() : state.playhead);
    }).observe(document.querySelector('.player-section'));
  }

  function playbackLoop() {
    cancelAnimationFrame(state.animationFrame);
    let lastDraw = 0;
    const tick = () => {
      if (!engine.playing) { setPlayIcon(false); fadeSpectrum(); return; }
      const offset = engine.currentOffset();
      // The playhead moves a pixel or two per second: 30 updates are plenty,
      // and Performance Mode needs only 12.
      const now = performance.now();
      if (now - lastDraw >= (Device.lite ? 80 : 32)) {
        lastDraw = now;
        // Nothing to draw while the player is scrolled out of view.
        if (playerInView) { updateProgress(offset); keepPlayheadVisible(); drawSpectrum(true); } else state.playhead = Core.clamp(offset, 0, playbackDuration());
      }
      if (!state.loop && offset >= playbackDuration() - 0.01) {
        engine.stop();
        updateProgress(0);
        setPlayIcon(false);
        return;
      }
      state.animationFrame = requestAnimationFrame(tick);
    };
    state.animationFrame = requestAnimationFrame(tick);
  }

  async function togglePlayback() {
    if (!state.workingBuffer) return showMessage('Load an audio file first.', 'error');
    try {
      if (engine.playing) {
        state.playhead = engine.pause();
        setPlayIcon(false);
        updateProgress(state.playhead);
      } else {
        if (state.playhead >= playbackDuration() - 0.01) state.playhead = 0;
        await engine.play(state.playhead);
        resyncPlaybackUI();
      }
    } catch (error) {
      setPlayIcon(false);
      showMessage(error.message || 'Audio playback could not start.', 'error', 0);
    }
  }

  function seekTo(time, resume) {
    const wasPlaying = engine.playing;
    engine.stop(false);
    updateProgress(Core.clamp(time, 0, playbackDuration()));
    engine.startedOffset = state.playhead;
    if (resume || wasPlaying) engine.play(state.playhead).then(resyncPlaybackUI).catch((error) => { setPlayIcon(false); showMessage(error.message, 'error'); });
  }

  function compare(mode) {
    if (!state.workingBuffer) return;
    const wasPlaying = engine.playing;
    const position = wasPlaying ? engine.currentOffset() : state.playhead;
    engine.stop(false);
    state.compareMode = mode === 'original' ? 'original' : 'modified';
    engine.setCompareMode(state.compareMode);
    $('compareOriginalBtn').classList.toggle('active', state.compareMode === 'original');
    $('compareModifiedBtn').classList.toggle('active', state.compareMode === 'modified');
    $('compareOriginalBtn').setAttribute('aria-pressed', String(state.compareMode === 'original'));
    $('compareModifiedBtn').setAttribute('aria-pressed', String(state.compareMode === 'modified'));
    $('totalTime').textContent = formatTime(playbackDuration());
    updateProgress(Math.min(position, playbackDuration()));
    if (wasPlaying) engine.play(state.playhead).then(resyncPlaybackUI).catch((error) => { setPlayIcon(false); showMessage(error.message, 'error'); });
  }

  // Reading a custom property forces a style pass, so colours are looked up at
  // most a few times a second instead of several times per frame.
  const colourCache = new Map();
  function themeColour(name, fallback) {
    const now = performance.now();
    const saved = colourCache.get(name);
    if (saved && now - saved.at < 160) return saved.value;
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
    colourCache.set(name, { value, at: now });
    return value;
  }

  const canvasScale = () => Math.min(window.devicePixelRatio || 1, Device.lite ? 1.5 : 2);

  function resizeWaveform() {
    if (!canvas || !state.workingData) return;
    const scroll = $('waveformScroll');
    const viewportWidth = Math.max(1, scroll.clientWidth || 300);
    const logicalWidth = Math.max(viewportWidth, Math.round(viewportWidth * state.zoom));
    const logicalHeight = Math.max(180, Math.min(260, Math.round(logicalWidth * 0.18)));
    const dpr = canvasScale();
    $('waveformStage').style.width = `${logicalWidth}px`;
    canvas.style.width = `${viewportWidth}px`;
    canvas.style.height = `${logicalHeight}px`;
    canvas.width = Math.round(viewportWidth * dpr);
    canvas.height = Math.round(logicalHeight * dpr);
    canvasContext.setTransform(dpr, 0, 0, dpr, 0, 0);
    waveformCacheKey = '';
    drawWaveform();
  }

  function buildWaveformPeaks(totalWidth) {
    const channels = state.workingData.channels;
    const samples = channels[0].length;
    const bucketCount = Math.min(65536, Math.max(1, Math.ceil(totalWidth)));
    const minimums = new Float32Array(bucketCount);
    const maximums = new Float32Array(bucketCount);
    minimums.fill(1);
    maximums.fill(-1);
    const step = samples / bucketCount;
    for (let bucket = 0; bucket < bucketCount; bucket++) {
      const start = Math.floor(bucket * step);
      const end = Math.min(samples, Math.max(start + 1, Math.floor((bucket + 1) * step)));
      const scanStep = Math.max(1, Math.floor((end - start) / 120));
      for (let frame = start; frame < end; frame += scanStep) {
        let sample = 0;
        for (let channel = 0; channel < channels.length; channel++) sample += channels[channel][frame] / channels.length;
        minimums[bucket] = Math.min(minimums[bucket], sample);
        maximums[bucket] = Math.max(maximums[bucket], sample);
      }
    }
    waveformPeaks = { minimums, maximums, bucketCount, totalWidth };
    waveformPeakCacheKey = `${totalWidth}:${samples}:${state.workingData.sampleRate}`;
  }

  function buildWaveformBase(width, height, totalWidth, scrollLeft) {
    const dpr = canvasScale();
    if (!waveformBaseCanvas) waveformBaseCanvas = document.createElement('canvas');
    const bitmapWidth = Math.round(width * dpr);
    const bitmapHeight = Math.round(height * dpr);
    if (waveformBaseCanvas.width !== bitmapWidth) waveformBaseCanvas.width = bitmapWidth;
    if (waveformBaseCanvas.height !== bitmapHeight) waveformBaseCanvas.height = bitmapHeight;
    const context = waveformBaseCanvas.getContext('2d');
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    const center = height / 2;
    const pixels = Math.max(1, Math.floor(width));
    const peakKey = `${totalWidth}:${state.workingData.channels[0].length}:${state.workingData.sampleRate}`;
    if (!waveformPeaks || waveformPeakCacheKey !== peakKey) buildWaveformPeaks(totalWidth);
    const gradient = context.createLinearGradient(-scrollLeft, 0, totalWidth - scrollLeft, 0);
    const primary = themeColour('--vibe-primary', '#8b5cf6');
    const secondary = themeColour('--vibe-secondary', '#22d3ee');
    gradient.addColorStop(0, primary); gradient.addColorStop(1, secondary);
    context.strokeStyle = gradient;
    context.lineWidth = Math.max(1, 1.15 / Math.sqrt(state.zoom));
    context.beginPath();
    for (let x = 0; x < pixels; x++) {
      const globalX = Core.clamp(scrollLeft + x, 0, Math.max(0, totalWidth - 1));
      const bucket = Math.min(waveformPeaks.bucketCount - 1, Math.floor(globalX / totalWidth * waveformPeaks.bucketCount));
      const min = waveformPeaks.minimums[bucket];
      const max = waveformPeaks.maximums[bucket];
      context.moveTo(x + .5, center + min * center * .88);
      context.lineTo(x + .5, center + max * center * .88);
    }
    context.stroke();
    waveformCacheKey = `${width}:${height}:${totalWidth}:${Math.round(scrollLeft)}:${waveformPeakCacheKey}`;
  }

  function drawWaveform() {
    if (!canvasContext || !canvas) return;
    const width = parseFloat(canvas.style.width) || canvas.clientWidth;
    const height = parseFloat(canvas.style.height) || canvas.clientHeight;
    const scroll = $('waveformScroll');
    const totalWidth = Math.max(width, $('waveformStage').clientWidth);
    const scrollLeft = scroll.scrollLeft;
    canvasContext.clearRect(0, 0, width, height);
    canvasContext.fillStyle = themeColour('--surface-waveform', 'rgba(9,10,18,.75)');
    canvasContext.fillRect(0, 0, width, height);
    if (!state.workingData) return;
    const key = `${width}:${height}:${totalWidth}:${Math.round(scrollLeft)}:${totalWidth}:${state.workingData.channels[0].length}:${state.workingData.sampleRate}`;
    if (!waveformBaseCanvas || waveformCacheKey !== key) buildWaveformBase(width, height, totalWidth, scrollLeft);
    const selection = Core.normalizeSelection(state.selection, currentDuration());
    if (selection) {
      const start = Core.timeToX(selection.start, currentDuration(), totalWidth) - scrollLeft;
      const end = Core.timeToX(selection.end, currentDuration(), totalWidth) - scrollLeft;
      canvasContext.fillStyle = 'rgba(139,92,246,.22)';
      canvasContext.fillRect(start, 0, end - start, height);
      canvasContext.strokeStyle = 'rgba(167,139,250,.9)';
      canvasContext.lineWidth = 1;
      canvasContext.strokeRect(start + .5, .5, Math.max(0, end - start - 1), height - 1);
    }
    canvasContext.drawImage(waveformBaseCanvas, 0, 0, waveformBaseCanvas.width, waveformBaseCanvas.height, 0, 0, width, height);
    const playheadX = Core.timeToX(Math.min(state.playhead, currentDuration()), currentDuration(), totalWidth) - scrollLeft;
    canvasContext.strokeStyle = '#ffffff'; canvasContext.lineWidth = 1.5;
    canvasContext.beginPath(); canvasContext.moveTo(playheadX, 0); canvasContext.lineTo(playheadX, height); canvasContext.stroke();
    canvasContext.fillStyle = '#ffffff'; canvasContext.beginPath(); canvasContext.arc(playheadX, 7, 4, 0, Math.PI * 2); canvasContext.fill();
  }

  function pointerTime(event) {
    const rect = canvas.getBoundingClientRect();
    const x = $('waveformScroll').scrollLeft + event.clientX - rect.left;
    return Core.xToTime(x, currentDuration(), $('waveformStage').clientWidth);
  }

  function updateSelectionUI() {
    const selection = Core.normalizeSelection(state.selection, currentDuration());
    $('selectionStart').textContent = formatTime(selection ? selection.start : 0, true);
    $('selectionEnd').textContent = formatTime(selection ? selection.end : 0, true);
    $('selectionDuration').textContent = formatTime(selection ? selection.duration : 0, true);
    $('clearSelectionBtn').disabled = !selection;
    ['trimBtn', 'cutBtn', 'copyBtn', 'deleteBtn'].forEach((id) => { $(id).disabled = !selection; });
    $('pasteBtn').disabled = !state.clipboard;
    drawWaveform();
    if (!state.draggingSelection) syncLoopRegion();
  }

  function keepPlayheadVisible() {
    if (state.zoom <= 1) return;
    const scroll = $('waveformScroll');
    const stageWidth = $('waveformStage').clientWidth;
    const x = Core.timeToX(state.playhead, currentDuration(), stageWidth);
    const leftGuard = scroll.scrollLeft + scroll.clientWidth * .18;
    const rightGuard = scroll.scrollLeft + scroll.clientWidth * .82;
    if (x < leftGuard || x > rightGuard) scroll.scrollTo({ left: Math.max(0, x - scroll.clientWidth * .35), behavior: 'smooth' });
  }

  function updateZoom(value) {
    state.zoom = Core.clamp(value, 1, 12);
    Motion.odometer($('zoomValue'), `${Math.round(state.zoom * 100)}%`);
    resizeWaveform();
    keepPlayheadVisible();
  }

  function updateRangeFill(input) {
    // The studio's sliders draw their own fill, in percent (studio/ui.js).
    if (!input || input.type !== 'range' || input.closest('.st-slider')) return;
    const min = Number(input.min); const max = Number(input.max); const value = Number(input.value);
    input.style.setProperty('--to', String(max === min ? 0 : (value - min) / (max - min)));
  }
  document.addEventListener('input', (event) => updateRangeFill(event.target));
  document.querySelectorAll('.slider > input').forEach(updateRangeFill);

  const syncRangeVisual = updateRangeFill;

  function syncSpeedShortcuts() {
    const speed = Number(state.effects.speed);
    document.querySelectorAll('[data-speed-value]').forEach((button) => {
      const active = Math.abs(Number(button.dataset.speedValue) - speed) < 0.005;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function formatPan(value) { return value === 0 ? 'Center' : `${Math.abs(value)}% ${value < 0 ? 'Left' : 'Right'}`; }

  const EFFECT_BINDINGS = [
    ['speedSlider', 'speed', 'speedValue', (v) => `${v.toFixed(2)}x`, 'transport'],
    ['pitchSlider', 'pitch', 'pitchValue', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} st`, 'transport'],
    ['fineTuneSlider', 'fineTune', 'fineTuneValue', (v) => `${v > 0 ? '+' : ''}${Math.round(v)} cents`, 'transport'],
    ['volumeSlider', 'volume', 'volumeValue', (v) => `${Math.round(v)}%`, 'basic'],
    ['gainSlider', 'gainDb', 'gainValue', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`, 'basic'],
    ['bassSlider', 'bass', 'bassValue', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`, 'basic'],
    ['midSlider', 'mid', 'midValue', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`, 'basic'],
    ['trebleSlider', 'treble', 'trebleValue', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`, 'basic'],
    ['reverbSlider', 'reverb', 'reverbValue', (v) => `${Math.round(v)}%`, 'basic'],
    ['echoSlider', 'echo', 'echoValue', (v) => `${Math.round(v)}%`, 'basic'],
    ['panSlider', 'pan', 'panValue', formatPan, 'basic'],
    ['eightDSpeed', 'eightDSpeed', 'eightDSpeedValue', (v) => v.toFixed(1), 'basic'],
    ['vocalBoostSlider', 'vocalBoost', 'vocalBoostValue', (v) => `${Math.round(v)}%`, 'advanced'],
    ['stereoWidthSlider', 'stereoWidth', 'stereoWidthValue', (v) => `${Math.round(v)}%`, 'advanced'],
    ['distortionDriveSlider', 'distortionDrive', 'distortionDriveValue', (v) => `${Math.round(v)}%`, 'advanced'],
    ['distortionMixSlider', 'distortionMix', 'distortionMixValue', (v) => `${Math.round(v)}%`, 'advanced'],
    ['highPassFrequency', 'highPassFrequency', 'highPassFrequencyValue', (v) => `${Math.round(v)} Hz`, 'advanced'],
    ['lowPassFrequency', 'lowPassFrequency', 'lowPassFrequencyValue', (v) => `${Math.round(v)} Hz`, 'advanced'],
    ['compressorThreshold', 'compressorThreshold', 'compressorThresholdValue', (v) => `${Math.round(v)} dB`, 'advanced'],
    ['compressorRatio', 'compressorRatio', 'compressorRatioValue', (v) => `${v.toFixed(1)}:1`, 'advanced'],
  ];

  function updateResetEffectButton() {
    const button = $('resetEffectBtn');
    if (button) button.disabled = !state.lastEffectKeys.length;
  }

  function markCustom(section, effectKeys) {
    state.lastSection = section || state.lastSection;
    state.lastEffectKeys = Array.isArray(effectKeys) ? effectKeys.slice() : [];
    state.activePreset = 'custom';
    $('activePresetName').textContent = 'Custom';
    document.querySelectorAll('.preset-btn').forEach((button) => { button.classList.remove('active'); button.setAttribute('aria-pressed', 'false'); });
    updateResetEffectButton();
  }

  function resyncPlaybackUI() {
    if (engine.playing) { setPlayIcon(true); playbackLoop(); } else { setPlayIcon(false); }
  }

  async function rebuildGraphKeepingUI() {
    await engine.rebuildGraph();
    resyncPlaybackUI();
  }

  function scheduleTransportRestart() {
    clearTimeout(state.transportRestartTimer);
    engine.updateTransportEffectState(state.effects);
  }

  function bindEffectControls() {
    EFFECT_BINDINGS.forEach(([inputId, key, outputId, formatter, section]) => {
      const input = $(inputId);
      input.addEventListener('input', (event) => {
        if (!event.isTrusted) return;
        if (isBusy()) { syncEffectsToUI(); return showBusyMessage(); }
        state.effects[key] = Number(input.value);
        Motion.odometer($(outputId), formatter(state.effects[key]));
        updateRangeFill(input);
        markCustom(section === 'advanced' ? 'advanced' : 'basic', [key]);
        if (key === 'speed') syncSpeedShortcuts();
        if (section === 'transport') scheduleTransportRestart();
        else engine.setEffectState(state.effects);
      });
    });
    document.querySelectorAll('[data-speed-value]').forEach((button) => button.addEventListener('click', () => {
      if (isBusy()) return showBusyMessage();
      const speed = Number(button.dataset.speedValue);
      $('speedSlider').value = String(speed);
      state.effects.speed = speed;
      Motion.odometer($('speedValue'), `${speed.toFixed(2)}x`);
      syncRangeVisual($('speedSlider'));
      syncSpeedShortcuts();
      markCustom('basic', ['speed']);
      scheduleTransportRestart();
    }));
    const limiterSelect = $('limiterThresholdSlider');
    limiterSelect.addEventListener('change', () => { if (isBusy()) { syncEffectsToUI(); return showBusyMessage(); } state.effects.limiterThreshold = Number(limiterSelect.value); $('limiterThresholdValue').textContent = `${limiterSelect.value} dB`; markCustom('advanced', ['limiterThreshold']); engine.setEffectState(state.effects); });
  }

  // Switches are native checkboxes. Programmatic updates dispatch 'change', which
  // moves the thumb's animation, while syncingSwitch tells the editor's own
  // handlers to ignore it.
  let syncingSwitch = false;
  function setSwitch(id, active) {
    const input = $(id);
    const value = Boolean(active);
    if (input.checked === value) return;
    input.checked = value;
    syncingSwitch = true;
    try { input.dispatchEvent(new Event('change', { bubbles: true })); } finally { syncingSwitch = false; }
  }

  function bindSwitch(id, key, options) {
    $(id).addEventListener('change', async () => {
      if (syncingSwitch) return;
      if (isBusy()) { setSwitch(id, state.effects[key]); return showBusyMessage(); }
      state.effects[key] = $(id).checked;
      if (options && options.control) $(options.control).disabled = !state.effects[key];
      markCustom(options && options.section || 'advanced', [key]);
      engine.setEffectState(state.effects);
      if (options && options.rebuild) {
        try { await rebuildGraphKeepingUI(); } catch (error) { showMessage(error.message, 'error'); }
      }
    });
  }

  function renderAdvancedEq() {
    const container = $('advancedEqBands');
    container.innerHTML = '';
    state.effects.advancedEq.forEach((band, index) => {
      const row = document.createElement('div');
      row.className = 'eq-band-row';
      row.dataset.bandId = band.id;
      row.innerHTML = `<label class="eq-enable"><input type="checkbox" ${band.enabled ? 'checked' : ''}><span>Band ${index + 1}</span></label><label>Type<select data-field="type"><option value="bell">Bell</option><option value="lowshelf">Low Shelf</option><option value="highshelf">High Shelf</option><option value="lowcut">Low Cut</option><option value="highcut">High Cut</option></select></label><label>Frequency<input data-field="frequency" type="number" min="20" max="20000" step="10" value="${band.frequency}"></label><label>Gain<input data-field="gain" type="number" min="-18" max="18" step="0.5" value="${band.gain}"></label><label>Q<input data-field="q" type="number" min="0.1" max="18" step="0.1" value="${band.q}"></label>`;
      row.querySelector('[data-field="type"]').value = band.type;
      const commit = async (rebuild) => {
        if (isBusy()) return showBusyMessage();
        band.enabled = row.querySelector('.eq-enable input').checked;
        band.type = row.querySelector('[data-field="type"]').value;
        band.frequency = Core.clamp(row.querySelector('[data-field="frequency"]').value, 20, 20000);
        band.gain = Core.clamp(row.querySelector('[data-field="gain"]').value, -18, 18);
        band.q = Core.clamp(row.querySelector('[data-field="q"]').value, .1, 18);
        row.classList.toggle('enabled', band.enabled);
        markCustom('advanced', ['advancedEq']);
        engine.setEffectState(state.effects);
        if (rebuild) await rebuildGraphKeepingUI();
      };
      row.querySelector('.eq-enable input').addEventListener('change', () => commit(true).catch((error) => showMessage(error.message, 'error')));
      row.querySelector('[data-field="type"]').addEventListener('change', () => commit(true).catch((error) => showMessage(error.message, 'error')));
      row.querySelectorAll('input[type="number"]').forEach((input) => input.addEventListener('change', () => commit(false).catch((error) => showMessage(error.message, 'error'))));
      row.classList.toggle('enabled', band.enabled);
      container.appendChild(row);
    });
  }

  function syncEffectsToUI() {
    EFFECT_BINDINGS.forEach(([inputId, key, outputId, formatter]) => {
      const input = $(inputId); input.value = state.effects[key]; Motion.odometer($(outputId), formatter(Number(state.effects[key]))); syncRangeVisual(input);
    });
    $('limiterThresholdSlider').value = String(state.effects.limiterThreshold);
    $('limiterThresholdValue').textContent = `${state.effects.limiterThreshold} dB`;
    setSwitch('eightDToggle', state.effects.eightD); $('eightDSpeed').disabled = !state.effects.eightD;
    setSwitch('highPassToggle', state.effects.highPassEnabled);
    setSwitch('lowPassToggle', state.effects.lowPassEnabled);
    setSwitch('compressorToggle', state.effects.compressorEnabled);
    setSwitch('limiterToggle', state.effects.limiterEnabled);
    syncSpeedShortcuts();
    renderAdvancedEq();
  }

  async function applyEffects(nextEffects, presetKey, label, colors, options) {
    if (isBusy() && !(options && options.allowWhileProcessing)) return showBusyMessage();
    const wasPlaying = engine.playing;
    const position = wasPlaying ? engine.currentOffset() : state.playhead;
    engine.stop(false);
    state.effects = normalizeEffects(nextEffects);
    state.activePreset = presetKey || 'custom';
    state.lastEffectKeys = [];
    engine.setEffectState(state.effects);
    syncEffectsToUI();
    $('activePresetName').textContent = label || 'Custom';
    document.querySelectorAll('.preset-btn').forEach((button) => { const active = button.dataset.preset === presetKey; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); });
    updateResetEffectButton();
    queueSave(false);
    if (colors) setColors(colors);
    try { await engine.rebuildGraph(); if (wasPlaying) { await engine.play(position); resyncPlaybackUI(); } } catch (error) { setPlayIcon(false); showMessage(error.message, 'error'); }
  }

  // The light of the page follows the active preset.
  function setColors(colors) {
    state.vibeColors = colors.slice(0, 2);
    document.documentElement.style.setProperty('--vibe-primary', colors[0]);
    document.documentElement.style.setProperty('--vibe-secondary', colors[1]);
    tintPlayButton(colors[0]);
    waveformCacheKey = '';
    drawWaveform();
    clearTimeout(applyEffects.colorTimer);
    applyEffects.colorTimer = setTimeout(() => { waveformCacheKey = ''; drawWaveform(); }, 1300);
  }

  function tintPlayButton(color) {
    if (!/^#[0-9a-f]{6}$/i.test(String(color || ''))) return;
    ['playBtn', 'downloadBtn'].forEach((id) => {
      $(id).style.setProperty('--tint', color);
    });
  }

  function renderFactoryPresets() {
    const grid = $('presetsGrid');
    grid.innerHTML = '';
    Object.entries(FACTORY_PRESETS).forEach(([key, preset], index) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = `preset-btn${key === state.activePreset ? ' active' : ''}`;
      button.dataset.preset = key; button.dataset.category = preset.category; button.style.setProperty('--preset-color', preset.colors[0]); button.setAttribute('aria-pressed', String(key === state.activePreset));
      button.innerHTML = `<i data-lucide="${preset.icon}"></i><span>${preset.label}</span><small>${preset.description}</small>`;
      button.addEventListener('click', () => { applyEffects(preset, key, preset.label, preset.colors); showPresetToast(preset.label); });
      grid.appendChild(button);
    });
  }

  function showPresetToast(name) {
    $('presetToastName').textContent = name; $('presetToast').classList.add('show');
    clearTimeout(showPresetToast.timer); showPresetToast.timer = setTimeout(() => $('presetToast').classList.remove('show'), 2200);
  }

  function saveUserPresets() {
    try { localStorage.setItem(PRESET_STORAGE_KEY, Core.serializePresetCollection(state.userPresets)); } catch (error) { showMessage('The preset could not be saved in this browser.', 'error'); }
  }

  // Presets as a file. The effect chains saved in the studio go along.
  const CHAIN_STORAGE_KEY = 'audio-editor-effect-chains';
  function savedChains() { try { const list = JSON.parse(localStorage.getItem(CHAIN_STORAGE_KEY)); return Array.isArray(list) ? list : []; } catch (error) { return []; } }
  function exportPresets(only) {
    const chains = only ? [] : savedChains(); const presets = only ? [only] : state.userPresets;
    if (!presets.length && !chains.length) { tell('Save a preset first.', 'info'); return; }
    triggerDownload(new Blob([Core.serializePresetFile(presets, chains)], { type: 'application/json' }), `${only ? Core.sanitizeBaseName(only.name) : 'audio-editor'}-presets.json`);
  }
  async function readPresetFile(file) {
    const found = file && file.size < 5e6 ? Core.parsePresetFile(await file.text()) : null;
    if (!found || !(found.presets.length || found.chains.length)) { tell('This file has no Audio Editor presets.'); return; }
    const presets = Core.mergeNamed(state.userPresets, found.presets, (item) => Core.sanitizeEffectValues(item.effects)); const chains = Core.mergeNamed(savedChains(), found.chains, (item) => item.fx);
    try { localStorage.setItem(PRESET_STORAGE_KEY, Core.serializePresetCollection(presets.all)); if (chains.count) localStorage.setItem(CHAIN_STORAGE_KEY, JSON.stringify(chains.all)); } catch (error) { tell('The presets could not be saved in this browser.'); return; }
    state.userPresets = presets.all; renderUserPresets(); Icons.createIcons(); if (studioApp()) studioApp().refresh();
    const total = presets.count + chains.count; tell(!total ? 'You already have these presets.' : total === 1 ? '1 preset imported.' : `${total} presets imported.`, total ? 'success' : 'info');
  }
  function importPresets() {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
    input.addEventListener('change', () => { if (input.files[0]) readPresetFile(input.files[0]); }); input.click();
  }

  function renderUserPresets() {
    const list = $('myPresetsList'); list.innerHTML = '';
    if (!state.userPresets.length) { list.innerHTML = '<p class="empty-presets">No saved presets yet.</p>'; return; }
    state.userPresets.forEach((preset) => {
      const row = document.createElement('div'); row.className = 'my-preset-row';
      const apply = document.createElement('button'); apply.type = 'button'; apply.className = 'my-preset-apply'; apply.textContent = preset.name; apply.translate = false;
      apply.addEventListener('click', () => { applyEffects(preset.effects, preset.id, preset.name); showPresetToast(preset.name); });
      const rename = document.createElement('button'); rename.type = 'button'; rename.className = 'icon-action'; rename.setAttribute('aria-label', `Rename ${preset.name}`); rename.innerHTML = '<i data-lucide="pencil"></i>';
      rename.addEventListener('click', () => {
        const input = document.createElement('input');
        input.className = 'my-preset-rename-input';
        input.value = preset.name;
        input.maxLength = 48;
        input.setAttribute('aria-label', `Rename ${preset.name}`);
        row.replaceChild(input, apply);
        rename.hidden = true;
        remove.hidden = true;
        share.hidden = true;
        file.hidden = true;
        let finished = false;
        const finish = (save) => {
          if (finished) return;
          finished = true;
          const name = input.value.trim();
          if (save && name) {
            preset.name = name.slice(0, 48);
            saveUserPresets();
          } else if (save) {
            showMessage('Enter a preset name.', 'error');
          }
          renderUserPresets();
          Icons.createIcons();
        };
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') { event.preventDefault(); finish(true); }
          else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
        });
        input.addEventListener('blur', () => finish(true), { once: true });
        input.focus();
        input.select();
      });
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'icon-action danger'; remove.setAttribute('aria-label', `Delete ${preset.name}`); remove.innerHTML = '<i data-lucide="trash-2"></i>';
      remove.addEventListener('click', () => { state.userPresets = state.userPresets.filter((item) => item.id !== preset.id); saveUserPresets(); renderUserPresets(); Icons.createIcons(); });
      const share = document.createElement('button'); share.type = 'button'; share.className = 'icon-action'; share.setAttribute('aria-label', `Copy share link for ${preset.name}`); share.innerHTML = '<i data-lucide="link"></i>';
      share.addEventListener('click', () => copyPresetLink(preset.name, preset.effects));
      const file = document.createElement('button'); file.type = 'button'; file.className = 'icon-action'; file.setAttribute('aria-label', `Export ${preset.name}`); file.innerHTML = '<i data-lucide="download"></i>'; file.addEventListener('click', () => exportPresets(preset));
      row.append(apply, share, file, rename, remove); list.appendChild(row);
    });
  }

  function withTimeout(promise, timeoutMs, message) {
    let timeout;
    return Promise.race([promise, new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error(message)), timeoutMs); })]).finally(() => clearTimeout(timeout));
  }

  function decodeAudioDataCompat(context, arrayBuffer) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const succeed = (buffer) => { if (!settled) { settled = true; resolve(buffer); } };
      const fail = (error) => { if (!settled) { settled = true; reject(error || new Error('The browser could not decode this audio file.')); } };
      try { const result = context.decodeAudioData(arrayBuffer, succeed, fail); if (result && result.then) result.then(succeed, fail); } catch (error) { fail(error); }
    });
  }

  function isFlac(file) { return /\.flac$/i.test(file.name) || /audio\/(x-)?flac/i.test(file.type || ''); }

  async function decodeFlac(context, arrayBuffer) {
    const library = await window.AudioEditorLoader.need('flacDecoder');
    const Decoder = library && ((typeof Worker === 'function' && library.FLACDecoderWebWorker) || library.FLACDecoder);
    if (!Decoder) throw new Error('The FLAC decoder could not be loaded. Reload the page.');
    const decoder = new Decoder();
    try {
      await withTimeout(decoder.ready, 30000, 'Loading the FLAC decoder took too long.');
      const decoded = await withTimeout(decoder.decodeFile(new Uint8Array(arrayBuffer)), 120000, 'FLAC decoding took too long.');
      const channels = decoded && Array.isArray(decoded.channelData) ? decoded.channelData : [];
      const samples = channels.length ? Math.min(decoded.samplesDecoded || Infinity, ...channels.map((channel) => channel.length)) : 0;
      if (!channels.length || !samples || !decoded.sampleRate) throw new Error('No audio samples were found in this FLAC file.');
      const output = context.createBuffer(channels.length, samples, decoded.sampleRate);
      channels.forEach((channel, index) => output.copyToChannel(channel.subarray(0, samples), index));
      return output;
    } finally {
      try { if (decoder.terminate) decoder.terminate(); else if (decoder.free) decoder.free(); } catch (error) {}
    }
  }

  async function decodeFile(file, bytes) {
    const context = engine.context.rawContext;
    if (isFlac(file)) {
      setProcessing(true, 'Decoding FLAC...', 38);
      try { return await decodeFlac(context, bytes); } catch (flacError) {
        try { return await withTimeout(decodeAudioDataCompat(context, bytes), 60000, 'FLAC decoding timed out.'); } catch (nativeError) { throw new Error(`This FLAC file could not be decoded. ${flacError.message}`); }
      }
    }
    return withTimeout(decodeAudioDataCompat(context, bytes), 90000, 'Audio decoding timed out. The file may be damaged or unsupported by this browser.');
  }

  // Length of the track in seconds, read from its header without decoding it.
  function readDuration(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const probe = new Audio();
      const finish = (value) => { clearTimeout(timer); probe.onloadedmetadata = probe.onerror = null; probe.removeAttribute('src'); URL.revokeObjectURL(url); resolve(Number.isFinite(value) ? value : 0); };
      const timer = setTimeout(() => finish(0), 4000);
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => finish(probe.duration);
      probe.onerror = () => finish(0);
      probe.src = url;
    });
  }

  // Decoded audio is far larger than the file: about 23 MB per stereo minute.
  // Warn before opening something this device probably cannot hold.
  async function fitsThisDevice(file) {
    const seconds = await readDuration(file);
    const bytes = seconds * engine.context.rawContext.sampleRate * 2 * 4;
    if (bytes * 2 < Device.budgets.audioWarning) return true;
    return Dialogs.confirm({
      title: 'This track is long for this device',
      text: `It lasts ${formatTime(seconds)} and needs about ${Math.round(bytes / 1e6)} MB of memory once open, and more for each edit. The page may become slow or close.`,
      confirm: 'Open anyway', cancel: 'Choose another',
    });
  }

  function releaseAudio() {
    engine.setBuffers(null, null);
    state.originalBuffer = null; state.originalData = null; state.workingBuffer = null; state.workingData = null;
    waveformPeaks = null; waveformPeakCacheKey = ''; waveformCacheKey = '';
    $('editorWorkspace').hidden = true;
    $('uploadSection').classList.remove('has-file');
  }

  // ---------------- Videos ----------------
  // The sound of a video as an audio file, copied without encoding it again.
  async function extractSound(file, { signal, onProgress }) {
    const Media = await window.AudioEditorLoader.needVideo();
    // FLAC has its own decoder here; the rest is up to the browser.
    const canOpen = async (blob, extension) => extension === 'flac' || (await decodeAudioDataCompat(engine.context.rawContext, await blob.arrayBuffer())).length > 0;
    return Media.extract(file, { choose: Media.chooseTrack, canOpen, signal, onProgress });
  }

  async function soundOfVideo(file) {
    const controller = new AbortController();
    setProcessing(true, 'Reading the video...', 4); setCancel(() => controller.abort());
    engine.primeFromGesture();
    try {
      return await extractSound(file, { signal: controller.signal, onProgress: (share) => setProcessing(true, 'Taking the sound out of the video...', Math.round(4 + share * 94)) });
    } catch (error) {
      if (error.cancelled) showMessage('Import cancelled.', 'info', 2500); else showMessage(friendlyError(error, 'This video could not be imported.'), 'error', 0);
      return null;
    } finally { setProcessing(false); $('fileInput').value = ''; }
  }

  // `saved` is a stored project: the original file opens as usual, then the
  // edited audio and the settings are put back on top.
  async function loadAudioFile(file, saved) {
    if (state.aiRunning) return showBusyMessage();
    if (state.loading || state.exporting) return;
    if (file && /\.aepj$/i.test(file.name || '') && !saved) return openProjectFile(file);
    if (Core.isVideoFile(file) && !saved) { const sound = await soundOfVideo(file); return sound ? loadAudioFile(sound) : false; }
    if (!file || (!(file.type || '').startsWith('audio/') && !SUPPORTED_EXTENSION.test(file.name || ''))) return showMessage('Choose an audio file (MP3, WAV, FLAC, M4A, AAC or OGG) or a video (MP4, MOV, MKV or WebM).', 'error');
    let ready = false;
    setProcessing(true, 'Reading audio file...', 10);
    engine.primeFromGesture();
    try {
      if ((!saved || saved.imported) && !(await fitsThisDevice(file))) return;
      engine.stop(); cancelAnimationFrame(state.animationFrame);
      Store.mark('open');
      // Make room before decoding: undo steps, clipboard and AI parts belong to
      // the previous track. In Performance Mode its audio goes too.
      state.history.clear(); state.clipboard = null;
      aiTools.load();
      if (Device.lite) releaseAudio();
      let bytes = await withTimeout(file.arrayBuffer(), 120000, 'Reading this file took too long.');
      setProcessing(true, 'Decoding audio...', 28);
      const decoded = await decodeFile(file, bytes);
      bytes = null;
      if (!decoded || !decoded.length) throw new Error('The decoded audio is empty.');
      let edited = null;
      if (saved && saved.data) edited = dataToNative(saved.data);
      else if (saved && saved.edited) {
        setProcessing(true, 'Restoring your edits...', 70);
        try { edited = dataToNative(await Store.loadAudio(saved.edited)); } catch (error) { saved.edited = null; showMessage('The edited audio could not be restored, so the original was opened.', 'error', 0); }
      }
      state.originalBuffer = decoded;
      state.originalData = nativeToData(decoded);
      // Until the first edit, the original and the working audio are the same.
      state.workingBuffer = edited || decoded;
      state.workingData = nativeToData(state.workingBuffer);
      state.selection = null; state.playhead = 0; state.zoom = 1; state.file = file;
      // A project that came in a file is new to this device.
      autosave.start(saved && !saved.imported ? saved : null);
      state.projectId = (saved && !saved.imported && saved.id) || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      state.compareMode = 'modified';
      engine.setBuffers(state.originalBuffer, state.workingBuffer); engine.setCompareMode('modified'); engine.setEffectState(state.effects);
      $('fileName').textContent = file.name;
      $('fileSize').textContent = Core.formatFileSize(file.size);
      $('fileFormat').textContent = Core.detectAudioFormat(file);
      $('exportFilename').value = Core.defaultEditedFilename(file.name, 'wav');
      $('editorWorkspace').hidden = false;
      $('uploadSection').classList.add('has-file');
      $('restoreCard').hidden = true;
      updateZoom(1); updateAfterBufferChange(); state.spectrumLevels = null; requestAnimationFrame(() => { drawSpectrumIdle(); }); updateHistoryButtons(); setPlayIcon(false); compare('modified');
      if (saved) await restoreSettings(saved); else loadFileMetadata(file);
      ready = true;
      showMessage(saved ? `${file.name} is back where you left it.` : `${file.name} is ready.`, 'success', 3000);
    } catch (error) {
      showMessage(friendlyError(error, 'This audio file could not be loaded.'), 'error', 0);
    } finally {
      Store.mark('');
      setProcessing(false, ready ? 'Audio ready' : '');
      if (ready && Tour) Tour.songReady();
      $('fileInput').value = '';
    }
    return ready;
  }

  // ---------------- Automatic saving ----------------
  const AUTOSAVE_KEY = 'audio-editor-autosave-v1';
  const autosave = {
    timer: 0, saving: false, again: false, audioDirty: false, fileSaved: false, audio: null, warned: false,
    get enabled() { try { return localStorage.getItem(AUTOSAVE_KEY) !== '0'; } catch (error) { return true; } },
    set enabled(value) { try { localStorage.setItem(AUTOSAVE_KEY, value ? '1' : '0'); } catch (error) {} },
    start(saved) {
      this.fileSaved = Boolean(saved);
      this.audio = saved && saved.edited || null;
      this.audioDirty = false;
      this.restored = Boolean(saved);
    },
  };

  function setSaveStatus(text) { $('saveStatus').textContent = text; }

  function queueSave(audioChanged) {
    if (!state.file || !autosave.enabled) return;
    // Opening a stored project is not a change to it.
    if (audioChanged && autosave.restored) { autosave.restored = false; return; }
    if (audioChanged) autosave.audioDirty = true;
    clearTimeout(autosave.timer);
    autosave.timer = setTimeout(saveNow, autosave.audioDirty ? 2500 : 900);
  }

  function projectRecord() {
    return {
      id: state.projectId, name: state.file.name, type: state.file.type, edited: autosave.audio,
      effects: state.effects, preset: state.activePreset, presetName: I18n.original($('activePresetName')), colors: state.vibeColors.slice(),
      selection: state.selection, playhead: state.playhead, zoom: state.zoom, metadata: collectMetadata(), filename: $('exportFilename').value, transcript: state.workingData.transcript || null,
    };
  }

  async function saveNow() {
    clearTimeout(autosave.timer);
    if (!state.file || !autosave.enabled) return;
    if (autosave.saving) { autosave.again = true; return; }
    if (isBusy() || state.draggingSelection) { autosave.timer = setTimeout(saveNow, 1500); return; }
    autosave.saving = true;
    const file = state.file;
    const data = state.workingData;
    const changed = () => state.file !== file || state.workingData !== data;
    try {
      setSaveStatus('Saving...');
      if (!autosave.fileSaved) { await Store.clear(); await Store.saveFile(file); autosave.fileSaved = true; }
      if (autosave.audioDirty) {
        autosave.audioDirty = false;
        if (state.workingBuffer === state.originalBuffer) autosave.audio = null;
        else {
          const stored = await Store.saveAudio(data, () => changed() || isBusy());
          if (stored) autosave.audio = stored;
          else if (changed() || isBusy()) { autosave.audioDirty = true; autosave.again = true; }
          else if (!autosave.warned) { autosave.warned = true; showMessage('There is not enough space on this device to save the edited audio. Export it to keep your changes.', 'error', 8000); }
        }
      }
      if (state.file === file) {
        await Store.saveProject(projectRecord());
        await Store.keepOnlyAudio(autosave.audio ? autosave.audio.revision : 0);
        setSaveStatus(autosave.audioDirty ? 'Saving...' : 'Saved on this device');
      }
    } catch (error) {
      setSaveStatus('Not saved');
    } finally {
      autosave.saving = false;
      if (autosave.again) { autosave.again = false; autosave.timer = setTimeout(saveNow, 1200); }
    }
  }

  async function restoreSettings(saved) {
    fillMetadata(saved.metadata);
    if (saved.transcript && Array.isArray(saved.transcript.words) && (saved.edited || saved.data || state.workingBuffer === state.originalBuffer)) state.workingData.transcript = saved.transcript;
    state.fileMetadata = Object.assign({}, saved.metadata);
    if (saved.filename) $('exportFilename').value = saved.filename;
    await applyEffects(saved.effects, saved.preset, saved.presetName, saved.colors, { allowWhileProcessing: true });
    state.selection = Core.normalizeSelection(saved.selection, currentDuration());
    updateZoom(saved.zoom || 1);
    updateProgress(saved.playhead || 0);
    engine.startedOffset = state.playhead;
    updateSelectionUI();
    if (!saved.imported) setSaveStatus('Saved on this device');
  }

  // The stored project is only offered, never opened by itself: if opening it
  // is what crashed the page, reloading must not crash it again.
  async function offerRestore() {
    let saved;
    try { saved = await Store.loadProject(); } catch (error) { return; }
    if (!saved || !saved.name || state.file) return;
    $('restoreName').textContent = saved.name;
    $('restoreTime').textContent = new Date(saved.savedAt).toLocaleString(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
    $('restoreCard').hidden = false;
    $('restoreOpenBtn').onclick = async () => {
      try {
        const blob = await Store.loadFile();
        if (!blob) throw new Error('missing');
        await loadAudioFile(new File([blob], saved.name, { type: saved.type || blob.type }), saved);
      } catch (error) { showMessage('The saved project could not be opened.', 'error', 0); }
    };
    $('restoreDiscardBtn').onclick = () => { $('restoreCard').hidden = true; Store.clear().catch(() => {}); };
  }

  const CRASH_WORK = { open: 'opening a track', export: 'exporting', 'video export': 'exporting a video', ai: 'running the AI', studio: 'working in the studio' };
  function reportCrash() {
    const what = Store.takeCrash();
    if (!what) return;
    const lite = Device.forceLite();
    if (what === 'ai') aiTools.backToRecommended();
    showMessage(`The page closed while ${CRASH_WORK[what] || 'working'}, probably because this device ran out of memory.${lite ? ' Performance Mode is on for this visit.' : ''}`, 'error', 0);
  }

  let silenceAnalysisTimer;
  function scheduleSilenceAnalysis() {
    clearTimeout(silenceAnalysisTimer);
    if (!state.workingData || Device.lite && !$('editPanel').open) return;
    silenceAnalysisTimer = setTimeout(() => {
      try {
        const analysis = Core.analyzeSilence(state.workingData, { thresholdDb: Number($('silenceThreshold').value), minimumDuration: Number($('silenceDuration').value) });
        $('silenceEstimate').textContent = analysis.removedSeconds > 0.005 ? `Approximately ${formatTime(analysis.removedSeconds, true)} can be removed.` : 'No matching silence detected.';
      } catch (error) { $('silenceEstimate').textContent = 'Silence analysis is unavailable.'; }
    }, 180);
  }

  // ---------------- Loop ----------------
  function loopRegion() {
    const selection = Core.normalizeSelection(state.selection, currentDuration());
    if (selection) return { start: selection.start, end: selection.end };
    return { start: 0, end: playbackDuration() };
  }

  function syncLoopRegion() {
    if (!engine || !state.workingBuffer) return;
    const region = state.loop ? loopRegion() : null;
    const key = region ? `${region.start.toFixed(4)}:${region.end.toFixed(4)}` : 'off';
    if (key === syncLoopRegion.key) return;
    syncLoopRegion.key = key;
    engine.setLoop(region).then((restarted) => { if (restarted) resyncPlaybackUI(); }).catch((error) => showMessage(error.message, 'error'));
  }

  function toggleLoop() {
    if (!state.workingBuffer) return showMessage('Load an audio file first.', 'error');
    state.loop = !state.loop;
    $('loopBtn').setAttribute('aria-pressed', String(state.loop));
    $('loopBtn').classList.toggle('active', state.loop);
    syncLoopRegion();
    const selection = Core.normalizeSelection(state.selection, currentDuration());
    showMessage(state.loop ? (selection ? `Looping ${formatTime(selection.start, true)} to ${formatTime(selection.end, true)}.` : 'Looping the whole track.') : 'Loop off.', 'info', 2200);
  }

  // ---------------- Spectrum ----------------
  function spectrumCanvasSize() {
    const spectrum = $('spectrumCanvas');
    const width = Math.max(1, spectrum.clientWidth);
    const height = Math.max(1, spectrum.clientHeight);
    const dpr = canvasScale();
    if (spectrum.width !== Math.round(width * dpr) || spectrum.height !== Math.round(height * dpr)) {
      spectrum.width = Math.round(width * dpr);
      spectrum.height = Math.round(height * dpr);
    }
    const context = spectrum.getContext('2d');
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { context, width, height };
  }

  function spectrumBarCount() { return Math.max(24, Math.min(Device.lite ? 32 : 72, Math.floor($('spectrumCanvas').clientWidth / 14))); }

  function renderSpectrum(levels) {
    const { context, width, height } = spectrumCanvasSize();
    context.clearRect(0, 0, width, height);
    const count = levels.length;
    const gap = 3;
    const barWidth = Math.max(2, (width - gap * (count - 1)) / count);
    const gradient = context.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0, themeColour('--vibe-primary', '#8b5cf6'));
    gradient.addColorStop(1, themeColour('--vibe-secondary', '#22d3ee'));
    context.fillStyle = gradient;
    for (let i = 0; i < count; i++) {
      const h = Math.max(2, levels[i] * height);
      const x = i * (barWidth + gap);
      context.beginPath();
      if (context.roundRect) context.roundRect(x, height - h, barWidth, h, Math.min(3, barWidth / 2)); else context.rect(x, height - h, barWidth, h);
      context.fill();
    }
  }

  let spectrumBins = null;
  function drawSpectrum() {
    const analyser = engine && engine.analyser;
    if (!analyser) return;
    const count = spectrumBarCount();
    if (!state.spectrumLevels || state.spectrumLevels.length !== count) state.spectrumLevels = new Float32Array(count);
    if (!spectrumBins || spectrumBins.length !== analyser.frequencyBinCount) spectrumBins = new Float32Array(analyser.frequencyBinCount);
    const bins = spectrumBins;
    analyser.getFloatFrequencyData(bins);
    const sampleRate = analyser.context.sampleRate;
    const levels = state.spectrumLevels;
    for (let b = 0; b < count; b++) {
      const f0 = 30 * Math.pow(16000 / 30, b / count);
      const f1 = 30 * Math.pow(16000 / 30, (b + 1) / count);
      const i0 = Math.max(1, Math.floor(f0 / sampleRate * analyser.fftSize));
      const i1 = Math.max(i0 + 1, Math.ceil(f1 / sampleRate * analyser.fftSize));
      let peak = -140;
      for (let i = i0; i < i1 && i < bins.length; i++) peak = Math.max(peak, bins[i]);
      const level = Math.max(0, Math.min(1, (peak + 90) / 80));
      levels[b] = level > levels[b] ? level : levels[b] * 0.85 + level * 0.15;
    }
    renderSpectrum(levels);
  }

  function drawSpectrumIdle() {
    const count = spectrumBarCount();
    state.spectrumLevels = new Float32Array(count);
    renderSpectrum(state.spectrumLevels);
  }

  function fadeSpectrum() {
    cancelAnimationFrame(state.spectrumFrame);
    const step = () => {
      const levels = state.spectrumLevels;
      if (!levels || engine.playing) return;
      let active = false;
      for (let i = 0; i < levels.length; i++) { levels[i] *= 0.82; if (levels[i] > 0.01) active = true; }
      renderSpectrum(levels);
      if (active) state.spectrumFrame = requestAnimationFrame(step);
    };
    state.spectrumFrame = requestAnimationFrame(step);
  }

  // ---------------- Tempo and key ----------------
  let musicAnalysisTimer;
  let analysisWorker = null;
  let analysisId = 0;
  function showAnalysis(tempo, key) {
    $('fileTempo').textContent = tempo ? `${Math.round(tempo)} BPM` : 'Unclear';
    $('fileKey').textContent = key ? key.name : 'Unclear';
  }

  // The page only cuts a short, low-rate excerpt; the maths runs in a worker
  // that closes itself when it has nothing left to do.
  function runMusicAnalysis(tempo, key) {
    const id = ++analysisId;
    try {
      if (!analysisWorker) {
        analysisWorker = new Worker(new URL('../encode-worker.js?v=20261231-24', window.location.href));
        analysisWorker.onerror = () => { analysisWorker = null; showAnalysis(null, null); };
        analysisWorker.onmessage = ({ data }) => {
          if (data.id !== analysisId) return;
          showAnalysis(data.tempo, data.key);
          analysisWorker.terminate();
          analysisWorker = null;
        };
      }
      analysisWorker.postMessage({ type: 'analyse', id, tempo, key }, [tempo.samples.buffer, key.samples.buffer]);
    } catch (error) { showAnalysis(null, null); }
  }

  function scheduleMusicAnalysis() {
    clearTimeout(musicAnalysisTimer);
    analysisId++;
    if (!state.workingData) return;
    $('fileTempo').textContent = '...';
    $('fileKey').textContent = '...';
    const data = state.workingData;
    musicAnalysisTimer = setTimeout(() => {
      if (data !== state.workingData) return;
      try { runMusicAnalysis(Core.analysisExcerpt(data, 11025, 60), Core.analysisExcerpt(data, 11025, 90)); } catch (error) { showAnalysis(null, null); }
    }, 700);
  }

  // ---------------- Microphone recording ----------------
  function pickRecordingType() {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
    return ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find((type) => MediaRecorder.isTypeSupported(type)) || '';
  }

  function stopRecordingStream() {
    if (state.recordStream) state.recordStream.getTracks().forEach((track) => track.stop());
    state.recordStream = null;
    clearInterval(state.recordTimer);
  }

  function setRecordingUI(active) {
    $('recordBtn').setAttribute('aria-pressed', String(active));
    $('recordBtn').classList.toggle('recording', active);
    Motion.morphText($('recordLabel'), active ? 'Stop recording' : 'Record from microphone');
    if (!active) $('recordStatus').textContent = '';
  }

  async function toggleRecording() {
    if (state.recorder && state.recorder.state === 'recording') { state.recorder.stop(); return; }
    if (isBusy()) return showBusyMessage();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      return showMessage('This browser cannot record audio. Use a recent Chrome, Edge, Firefox or Safari.', 'error', 0);
    }
    try {
      state.recordStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (error) {
      stopRecordingStream();
      return showMessage('Microphone access was blocked. Allow the microphone for this site and try again.', 'error', 0);
    }
    const type = pickRecordingType();
    const recorder = type ? new MediaRecorder(state.recordStream, { mimeType: type }) : new MediaRecorder(state.recordStream);
    state.recorder = recorder;
    state.recordChunks = [];
    recorder.addEventListener('dataavailable', (event) => { if (event.data && event.data.size) state.recordChunks.push(event.data); });
    recorder.addEventListener('stop', () => {
      stopRecordingStream();
      setRecordingUI(false);
      const mime = (recorder.mimeType || type || 'audio/webm').split(';')[0];
      const extension = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
      const blob = new Blob(state.recordChunks, { type: mime });
      state.recorder = null;
      state.recordChunks = [];
      if (!blob.size) return showMessage('Nothing was recorded.', 'error');
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      loadAudioFile(new File([blob], `recording-${stamp}.${extension}`, { type: mime }));
    });
    recorder.start(250);
    state.recordStartedAt = Date.now();
    setRecordingUI(true);
    state.recordTimer = setInterval(() => { $('recordStatus').textContent = `Recording ${formatTime((Date.now() - state.recordStartedAt) / 1000)}`; }, 250);
    $('recordStatus').textContent = 'Recording 0:00';
  }

  // ---------------- Add another track ----------------
  function chooseTrack(mode) {
    if (isBusy()) return showBusyMessage();
    if (!state.workingData) return showMessage('Load an audio file first.', 'error');
    state.pendingTrackMode = mode;
    $('trackFileInput').click();
  }

  async function addTrackFile(file) {
    if (!file) return;
    if (Core.isVideoFile(file)) { file = await soundOfVideo(file); if (!file) return; }
    if (!(file.type || '').startsWith('audio/') && !SUPPORTED_EXTENSION.test(file.name || '')) return showMessage('Choose an audio file (MP3, WAV, FLAC, M4A, AAC or OGG) or a video (MP4, MOV, MKV or WebM).', 'error');
    const mode = state.pendingTrackMode;
    setProcessing(true, `Reading ${file.name}...`, 15);
    let decoded;
    try {
      const bytes = await withTimeout(file.arrayBuffer(), 120000, 'Reading this file took too long.');
      setProcessing(true, `Decoding ${file.name}...`, 45);
      decoded = await decodeFile(file, bytes);
    } catch (error) {
      setProcessing(false);
      return showMessage(error.message || 'This audio file could not be loaded.', 'error', 0);
    }
    setProcessing(false);
    const other = nativeToData(decoded);
    const gainDb = Number($('trackGain').value);
    if (mode === 'insert') {
      performEdit(`Insert ${file.name}`, () => {
        const level = Core.applyGain(other, gainDb);
        const pasted = Core.pasteBuffer(state.workingData, level, state.playhead);
        return { buffer: pasted.buffer, selection: pasted.insertedSelection, playhead: pasted.insertedSelection.start };
      });
    } else {
      performEdit(`Mix ${file.name}`, () => {
        const mixed = Core.mixBuffer(state.workingData, other, state.playhead, gainDb);
        return { buffer: mixed.buffer, selection: mixed.mixedSelection, playhead: mixed.mixedSelection.start };
      });
    }
  }

  // ---------------- AI tools ----------------
  // What ai-tools.js may touch: read the audio, swap it, and block other edits.
  let aiTools = null;
  function createAiTools() {
    return window.AudioEditorAI.init({
      data: () => state.workingData,
      busy: isBusy,
      begin() {
        if (isBusy()) { showBusyMessage(); return false; }
        if (!state.workingData) { showMessage('Load an audio file first.', 'error'); return false; }
        state.aiRunning = true;
        Store.mark('ai');
        return true;
      },
      end() { state.aiRunning = false; Store.mark(''); },
      message: showMessage,
      confirm: Dialogs.confirm,
      save: () => Promise.race([saveNow(), new Promise((resolve) => setTimeout(resolve, 8000))]),
      edit(label, data) { performEdit(label, () => ({ buffer: data, selection: state.selection, playhead: state.playhead })); },
      // Fader moves replace the audio in place. Only the first one after a split
      // adds an undo step, so one undo brings the full song back.
      replace(data, addStep, tag) {
        const playing = engine.playing;
        const position = playing ? engine.currentOffset() : state.playhead;
        if (addStep) state.history.push(currentSnapshot('Mix parts')); else state.history.dropRedo();
        setWorkingData(data, state.selection, position);
        state.workingData.stemMix = tag;
        updateHistoryButtons();
        aiTools.refresh();
        if (playing) engine.play(state.playhead).then(resyncPlaybackUI).catch((error) => { setPlayIcon(false); showMessage(error.message, 'error'); });
      },
      download(data, part) {
        const base = String(state.file && state.file.name || 'audio').replace(/\.[^.]+$/, '');
        triggerDownload(ExportApi.encodeWav(dataToNative(data), 16, null), `${base} - ${part}.wav`);
      },
    });
  }

  // ---------------- Projects: files and Google Drive ----------------
  // Both environments use the same window (projects.js).
  const studioApp = () => (state.editorMode === 'studio' && window.AudioEditorStudio ? window.AudioEditorStudio.current : null);
  function tell(text, kind = 'error') { const app = studioApp(); const time = kind === 'error' ? 0 : 5000; if (app) app.message(text, kind, time); else showMessage(text, kind, time); }

  async function openProjects() {
    const app = studioApp();
    if (isBusy()) return showBusyMessage();
    if (app && app.jobs.length) return app.message('Wait for the current task to finish, or cancel it.', 'info');
    let Projects;
    try { Projects = await window.AudioEditorLoader.needProjects(); } catch (error) { return tell(error.message); }
    if (engine.playing) togglePlayback();
    if (app && app.playing) app.engine.stop();
    return Projects.open({ current: currentProject, importFromDrive, open: openProject, download: (blob, name) => triggerDownload(blob, `${Core.sanitizeBaseName(name)}.aepj`) });
  }

  // Files the person chooses in Google's window, opened like any other.
  async function importFromDrive() {
    const app = studioApp();
    if (isBusy()) return showBusyMessage();
    try {
      const Projects = await window.AudioEditorLoader.needProjects();
      const chosen = await Projects.pick({ multiple: Boolean(app) });
      if (!chosen.length) return;
      const total = chosen.reduce((sum, file) => sum + file.size, 0) || 1;
      const download = async (report, signal) => {
        const files = []; let done = 0;
        for (const item of chosen) { const blob = await item.load({ size: item.size, signal, onProgress: (share) => report((done + share * item.size) / total) }); done += item.size; files.push(new File([blob], item.name, { type: item.type })); }
        return files;
      };
      if (app) { const files = await app.task('Downloading from Google Drive', download); await app.importFiles(files); return; }
      const controller = new AbortController(); const text = 'Downloading from Google Drive...'; let files;
      setProcessing(true, text, 0); setCancel(() => controller.abort());
      try { files = await download((share) => setProcessing(true, text, Math.round(share * 100)), controller.signal); } finally { setProcessing(false); }
      await loadAudioFile(files[0]);
    } catch (error) { if (!error.cancelled) tell(error.message); }
  }

  // Google's window needs a click, so the connection comes before the export.
  async function readyFor(place) {
    if (place !== 'drive') return true;
    try { return await (await window.AudioEditorLoader.needProjects()).ensure(); } catch (error) { tell(error.message); return false; }
  }

  // Hands over an exported file. If Drive fails, the work is not lost: the file
  // is saved on the device. Resolves to where it went.
  async function deliver(blob, name, place, options) {
    if (place !== 'drive') { triggerDownload(blob, name); return 'device'; }
    try { await window.AudioEditorProjects.send(blob, name, options); return 'drive'; } catch (error) {
      if (error.cancelled) throw error;
      triggerDownload(blob, name); tell(`${error.message} The file was saved on this device instead.`); return 'fallback';
    }
  }

  function currentProject() {
    const app = studioApp();
    if (app) return app.hasWork ? { key: `studio:${app.project.id}`, name: app.project.name, mode: 'studio', pack: (report) => app.pack(report) } : null;
    if (state.editorMode === 'studio' || !state.workingBuffer) return null;
    const edited = state.workingBuffer !== state.originalBuffer;
    return {
      key: `simple:${state.projectId}`, name: state.file.name.replace(/\.[^.]+$/, ''), mode: 'simple',
      pack: () => window.AudioEditorProjectFile.pack(projectRecord(), state.file, edited ? { sampleRate: state.workingData.sampleRate, channels: state.workingData.channels } : null),
    };
  }

  // Opens a project file in the environment it was made in. Resolves to the
  // key of the open project, or '' when it was not opened.
  async function openProject(blob, kind, name) {
    try {
      if (kind === 'studio') {
        if (state.editorMode !== 'studio') await setEditorMode('studio', true);
        const app = studioApp();
        const id = app ? await app.openFile(blob, name) : '';
        return id ? `studio:${id}` : '';
      }
      const { file, saved } = await window.AudioEditorProjectFile.unpack(blob);
      if (state.workingBuffer && !(await Dialogs.confirm({ title: 'Replace the song in Simple Mode?', text: `${state.file.name} is open there. Simple Mode keeps one song at a time.`, confirm: 'Replace' }))) return '';
      if (state.editorMode === 'studio') await setEditorMode('simple', true);
      return await loadAudioFile(file, saved) ? `simple:${state.projectId}` : '';
    } catch (error) { tell(friendlyError(error, 'This project could not be opened.')); return ''; }
  }

  async function openProjectFile(file) {
    if (isBusy()) return showBusyMessage();
    try {
      await window.AudioEditorLoader.needProjects();
      return await openProject(file, await window.AudioEditorProjectFile.kindOf(file), '');
    } catch (error) { return tell(error.message); }
  }

  // ---------------- Windows of the AI tools ----------------
  async function openLab(tool) {
    if (isBusy()) return showBusyMessage();
    if (tool !== 'speech' && !state.workingData) return showMessage('Load an audio file first.', 'error');
    let Lab;
    try { Lab = await window.AudioEditorLoader.needLab(); } catch (error) { return showMessage(error.message, 'error', 0); }
    return Lab.open(tool, aiTools.lab, createLabStage());
  }

  // What ai-lab.js may do to this editor: the whole song, or the selection.
  function createLabStage() {
    const words = window.AudioEditorTranscript;
    const range = () => state.selection && Core.normalizeSelection(state.selection, currentDuration());
    const name = () => Core.sanitizeBaseName(String(state.file && state.file.name || 'audio').replace(/\.[^.]+$/, ''));
    // The part to work on, from sample `from`.
    const piece = (data = state.workingData) => { const chosen = range(); const rate = data.sampleRate; const from = chosen ? Math.round(chosen.start * rate) : 0; const to = chosen ? Math.round(chosen.end * rate) : data.channels[0].length; return { channels: data.channels.map((channel) => channel.slice(from, to)), sampleRate: rate, from, offset: from / rate }; };
    const asBuffer = ({ channels, sampleRate }) => ({ channels, sampleRate });
    const keep = (transcript) => { const before = currentSnapshot('Transcript'); const next = Object.assign({}, state.workingData, { transcript }); state.history.push(before, next); state.workingData = next; updateHistoryButtons(); queueSave(false); };
    return {
      mode: 'simple', name, title: () => collectMetadata().title || name(),
      about: () => { if (!state.workingData) return ''; const chosen = range(); return chosen ? `Works on the selection: ${formatTime(chosen.start)} to ${formatTime(chosen.end)}.` : 'Works on the whole song. To use a part of it, select it on the waveform first.'; },
      begin() { if (isBusy()) { showBusyMessage(); return false; } if (engine.playing) togglePlayback(); state.aiRunning = true; Store.mark('ai'); return true; },
      end() { state.aiRunning = false; Store.mark(''); },
      save: () => (state.workingData ? Promise.race([saveNow(), new Promise((resolve) => setTimeout(resolve, 8000))]) : Promise.resolve()),
      audio: () => [piece()],
      transcript: () => (state.workingData && state.workingData.transcript) || null,
      saveTranscript(source, next) {
        const length = source.channels[0].length / source.sampleRate; const old = state.workingData.transcript;
        const moved = next.words.map((word) => ({ ...word, a: word.a + source.offset, b: word.b + source.offset }));
        const around = old ? old.words.filter((word) => word.b <= source.offset + 0.01 || word.a >= source.offset + length - 0.01) : [];
        keep({ language: next.language, words: [...around, ...moved].sort((a, b) => a.a - b.a) });
      },
      retype(from, to, text) { const old = state.workingData.transcript; keep({ ...old, words: words.retype(old.words, from, to, text, old.language) }); },
      // spans: stretches of time that leave the audio; gone: the words in them.
      cut(label, spans, gone) {
        const old = state.workingData.transcript; const before = state.workingData; const list = words.merge(spans); if (!list.length) return false;
        performEdit(label, () => {
          const { buffer, seams } = Core.deleteRanges(before, list); const left = gone ? old.words.filter((_, i) => !gone.has(i)) : old.words;
          return { buffer: Core.softenSeams(buffer, seams), selection: null, playhead: list[0][0], transcript: { ...old, words: words.removeTimes(left, list) } };
        });
        return state.workingData !== before;
      },
      copy(from, to) {
        const old = state.workingData.transcript; const lifted = words.lift(old.words, from, to, currentDuration());
        return lifted && { ...lifted, sound: Core.copyRange(state.workingData, { start: lifted.span[0], end: lifted.span[1] }) };
      },
      // Puts a copy before word `at`. With `move`, the words it came from leave.
      paste(clip, at, move) {
        const old = state.workingData.transcript; const before = state.workingData; const { sampleRate } = before;
        performEdit(move ? 'Move by text' : 'Paste by text', () => {
          let list = old.words; let data = before; let seams = []; let index = at;
          if (move) {
            const [start, end] = clip.span; const cut = Core.deleteRanges(data, [[start, end]]); data = cut.buffer; seams = cut.seams;
            list = words.removeTime(list.filter((_, i) => i < move[0] || i >= move[1]), start, end); if (at >= move[1]) index -= move[1] - move[0];
          }
          const time = words.place(list, index, data.channels[0].length / sampleRate); const pasted = Core.pasteBuffer(data, clip.sound, time); const start = Math.round(pasted.insertedSelection.start * sampleRate); const end = Math.round(pasted.insertedSelection.end * sampleRate);
          return { buffer: Core.softenSeams(pasted.buffer, [...seams.map((seam) => (seam > start ? seam + end - start : seam)), start, end]), selection: null, playhead: start / sampleRate, transcript: { ...old, words: words.insertTime(list, start / sampleRate, (end - start) / sampleRate, clip.words) } };
        });
        return state.workingData !== before;
      },
      duration: () => currentDuration(),
      // How loud a stretch is, in dB, to tell a silence from music or laughter.
      loudness(from, to) { const { channels, sampleRate } = state.workingData; const a = Math.max(0, Math.round(from * sampleRate)); const b = Math.min(channels[0].length, Math.round(to * sampleRate)); let sum = 0; let count = 0; for (let i = a; i < b; i += 4) { sum += channels[0][i] ** 2; count++; } return count ? 10 * Math.log10(sum / count + 1e-12) : -120; },
      undo() { $('undoBtn').click(); }, redo() { $('redoBtn').click(); }, canUndo: () => state.history.canUndo, canRedo: () => state.history.canRedo,
      drive: Boolean(window.AudioEditorLoader.driveId), readyFor, deliver,
      seek: (time) => seekTo(time), play: () => { if (!engine.playing) togglePlayback(); }, pause: () => { if (engine.playing) togglePlayback(); }, playing: () => engine.playing, time: () => (engine.playing ? engine.currentOffset() : state.playhead),
      // Speed changes when things are heard in what is exported.
      heard: (list) => { const speed = Number(state.effects.speed) || 1; return speed === 1 ? list : list.map((word) => ({ ...word, a: word.a / speed, b: word.b / speed })); },
      video: (captions, shape) => exportCurrentVideo(captions, shape),
      colors: () => state.vibeColors.map((color, index) => (/^#[0-9a-f]{6}$/i.test(color) ? color : ['#8b5cf6', '#22d3ee'][index])),
      noteSources: () => [{ id: 'song', label: range() ? 'The selection' : 'The whole song', name: name(), audio: () => piece() }, ...aiTools.lab.parts().map((part) => ({ id: part.id, label: part.label, audio: () => piece(part.audio()) }))],
      tempo: () => parseFloat($('fileTempo').textContent) || 0, beats: () => 4,
      places: () => (state.workingData ? [['insert', 'Insert at the playhead'], ['mix', 'Mix over the song'], ['open', 'Open as a new song']] : [['open', 'Open in the editor']]),
      async addSpeech(sound, place, title) {
        if (place === 'open') {
          if (state.workingData && !(await Dialogs.confirm({ title: 'Replace the open song?', text: `${state.file.name} is open. Simple Mode keeps one song at a time.`, confirm: 'Replace' }))) return false;
          await loadAudioFile(new File([ExportApi.encodeWav(dataToNative(asBuffer(sound)), 16, null)], `${Core.sanitizeBaseName(title)}.wav`, { type: 'audio/wav' })); return true;
        }
        const [channel] = await aiTools.lab.resample(sound.channels, sound.sampleRate, state.workingData.sampleRate);
        const other = { sampleRate: state.workingData.sampleRate, channels: state.workingData.channels.map(() => channel.slice()) };
        performEdit(place === 'insert' ? 'Insert narration' : 'Mix narration', () => {
          if (place === 'insert') { const pasted = Core.pasteBuffer(state.workingData, other, state.playhead); return { moved: true, buffer: pasted.buffer, selection: pasted.insertedSelection, playhead: pasted.insertedSelection.start }; }
          const mixed = Core.mixBuffer(state.workingData, other, state.playhead, 0); return { buffer: mixed.buffer, selection: mixed.mixedSelection, playhead: mixed.mixedSelection.start };
        });
        return true;
      },
      apply(label, results) {
        const [{ piece: source, channels }] = results;
        performEdit(label, () => {
          const rate = state.workingData.sampleRate; const fade = Math.min(Math.round(rate * 0.01), channels[0].length >> 1); const total = state.workingData.channels[0].length; const last = source.from + channels[0].length;
          return { selection: state.selection, playhead: state.playhead, buffer: { sampleRate: rate, channels: state.workingData.channels.map((channel, c) => {
            const out = channel.slice(); const next = channels[c] || channels[0];
            // Ten milliseconds into and out of the new sound, unless it goes to the edge.
            for (let i = 0; i < next.length && source.from + i < total; i++) { const share = Math.min(source.from ? Math.min(1, i / fade) : 1, last < total ? Math.min(1, (next.length - i) / fade) : 1); const at = source.from + i; out[at] += (next[i] - out[at]) * share; }
            return out;
          }) } };
        });
      },
      toBuffer: (sound) => dataToNative(asBuffer(sound)),
      download: (blob, file) => triggerDownload(blob, file),
    };
  }

  // The tutorials need something open: what is there, the saved project, or the demo.
  async function songForTutorial() {
    const app = studioApp();
    if (app) { if (!app.hasContent) await app.demo(); return app.hasContent; }
    if (!state.workingBuffer) { if (!$('restoreCard').hidden) await $('restoreOpenBtn').onclick(); else await loadDemoSong(); }
    return Boolean(state.workingBuffer);
  }

  async function loadDemoSong() {
    if (isBusy()) return showBusyMessage();
    try {
      const response = await fetch('../demo/normal.mp3?v=2');
      if (!response.ok) throw new Error();
      await loadAudioFile(new File([await response.blob()], 'Okie Dokie demo.mp3', { type: 'audio/mpeg' }));
    } catch (error) { showMessage('The demo song could not be loaded.', 'error'); }
  }

  // ---------------- Shareable preset links ----------------
  function presetLinkFor(name, effects) {
    const url = new URL(window.location.href);
    url.hash = `preset=${Core.encodePresetLink(name, effects)}`;
    return url.toString();
  }

  async function copyPresetLink(name, effects) {
    const link = presetLinkFor(name, effects);
    try {
      await navigator.clipboard.writeText(link);
      showMessage(`Share link for ${name} copied.`, 'success', 3500);
    } catch (error) {
      showMessage(`Copy this link to share ${name}: ${link}`, 'info', 0);
    }
  }

  function loadPresetFromLink() {
    // Links from the landing page: #use=clubbathroom applies a factory preset
    const factory = /(?:^|[#&])use=([a-z0-9]+)/.exec(window.location.hash || '');
    if (factory && Object.prototype.hasOwnProperty.call(FACTORY_PRESETS, factory[1])) {
      const preset = FACTORY_PRESETS[factory[1]];
      applyEffects(preset, factory[1], preset.label, preset.colors, { allowWhileProcessing: true });
      showPresetToast(preset.label);
      try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (error) {}
      return;
    }
    const match = /(?:^|[#&])preset=([A-Za-z0-9_-]+)/.exec(window.location.hash || '');
    if (!match) return;
    const shared = Core.decodePresetLink(match[1]);
    if (!shared) return showMessage('This preset link is not valid.', 'error');
    applyEffects(Object.assign(defaultEffects(), shared.effects), 'shared', shared.name, null, { allowWhileProcessing: true });
    showMessage(`Shared preset "${shared.name}" is active. Save it to keep it on this device.`, 'success', 6000);
    $('presetNameInput').value = shared.name;
    try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (error) {}
  }

  // ---------------- Video export ----------------
  // captions: { cues, style }, made by ai-lab.js in the time of the exported sound.
  async function exportCurrentVideo(captions, wantedShape) {
    if (!state.workingBuffer) return showMessage('Load an audio file first.', 'error');
    if (isBusy()) return showBusyMessage();
    const shape = wantedShape || $('videoFormat').value;
    const loudness = Number($('exportLoudness').value);
    const place = $('exportPlace').value; if (!(await readyFor(place))) return;
    state.exporting = true; $('videoExportBtn').disabled = true; $('downloadBtn').disabled = true; setProcessing(true, 'Rendering effects...', 1); setExportButton('videoExportBtn', 'busy', 'Export video');
    let exported = false;
    try {
      const colors = state.vibeColors.map((color) => (/^#[0-9a-f]{6}$/i.test(color) ? color : null));
      const preset = $('activePresetName').textContent || 'Custom';
      const metadata = collectMetadata();
      const title = metadata.title || Core.sanitizeBaseName($('exportFilename').value).replace(/-edited$/, '') || 'Audio Editor';
      const signal = beginExport('video export');
      const result = await ExportApi.exportVideo({
        buffer: state.workingBuffer, effectState: normalizeEffects(state.effects), shape, metadata, captions,
        settings: { sampleRate: 48000, channels: 2, loudness, cleanLimiter: state.cleanBass },
        colors: colors[0] && colors[1] ? colors : ['#8b5cf6', '#22d3ee'],
        signal, title, subtitle: metadata.artist ? metadata.artist : /BPM$/.test($('fileTempo').textContent) ? `${preset}, ${$('fileTempo').textContent}` : preset,
        onProgress: (progress, message) => setProcessing(true, message, Math.round(progress * 100)),
      });
      const filename = Core.buildExportFilename($('exportFilename').value, 'mp4');
      const went = await deliver(result.blob, filename, place, { signal, onProgress: (share) => setProcessing(true, 'Sending to Google Drive...', Math.round(share * 100)) });
      exported = true;
      if (went !== 'fallback') showMessage(went === 'drive' ? `${filename} is in your Google Drive.` : `${filename} exported.`, 'success', 5000);
    } catch (error) {
      if (error.cancelled) showMessage('Export cancelled.', 'info', 2500);
      else showMessage(`Video export failed: ${friendlyError(error, 'Unknown encoder error.')}`, 'error', 0);
    } finally {
      Store.mark(''); state.exporting = false; $('videoExportBtn').disabled = false; $('downloadBtn').disabled = false; setProcessing(false, exported ? 'Video exported' : ''); setExportButton('videoExportBtn', exported ? 'done' : 'idle', 'Export video');
    }
  }

  // ---------------- Clean bass (experimental) ----------------
  async function setCleanBass(enabled, persist) {
    state.cleanBass = Boolean(enabled);
    setSwitch('cleanBassToggle', state.cleanBass);
    if (persist) { try { localStorage.setItem(CLEAN_BASS_STORAGE_KEY, state.cleanBass ? '1' : '0'); } catch (error) {} }
    try {
      const active = await engine.setCleanLimiter(state.cleanBass);
      resyncPlaybackUI();
      if (persist) {
        if (state.cleanBass && !active) showMessage('Clean bass is not supported in this browser, so the standard limiter is still in use.', 'error', 6000);
        else showMessage(state.cleanBass ? 'Clean bass is on for playback and export.' : 'Clean bass is off.', 'success', 3000);
      }
    } catch (error) {
      showMessage(error.message, 'error');
    }
  }

  function suggestCleanBass() {
    if (state.cleanBass || state.clipHintShown || !engine.playing) return;
    state.clipHintShown = true;
    showMessage('The audio is clipping. Turn on Clean bass (experimental) in Advanced FX if it sounds distorted.', 'error', 8000);
  }

  // ---------------- Metadata ----------------
  const METADATA_FIELDS = { title: 'metaTitle', artist: 'metaArtist', album: 'metaAlbum', albumArtist: 'metaAlbumArtist', genre: 'metaGenre', year: 'metaYear', trackNumber: 'metaTrack', comment: 'metaComment' };

  function collectMetadata() {
    const values = {};
    Object.entries(METADATA_FIELDS).forEach(([key, id]) => { values[key] = $(id).value; });
    if (state.cover) values.cover = { data: state.cover.data, mimeType: state.cover.mimeType };
    return Core.normalizeMetadata(values);
  }

  function setCover(cover) {
    if (state.coverUrl) URL.revokeObjectURL(state.coverUrl);
    state.cover = cover && cover.data ? cover : null;
    state.coverUrl = state.cover ? URL.createObjectURL(new Blob([state.cover.data], { type: state.cover.mimeType })) : '';
    $('coverImage').hidden = !state.cover;
    $('coverImage').src = state.coverUrl;
    $('coverPlaceholder').hidden = Boolean(state.cover);
    $('coverRemoveBtn').disabled = !state.cover;
  }

  function fillMetadata(meta) {
    const values = meta || {};
    Object.entries(METADATA_FIELDS).forEach(([key, id]) => { $(id).value = values[key] == null ? '' : String(values[key]); });
    setCover(values.cover || null);
  }

  function titleFromFileName(name) {
    return Core.sanitizeBaseName(name).replace(/[_]+/g, ' ').trim();
  }

  async function loadFileMetadata(file) {
    const token = ++state.metadataToken;
    state.fileMetadata = { title: titleFromFileName(file.name) };
    fillMetadata(state.fileMetadata);
    const tags = await ExportApi.readMetadata(file);
    if (token !== state.metadataToken) return;
    state.fileMetadata = Object.assign({ title: titleFromFileName(file.name) }, tags);
    fillMetadata(state.fileMetadata);
  }

  async function chooseCover(file, source) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return showMessage('Choose a JPEG, PNG or WebP image for the cover.', 'error');
    if (file.size > 5 * 1024 * 1024) return showMessage('The cover image must be 5 MB or smaller.', 'error');
    const data = new Uint8Array(await file.arrayBuffer());
    setCover({ data, mimeType: file.type });
    if (source) {
      const image = $('coverImage');
      try { await image.decode(); } catch (error) { setCover(null); return showMessage('This image could not be read. Choose another file.', 'error'); }
      image.style.visibility = 'hidden';
      try { await Motion.genie(image, source, true); } finally { image.style.visibility = ''; }
    }
    showMessage('Cover added. It will be saved in the exported file.', 'success', 3000);
  }

  function bindMetadata() {
    $('coverChooseBtn').addEventListener('click', () => $('coverFileInput').click());
    $('coverFileInput').addEventListener('change', (event) => { const file = event.target.files && event.target.files[0]; event.target.value = ''; chooseCover(file, $('coverChooseBtn')).catch((error) => showMessage(error.message, 'error')); });
    $('coverRemoveBtn').addEventListener('click', () => { Motion.genie($('coverImage'), $('coverRemoveBtn')); setCover(null); });
    $('metaRestoreBtn').addEventListener('click', () => { fillMetadata(state.fileMetadata); showMessage('Tags restored from the original file.', 'success', 2500); });
    $('metaYear').addEventListener('input', () => { $('metaYear').value = $('metaYear').value.replace(/\D/g, '').slice(0, 4); });
    const preview = $('coverPreview');
    ['dragenter', 'dragover'].forEach((name) => preview.addEventListener(name, (event) => { event.preventDefault(); preview.classList.add('drag-over'); }));
    ['dragleave', 'drop'].forEach((name) => preview.addEventListener(name, (event) => { event.preventDefault(); preview.classList.remove('drag-over'); }));
    preview.addEventListener('drop', (event) => { const file = event.dataTransfer.files && event.dataTransfer.files[0]; chooseCover(file).catch((error) => showMessage(error.message, 'error')); });
  }

  function bindFeatures() {
    document.querySelectorAll('.toggle-switch input').forEach((input) => input.addEventListener('change', () => Motion.squashSwitch(input)));
    bindMetadata();
    $('cleanBassToggle').addEventListener('change', () => {
      if (syncingSwitch) return;
      if (isBusy()) { setSwitch('cleanBassToggle', state.cleanBass); return showBusyMessage(); }
      setCleanBass($('cleanBassToggle').checked, true);
    });
    $('loopBtn').addEventListener('click', toggleLoop);
    $('recordBtn').addEventListener('click', toggleRecording);
    $('overlayTrackBtn').addEventListener('click', () => chooseTrack('overlay'));
    $('insertTrackBtn').addEventListener('click', () => chooseTrack('insert'));
    $('trackFileInput').addEventListener('change', (event) => { const file = event.target.files && event.target.files[0]; event.target.value = ''; addTrackFile(file); });
    $('trackGain').addEventListener('input', (event) => { if (!event.isTrusted) return; const value = Number($('trackGain').value); Motion.odometer($('trackGainValue'), `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`); });
    $('monoBtn').addEventListener('click', () => performHeavyEdit('Make mono', () => ({ buffer: Core.toMono(state.workingData), selection: state.selection, playhead: state.playhead })));
    $('sharePresetBtn').addEventListener('click', () => copyPresetLink($('presetNameInput').value.trim() || ($('activePresetName').textContent || 'My sound'), state.effects));
    $('exportPresetsBtn').addEventListener('click', () => exportPresets()); $('importPresetsBtn').addEventListener('click', importPresets);
    $('videoExportBtn').addEventListener('click', () => exportCurrentVideo());
    window.addEventListener('resize', () => { if (state.spectrumLevels) renderSpectrum(state.spectrumLevels); });
  }

  function bindEditing() {
    $('copyBtn').addEventListener('click', () => { if (isBusy()) return showBusyMessage(); try { state.clipboard = Core.copyRange(state.workingData, state.selection); updateSelectionUI(); Motion.flyArc($('copyBtn'), $('pasteBtn')); showMessage('Selection copied to the editor clipboard.', 'success'); } catch (error) { showMessage(error.message, 'error'); } });
    $('trimBtn').addEventListener('click', () => performEdit('Trim', () => { const kept = Core.normalizeSelection(state.selection, currentDuration()); return { buffer: Core.trimBuffer(state.workingData, state.selection), selection: null, playhead: 0, removed: kept ? [[0, kept.start], [kept.end, currentDuration()]] : null }; }));
    $('cutBtn').addEventListener('click', () => { const before = state.clipboard; performEdit('Cut', () => { state.clipboard = Core.copyRange(state.workingData, state.selection); const start = Core.normalizeSelection(state.selection, currentDuration()).start; return { buffer: Core.deleteRange(state.workingData, state.selection), selection: null, playhead: start, removed: [[start, Core.normalizeSelection(state.selection, currentDuration()).end]] }; }); if (state.clipboard !== before) Motion.flyArc($('cutBtn'), $('pasteBtn')); });
    $('deleteBtn').addEventListener('click', () => performEdit('Delete selection', () => { const start = Core.normalizeSelection(state.selection, currentDuration()).start; return { buffer: Core.deleteRange(state.workingData, state.selection), selection: null, playhead: start, removed: [[start, Core.normalizeSelection(state.selection, currentDuration()).end]] }; }));
    $('pasteBtn').addEventListener('click', () => performEdit('Paste', () => { if (!state.clipboard) throw new Error('Copy or cut audio before pasting.'); const pasted = Core.pasteBuffer(state.workingData, state.clipboard, state.playhead); return { buffer: pasted.buffer, selection: pasted.insertedSelection, playhead: pasted.insertedSelection.end }; }));
    $('reverseBtn').addEventListener('click', () => performHeavyEdit('Reverse', () => ({ moved: true, buffer: Core.reverseBuffer(state.workingData, state.selection), selection: state.selection, playhead: state.playhead })));
    $('fadeInBtn').addEventListener('click', () => performHeavyEdit('Fade In', () => ({ buffer: Core.fadeBuffer(state.workingData, state.selection, 'in', 3), selection: state.selection, playhead: state.playhead })));
    $('fadeOutBtn').addEventListener('click', () => performHeavyEdit('Fade Out', () => ({ buffer: Core.fadeBuffer(state.workingData, state.selection, 'out', 3), selection: state.selection, playhead: state.playhead })));
    $('normalizeBtn').addEventListener('click', () => performHeavyEdit('Peak normalization', () => ({ buffer: Core.normalizeBuffer(state.workingData, -1), selection: state.selection, playhead: state.playhead })));
    $('removeSilenceBtn').addEventListener('click', () => performHeavyEdit('Remove Silence', () => { const result = Core.removeSilence(state.workingData, { thresholdDb: Number($('silenceThreshold').value), minimumDuration: Number($('silenceDuration').value) }); if (!result.analysis.intervals.length) throw new Error('No silence matched these settings.'); return { buffer: result.buffer, selection: null, playhead: Math.min(state.playhead, Core.bufferDuration(result.buffer)) }; }));
    $('undoBtn').addEventListener('click', () => { if (isBusy()) return showBusyMessage(); const snapshot = state.history.undo(currentSnapshot('Redo')); if (snapshot) restoreSnapshot(snapshot); updateHistoryButtons(); });
    $('redoBtn').addEventListener('click', () => { if (isBusy()) return showBusyMessage(); const snapshot = state.history.redo(currentSnapshot('Undo')); if (snapshot) restoreSnapshot(snapshot); updateHistoryButtons(); });
  }

  function resetSection(section) {
    const defaults = defaultEffects();
    const keys = section === 'advanced'
      ? ['advancedEq', 'vocalBoost', 'stereoWidth', 'distortionDrive', 'distortionMix', 'highPassEnabled', 'highPassFrequency', 'lowPassEnabled', 'lowPassFrequency', 'compressorEnabled', 'compressorThreshold', 'compressorRatio', 'limiterEnabled', 'limiterThreshold']
      : ['speed', 'pitch', 'fineTune', 'volume', 'gainDb', 'bass', 'mid', 'treble', 'reverb', 'reverbDecay', 'echo', 'pan', 'eightD', 'eightDSpeed'];
    const update = {}; keys.forEach((key) => { update[key] = defaults[key]; });
    applyEffects(Object.assign({}, state.effects, update), 'custom', 'Custom');
  }

  async function resetLastEffect() {
    if (!state.lastEffectKeys.length) return showMessage('Adjust an effect before resetting it.', 'info', 2500);
    const defaults = defaultEffects();
    const update = {};
    state.lastEffectKeys.forEach((key) => { update[key] = JSON.parse(JSON.stringify(defaults[key])); });
    await applyEffects(Object.assign({}, state.effects, update), 'custom', 'Custom');
    showMessage('The last adjusted effect was reset.', 'success', 2500);
  }

  function resetAll() {
    if (!state.originalData) return;
    if (isBusy()) return showBusyMessage();
    engine.stop(); setPlayIcon(false); state.history.clear(); state.clipboard = null; state.selection = null; state.playhead = 0; state.zoom = 1; state.lastEffectKeys = [];
    state.workingBuffer = state.originalBuffer; state.workingData = nativeToData(state.workingBuffer);
    engine.setWorkingBuffer(state.workingBuffer); applyEffects(defaultEffects(), 'normal', 'Normal', FACTORY_PRESETS.normal.colors);
    updateZoom(1); updateAfterBufferChange(); updateHistoryButtons(); updateSelectionUI(); showMessage('The original audio and all controls were restored.', 'success');
  }

  // ---------------- Simple Mode and Studio Mode ----------------
  // This file is Simple Mode: one song, every tool. The studio is a separate
  // set of files in studio/, downloaded the first time someone goes there.
  async function setEditorMode(mode, persist) {
    const studio = mode === 'studio';
    if (studio && (isBusy() || state.recorder && state.recorder.state === 'recording')) return showBusyMessage();
    if (persist) { try { localStorage.setItem(ENVIRONMENT_KEY, studio ? 'studio' : 'simple'); } catch (error) {} }
    if (studio === (state.editorMode === 'studio')) return;
    if (!studio) {
      state.editorMode = 'simple';
      if (window.AudioEditorStudio) window.AudioEditorStudio.exit();
      document.title = simpleTitle;
      $('simpleModeBtn').setAttribute('aria-pressed', 'true'); $('studioModeBtn').setAttribute('aria-pressed', 'false');
      resizeWaveform();
      return;
    }
    if (engine.playing) { state.playhead = engine.pause(); resyncPlaybackUI(); updateProgress(state.playhead); }
    state.editorMode = 'studio';
    $('simpleModeBtn').setAttribute('aria-pressed', 'false'); $('studioModeBtn').setAttribute('aria-pressed', 'true');
    setProcessing(true, 'Opening the studio...', 40);
    try {
      const Studio = await window.AudioEditorLoader.needStudio();
      if (state.editorMode === 'studio') await Studio.enter(studioHost);
      // A problem reported before the studio opened belongs on its screen.
      const note = $('appMessage');
      if (!note.hidden && note.dataset.type === 'error' && Studio.current) { Studio.current.message(note.textContent, 'error', 0); note.hidden = true; }
      if (Tour) Tour.studioReady();
    } catch (error) {
      state.editorMode = 'simple';
      document.body.classList.remove('studio-mode');
      $('simpleModeBtn').setAttribute('aria-pressed', 'true'); $('studioModeBtn').setAttribute('aria-pressed', 'false');
      showMessage(error.message, 'error', 0);
    } finally { setProcessing(false); document.documentElement.classList.remove('studio-wait'); }
  }

  // What the studio may use from this editor.
  const studioHost = {
    presets: FACTORY_PRESETS,
    core: Core,
    exporter: ExportApi,
    confirm: Dialogs.confirm,
    download: triggerDownload,
    readDuration,
    mark: (what) => Store.mark(what),
    autosave: () => autosave.enabled,
    userPresets: () => state.userPresets,
    exportPresets: () => exportPresets(),
    importPresets,
    colors: () => state.vibeColors.map((color, index) => (/^#[0-9a-f]{6}$/i.test(color) ? color : ['#8b5cf6', '#22d3ee'][index])),
    setColors,
    setMode: (mode) => setEditorMode(mode, true),
    openProjects,
    tutorials: () => Tour.openList(),
    openProjectFile,
    importFromDrive,
    readyFor,
    deliver,
    extractSound,
    hasDrive: Boolean(window.AudioEditorLoader.driveId),
    decodeFlac: (bytes) => decodeFlac(engine.context.rawContext, bytes),
    get ai() { return aiTools.studio; },
    simpleSong: () => (state.workingBuffer ? { name: String(state.file && state.file.name || 'Audio').replace(/\.[^.]+$/, ''), buffer: state.workingBuffer, effects: normalizeEffects(state.effects) } : null),
    // Opens audio made in the studio here, with clean settings.
    async openInSimple(blob, name) {
      if (state.workingBuffer && !(await Dialogs.confirm({ title: 'Replace the song in Simple Mode?', text: `${state.file.name} is open there. Simple Mode keeps one song at a time.`, confirm: 'Replace' }))) return;
      await setEditorMode('simple', true);
      await applyEffects(defaultEffects(), 'normal', 'Normal', FACTORY_PRESETS.normal.colors);
      await loadAudioFile(new File([blob], `${Core.sanitizeBaseName(name)}.wav`, { type: 'audio/wav' }));
    },
  };

  async function autoProtectFromClipping() {
    if (!state.workingBuffer) return showMessage('Load an audio file before running auto protection.', 'error');
    if (isBusy()) return showBusyMessage();
    const analysisEffects = normalizeEffects(state.effects);
    analysisEffects.limiterEnabled = false;
    const sampleRate = state.workingBuffer.sampleRate === 48000 ? 48000 : 44100;
    const channels = state.workingBuffer.numberOfChannels === 1 ? 1 : 2;
    let successMessage = '';
    setProcessing(true, 'Analyzing full-track peak...', 2);
    try {
      const rendered = await ExportApi.renderProcessedAudio(state.workingBuffer, analysisEffects, { sampleRate, channels, cleanLimiter: state.cleanBass }, (progress) => {
        setProcessing(true, 'Analyzing full-track peak...', Math.min(95, Math.round(progress / 0.55 * 95)));
      });
      const peakDb = Core.gainToDb(ExportApi.bufferPeak(rendered));
      const previousGain = Number(state.effects.gainDb) || 0;
      const nextEffects = normalizeEffects(state.effects);
      nextEffects.gainDb = Core.protectiveGainDb(previousGain, peakDb, -1);
      nextEffects.limiterEnabled = true;
      nextEffects.limiterThreshold = -1;
      await applyEffects(nextEffects, 'custom', 'Auto Protected', null, { allowWhileProcessing: true });
      state.lastEffectKeys = ['gainDb', 'limiterEnabled', 'limiterThreshold'];
      updateResetEffectButton();
      const reduction = previousGain - nextEffects.gainDb;
      successMessage = reduction > 0.05
        ? `Auto protection reduced Processing Gain by ${reduction.toFixed(1)} dB and enabled the -1 dB limiter.`
        : 'Auto protection enabled the -1 dB limiter; no gain reduction was needed.';
    } catch (error) {
      showMessage(`Auto protection failed: ${error.message || 'Unable to analyze this track.'}`, 'error', 0);
    } finally {
      setProcessing(false);
    }
    if (successMessage) showMessage(successMessage, 'success', 6000);
  }

  function beginExport(what) {
    const controller = new AbortController();
    Store.mark(what);
    setCancel(() => controller.abort());
    return controller.signal;
  }

  function updateExportUI() {
    const format = document.querySelector('input[name="exportFormat"]:checked').value;
    $('bitDepthField').hidden = format !== 'wav';
    $('bitrateField').hidden = !['mp3', 'm4a'].includes(format);
    $('exportFilename').value = Core.buildExportFilename($('exportFilename').value, format === 'm4a' ? 'm4a' : format);
  }

  function setExportButton(id, phase, label) {
    const button = $(id);
    clearTimeout(setExportButton[id]);
    Motion.swapIcon(button.querySelector('.icon-swap'), phase);
    Motion.morphText(button.querySelector('.morph-label'), phase === 'busy' ? 'Exporting...' : phase === 'done' ? 'Exported' : label);
    if (phase === 'done') setExportButton[id] = setTimeout(() => setExportButton(id, 'idle', label), 2200);
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; document.body.appendChild(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function exportCurrentAudio() {
    if (state.aiRunning) return showBusyMessage();
    if (!state.workingBuffer || state.exporting) return showMessage('Load an audio file first.', 'error');
    const format = document.querySelector('input[name="exportFormat"]:checked').value;
    let settings;
    try {
      settings = Core.validateExportSettings({ format, sampleRate: Number($('exportSampleRate').value), channels: Number($('exportChannels').value), bitDepth: Number($('exportBitDepth').value), bitrate: Number($('exportBitrate').value), loudness: Number($('exportLoudness').value) });
    } catch (error) { return showMessage(error.message, 'error'); }
    settings.cleanLimiter = state.cleanBass;
    const place = $('exportPlace').value; if (!(await readyFor(place))) return;
    state.exporting = true; $('downloadBtn').disabled = true; setProcessing(true, 'Rendering effects...', 1); setExportButton('downloadBtn', 'busy', 'Export audio');
    let exported = false;
    try {
      const signal = beginExport('export');
      const result = await ExportApi.exportAudio({ buffer: state.workingBuffer, effectState: normalizeEffects(state.effects), settings, metadata: collectMetadata(), signal, onProgress: (progress, message) => setProcessing(true, message, Math.round(progress * 100)) });
      const filename = Core.buildExportFilename($('exportFilename').value, result.extension);
      $('exportFilename').value = filename;
      const went = await deliver(result.blob, filename, place, { signal, onProgress: (share) => setProcessing(true, 'Sending to Google Drive...', Math.round(share * 100)) });
      exported = true;
      const peak = result.peak; const peakDb = Core.gainToDb(peak);
      $('peakValue').textContent = `${peakDb.toFixed(1)} dB`; $('clipIndicator').textContent = peak >= .999 ? 'CLIPPING DETECTED' : 'Clipping: No'; $('clipIndicator').classList.toggle('active', peak >= .999);
      const loudnessNote = result.loudness ? ` Loudness ${result.loudness.target} LUFS (was ${result.loudness.measured.toFixed(1)}).` : '';
      if (went !== 'fallback') showMessage(went === 'drive' ? `${filename} is in your Google Drive.` : `${filename} exported successfully.${loudnessNote}`, 'success', 6000);
    } catch (error) { if (error.cancelled) showMessage('Export cancelled.', 'info', 2500); else showMessage(`Export failed: ${friendlyError(error, 'Unknown encoder error.')}`, 'error', 0); }
    finally { Store.mark(''); state.exporting = false; $('downloadBtn').disabled = false; setProcessing(false, exported ? 'Audio exported' : ''); setExportButton('downloadBtn', exported ? 'done' : 'idle', 'Export audio'); }
  }

  function bindWaveform() {
    canvas.addEventListener('pointerdown', (event) => {
      if (!state.workingData) return; engine.primeFromGesture(); canvas.setPointerCapture(event.pointerId);
      state.draggingSelection = true; state.pointerStartX = event.clientX; state.pointerStartTime = pointerTime(event); state.selection = { start: state.pointerStartTime, end: state.pointerStartTime }; updateSelectionUI(); event.preventDefault();
    });
    canvas.addEventListener('pointermove', (event) => { if (!state.draggingSelection) return; state.selection = { start: state.pointerStartTime, end: pointerTime(event) }; updateSelectionUI(); event.preventDefault(); });
    const finish = (event) => {
      if (!state.draggingSelection) return; state.draggingSelection = false;
      if (Math.abs(event.clientX - state.pointerStartX) < 5) { state.selection = null; seekTo(pointerTime(event), false); }
      else state.selection = Core.normalizeSelection(state.selection, currentDuration());
      updateSelectionUI();
    };
    canvas.addEventListener('pointerup', finish); canvas.addEventListener('pointercancel', finish);
    $('clearSelectionBtn').addEventListener('click', () => { state.selection = null; updateSelectionUI(); });
    $('zoomInBtn').addEventListener('click', () => updateZoom(state.zoom * 1.5)); $('zoomOutBtn').addEventListener('click', () => updateZoom(state.zoom / 1.5)); $('zoomResetBtn').addEventListener('click', () => updateZoom(1));
    $('waveLeftBtn').addEventListener('click', () => $('waveformScroll').scrollBy({ left: -$('waveformScroll').clientWidth * .7, behavior: 'smooth' }));
    $('waveRightBtn').addEventListener('click', () => $('waveformScroll').scrollBy({ left: $('waveformScroll').clientWidth * .7, behavior: 'smooth' }));
    $('waveformScroll').addEventListener('scroll', () => {
      cancelAnimationFrame(waveformScrollFrame);
      waveformScrollFrame = requestAnimationFrame(() => { waveformCacheKey = ''; drawWaveform(); });
    }, { passive: true });
    window.addEventListener('resize', () => { clearTimeout(resizeWaveform.timer); resizeWaveform.timer = setTimeout(resizeWaveform, 120); });
  }

  function bindUpload() {
    $('fileInput').addEventListener('change', (event) => { const file = event.target.files && event.target.files[0]; if (file) loadAudioFile(file); });
    const upload = $('uploadSection');
    ['dragenter', 'dragover'].forEach((name) => upload.addEventListener(name, (event) => { event.preventDefault(); upload.classList.add('drag-over'); }));
    ['dragleave', 'drop'].forEach((name) => upload.addEventListener(name, (event) => { event.preventDefault(); upload.classList.remove('drag-over'); }));
    upload.addEventListener('drop', (event) => { const file = event.dataTransfer.files && event.dataTransfer.files[0]; if (file) loadAudioFile(file); });
    upload.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $('fileInput').click(); } });
  }

  function bindPlayer() {
    $('playBtn').addEventListener('click', togglePlayback);
    $('navPlayBtn').addEventListener('click', togglePlayback);
    $('stopBtn').addEventListener('click', () => { engine.stop(); setPlayIcon(false); updateProgress(0); });
    $('backBtn').addEventListener('click', () => seekTo(state.playhead - 10)); $('forwardBtn').addEventListener('click', () => seekTo(state.playhead + 10));
    const bar = $('progressBar');
    // while dragging, preview the position; the audio jumps when the drag ends
    bar.addEventListener('pointerdown', () => { if (state.workingBuffer) state.seeking = true; });
    bar.addEventListener('input', (event) => {
      if (!event.isTrusted || !state.workingBuffer) return;
      const time = Number(bar.value);
      $('currentTime').textContent = formatTime(time);
      bar.setAttribute('aria-valuetext', `${formatTime(time)} of ${formatTime(playbackDuration())}`);
      if (!state.seeking) return;
      state.previewPlayhead = time;
    });
    bar.addEventListener('change', (event) => {
      if (!event.isTrusted || !state.workingBuffer) return;
      state.seeking = false;
      seekTo(Number(bar.value));
    });
    const endSeek = () => { if (state.seeking) { state.seeking = false; if (state.workingBuffer) seekTo(Number(bar.value)); } };
    window.addEventListener('pointerup', endSeek);
    window.addEventListener('pointercancel', endSeek);
    bar.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); seekTo(state.playhead + (event.key === 'ArrowLeft' ? -5 : 5)); }
      else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); seekTo(event.key === 'Home' ? 0 : playbackDuration()); }
    });
    $('compareOriginalBtn').addEventListener('click', () => compare('original')); $('compareModifiedBtn').addEventListener('click', () => compare('modified'));
  }

  function filterPresets() {
    const active = document.querySelector('.preset-filter.active');
    const category = active ? active.dataset.filter : 'all';
    const query = $('presetSearchInput').value.trim().toLowerCase();
    let matches = 0;
    document.querySelectorAll('.preset-btn').forEach((button) => {
      const visible = (category === 'all' || button.dataset.category === category) && button.textContent.toLowerCase().includes(query);
      button.hidden = !visible;
      if (visible) matches++;
    });
    $('presetEmpty').hidden = matches > 0;
    $('presetEmpty').textContent = matches ? '' : category === 'all' ? `No presets match "${query}".` : `No presets match "${query}" in ${active.textContent}. Choose All to search every preset.`;
  }

  function setPresetSearch(open) {
    const input = $('presetSearchInput');
    $('presetSearch').classList.toggle('open', open);
    $('presetSearchOpen').setAttribute('aria-expanded', String(open));
    input.tabIndex = open ? 0 : -1;
    $('presetSearchClose').tabIndex = open ? 0 : -1;
    if (open) { input.focus({ preventScroll: true }); return; }
    const hadQuery = Boolean(input.value);
    input.value = '';
    filterPresets();
    if (hadQuery) Motion.stagger($('presetsGrid').children);
    $('presetSearchOpen').focus({ preventScroll: true });
  }

  function bindPresets() {
    $('presetToggle').addEventListener('click', () => { const open = $('presetToggle').getAttribute('aria-expanded') !== 'true'; $('presetToggle').setAttribute('aria-expanded', String(open)); Motion.morphText($('presetToggleLabel'), open ? 'Hide presets' : 'Show presets'); $('presetPanel').setAttribute('aria-hidden', String(!open)); $('presetPanel').inert = !open; $('presetPanel').classList.toggle('open', open); if (open) Motion.stagger($('presetsGrid').children, $('presetToggle')); });
    document.querySelectorAll('.preset-filter').forEach((filter) => filter.addEventListener('click', () => {
      document.querySelectorAll('.preset-filter').forEach((button) => button.classList.toggle('active', button === filter));
      filterPresets();
      Motion.stagger($('presetsGrid').children);
    }));
    $('presetSearchOpen').addEventListener('click', () => setPresetSearch(true));
    $('presetSearchClose').addEventListener('click', () => setPresetSearch(false));
    $('presetSearchInput').addEventListener('input', filterPresets);
    $('presetSearchInput').addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); setPresetSearch(false); } });
    $('savePresetBtn').addEventListener('click', () => { try { const record = Core.createPresetRecord($('presetNameInput').value, state.effects); state.userPresets.push(record); saveUserPresets(); renderUserPresets(); Motion.flyArc($('savePresetBtn'), $('myPresetsList').lastElementChild, { label: record.name }); $('presetNameInput').value = '';Icons.createIcons(); showMessage(`${record.name} saved on this device.`, 'success'); } catch (error) { showMessage(error.message, 'error'); } });
  }

  function bindEditorMode() {
    $('demoSongBtn').addEventListener('click', loadDemoSong);
    $('projectOpenBtn').addEventListener('click', openProjects);
    $('driveImportBtn').hidden = $('exportPlaceField').hidden = !window.AudioEditorLoader.driveId;
    $('driveImportBtn').addEventListener('click', importFromDrive);
    $('projectSaveBtn').addEventListener('click', openProjects);
    $('narrationBtn').addEventListener('click', () => openLab('speech'));
    document.querySelectorAll('[data-lab]').forEach((button) => button.addEventListener('click', () => openLab(button.dataset.lab)));
    $('simpleModeBtn').addEventListener('click', () => setEditorMode('simple', true));
    $('studioModeBtn').addEventListener('click', () => setEditorMode('studio', true));
  }

  function bindWorkspaceNavigation() {
    document.querySelectorAll('[data-panel-target]').forEach((button) => button.addEventListener('click', () => {
      const panel = $(button.dataset.panelTarget);
      if (!panel) return;
      panel.open = true;
      document.querySelectorAll('[data-panel-target]').forEach((item) => item.classList.toggle('active', item === button));
      window.setTimeout(() => panel.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40);
    }));
    document.querySelectorAll('.editor-panel').forEach((panel) => panel.addEventListener('toggle', () => {
      if (!panel.open) return;
      document.querySelectorAll('[data-panel-target]').forEach((button) => button.classList.toggle('active', button.dataset.panelTarget === panel.id));
    }));
  }

  function bindAdvanced() {
    bindSwitch('eightDToggle', 'eightD', { control: 'eightDSpeed', section: 'basic', rebuild: true });
    bindSwitch('highPassToggle', 'highPassEnabled', { section: 'advanced' }); bindSwitch('lowPassToggle', 'lowPassEnabled', { section: 'advanced' });
    bindSwitch('compressorToggle', 'compressorEnabled', { section: 'advanced' }); bindSwitch('limiterToggle', 'limiterEnabled', { section: 'advanced' });
    $('resetEqBtn').addEventListener('click', () => { if (isBusy()) return showBusyMessage(); state.effects.advancedEq = JSON.parse(JSON.stringify(DEFAULT_ADVANCED_EQ)); renderAdvancedEq(); markCustom('advanced', []); rebuildGraphKeepingUI().catch((error) => showMessage(error.message, 'error')); });
    $('resetBasicBtn').addEventListener('click', () => resetSection('basic')); $('resetAdvancedBtn').addEventListener('click', () => resetSection('advanced'));
    $('resetEffectBtn').addEventListener('click', resetLastEffect); $('resetBtn').addEventListener('click', resetAll);
    $('silenceThreshold').addEventListener('input', (event) => { if (!event.isTrusted) return; Motion.odometer($('silenceThresholdValue'), `${$('silenceThreshold').value} dB`); updateRangeFill($('silenceThreshold')); scheduleSilenceAnalysis(); });
    $('silenceDuration').addEventListener('input', (event) => { if (!event.isTrusted) return; Motion.odometer($('silenceDurationValue'), `${Number($('silenceDuration').value).toFixed(2)} s`); updateRangeFill($('silenceDuration')); scheduleSilenceAnalysis(); });
  }

  function isEditableTarget(target) { return target && target.matches && (target.matches('input, textarea, select') || target.isContentEditable); }
  function isActivatableTarget(target) { return Boolean(target && target.closest && target.closest('button, a[href], summary, [role="button"], [role="switch"], label')); }
  function hasPageTextSelection() { const selection = window.getSelection && window.getSelection(); return Boolean(selection && !selection.isCollapsed && String(selection).trim()); }
  function bindKeyboard() {
    window.addEventListener('keydown', (event) => {
      if (state.editorMode === 'studio' || document.querySelector('dialog[open]')) return;
      if (isEditableTarget(event.target)) return;
      if (event.defaultPrevented || event.isComposing || !event.key) return;
      const modifier = event.ctrlKey || event.metaKey;
      const plain = !modifier && !event.altKey;
      if (event.code === 'Space') {
        if (!plain || isActivatableTarget(event.target)) return;
        event.preventDefault(); if (!event.repeat) togglePlayback();
      }
      else if (plain && event.key.toLowerCase() === 'j') { event.preventDefault(); seekTo(state.playhead - 10); }
      else if (plain && event.key.toLowerCase() === 'l') { event.preventDefault(); seekTo(state.playhead + 10); }
      else if (modifier && event.key.toLowerCase() === 'z' && !event.shiftKey) { event.preventDefault(); $('undoBtn').click(); }
      else if ((modifier && event.key.toLowerCase() === 'z' && event.shiftKey) || (modifier && event.key.toLowerCase() === 'y')) { event.preventDefault(); $('redoBtn').click(); }
      else if (modifier && event.key.toLowerCase() === 'c') { if (!state.selection || hasPageTextSelection()) return; event.preventDefault(); $('copyBtn').click(); }
      else if (modifier && event.key.toLowerCase() === 'x') { if (!state.selection || hasPageTextSelection()) return; event.preventDefault(); $('cutBtn').click(); }
      else if (modifier && event.key.toLowerCase() === 'v') { if (!state.clipboard) return; event.preventDefault(); $('pasteBtn').click(); }
      else if (plain && (event.key === 'Delete' || event.key === 'Backspace')) { if (state.selection) { event.preventDefault(); $('deleteBtn').click(); } }
    });
  }

  // One broken feature must not take the others down with it.
  function guard(name, start) {
    try { return start(); } catch (error) { console.error(`${name} did not start.`, error); return undefined; }
  }

  let lastFailure = 0;
  function reportFailure(error) {
    const text = String(error && error.message || error || '');
    if (!text || /ResizeObserver loop|Script error/i.test(text) || Date.now() - lastFailure < 5000) return;
    lastFailure = Date.now();
    showMessage(friendlyError(error, '') === text ? 'Something went wrong in one tool. The rest of the editor still works, and your project is saved.' : friendlyError(error, ''), 'error', 8000);
  }

  function showMeter(meter) {
    if (playerInView) { $('peakValue').textContent = `${meter.peakDb.toFixed(1)} dB`; $('rmsValue').textContent = `${meter.rmsDb.toFixed(1)} dB`; }
    if (meter.clipping !== showMeter.clipping) {
      showMeter.clipping = meter.clipping;
      $('clipIndicator').textContent = meter.clipping ? 'CLIPPING DETECTED' : 'Clipping: No'; $('clipIndicator').classList.toggle('active', meter.clipping);
    }
    if (meter.clipping) suggestCleanBass();
  }

  function applyPerformanceMode() {
    const budgets = Device.budgets;
    state.history.maxBytes = budgets.history;
    state.history.maxSingleBytes = budgets.singleStep;
    if (state.workingData) { waveformCacheKey = ''; resizeWaveform(); if (!engine.playing) drawSpectrumIdle(); }
  }

  function initialize() {
    window.addEventListener('error', (event) => reportFailure(event.error || event.message));
    window.addEventListener('unhandledrejection', (event) => reportFailure(event.reason));
    canvas = $('waveform'); canvasContext = canvas.getContext('2d');
    engine = new EngineApi.AudioEngine({ onMeter: showMeter });
    engine.setEffectState(state.effects);
    guard('Player', watchPlayer);
    guard('AI tools', () => { aiTools = createAiTools(); });
    if (!aiTools) aiTools = { refresh() {}, load() {}, backToRecommended() {} };
    try { state.userPresets = Core.parsePresetCollection(localStorage.getItem(PRESET_STORAGE_KEY)); } catch (error) { state.userPresets = []; }
    guard('Presets', () => { renderFactoryPresets(); renderUserPresets(); });
    guard('Effects', () => { renderAdvancedEq(); syncEffectsToUI(); });
    Object.entries({ bindUpload, bindPlayer, bindWaveform, bindEditing, bindEffectControls, bindAdvanced, bindPresets, bindEditorMode, bindWorkspaceNavigation, bindKeyboard, bindFeatures }).forEach(([name, bind]) => guard(name, bind));
    document.querySelectorAll('input[type="range"]').forEach(updateRangeFill);
    document.querySelectorAll('input[name="exportFormat"]').forEach((input) => input.addEventListener('change', updateExportUI));
    $('downloadBtn').addEventListener('click', exportCurrentAudio); $('autoProtectBtn').addEventListener('click', autoProtectFromClipping); updateExportUI(); updateSelectionUI(); updateHistoryButtons();
    const prime = () => engine.primeFromGesture(); document.addEventListener('pointerdown', prime, { passive: true }); document.addEventListener('touchend', prime, { passive: true }); document.addEventListener('keydown', prime);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { if (engine.playing) engine.ensureRunning().catch(() => {}); }
      else saveNow();
    });
    window.addEventListener('pagehide', () => { cancelAnimationFrame(state.animationFrame); Store.mark(''); if (engine) engine.stop(); });
    // Any control inside the editor may change the project.
    ['input', 'change'].forEach((name) => $('editorWorkspace').addEventListener(name, (event) => { if (event.isTrusted) queueSave(false); }));
    $('editPanel').addEventListener('toggle', scheduleSilenceAnalysis);
    Device.onChange(applyPerformanceMode);
    guard('Settings', () => Dialogs.init({ autosave, saveNow, clearProject: () => { clearTimeout(autosave.timer); autosave.fileSaved = false; autosave.audio = null; autosave.audioDirty = state.workingBuffer !== state.originalBuffer; setSaveStatus(''); $('restoreCard').hidden = true; return Store.clear(); },
      manageModels: () => aiTools.studio.manage(), models: () => aiTools.report(),
      simpleReport: () => {
        const sizes = new Set([state.originalBuffer, state.workingBuffer].filter(Boolean));
        return { audio: [...sizes].reduce((total, buffer) => total + buffer.length * buffer.numberOfChannels * 4, 0), undo: state.history.undoBytes + state.history.redoBytes, engine: engine.graph ? `${engine.context.rawContext.sampleRate} Hz, ${engine.context.rawContext.state}` : 'Starts with the first Play' };
      },
    }));
    Icons.createIcons();
    guard('Preset link', loadPresetFromLink);
    try { if (localStorage.getItem(CLEAN_BASS_STORAGE_KEY) === '1') setCleanBass(true, false); } catch (error) {}
    reportCrash();
    offerRestore();
    guard('Tutorial', () => { Tour.init({ demo: loadDemoSong, hasSong: () => Boolean(state.workingBuffer), busy: () => isBusy() || Boolean(state.recorder && state.recorder.state === 'recording'), mode: () => (state.editorMode === 'studio' ? 'studio' : 'simple'), chosenMode: savedMode, setMode: (mode) => setEditorMode(mode, true), studio: studioApp, openLab, openProjects, tell, song: songForTutorial }); });
    // Back to where they were. Links with a preset always open Simple Mode,
    // and links from the landing page say which one they want.
    if (linkedMode) { history.replaceState(null, '', window.location.pathname + window.location.search); if (stored(ENVIRONMENT_KEY)) { try { localStorage.setItem(ENVIRONMENT_KEY, linkedMode); } catch (error) {} } }
    const start = () => guard('Tutorial', () => Tour.start());
    if (stored(ENVIRONMENT_KEY) === 'studio' && !/[#&](?:use|preset)=/.test(firstHash)) setEditorMode('studio', false).then(start); else { document.documentElement.classList.remove('studio-wait'); start(); }
  }

  const firstHash = window.location.hash || '';
  const linkedMode = (/[#&]mode=(simple|studio)\b/.exec(firstHash) || [])[1] || '';
  function stored(key) { try { return localStorage.getItem(key) || ''; } catch (error) { return ''; } }
  // On a first visit, the mode of the link is already picked in the welcome.
  function savedMode() { return stored(ENVIRONMENT_KEY) || linkedMode; }

  document.addEventListener('DOMContentLoaded', initialize);
})();


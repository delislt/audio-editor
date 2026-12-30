const test = require('node:test');
const assert = require('node:assert/strict');
require('../audio-editor-core.js');
const Export = require('../export-engine.js');
const Engine = require('../audio-engine.js');

function fakeAudioBuffer(channels, sampleRate = 44100) {
  return {
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
    getChannelData(index) { return channels[index]; },
  };
}

test('WAV encoder writes valid 16-bit stereo metadata and interleaved data', async () => {
  const input = fakeAudioBuffer([
    new Float32Array([0, 1, -1]),
    new Float32Array([0.5, -0.5, 0.25]),
  ]);
  const blob = Export.encodeWav(input, 16);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...bytes.subarray(8, 12)), 'WAVE');
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(bytes.length, 44 + 3 * 2 * 2);
  assert.equal(view.getInt16(46, true), 16384);
});

test('WAV encoder writes real 24-bit PCM payload size', async () => {
  const input = fakeAudioBuffer([new Float32Array([0, 1, -1, 0.25])], 48000);
  const blob = Export.encodeWav(input, 24);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getUint16(34, true), 24);
  assert.equal(view.getUint32(40, true), 12);
  assert.equal(bytes.length, 56);
});

test('WAV encoder pads odd-sized 24-bit mono data before metadata', async () => {
  const input = fakeAudioBuffer([new Float32Array([0, 1, -1])], 48000);
  for (const metadata of [{ title: 'Odd', artist: 'Test' }, undefined]) {
    const blob = Export.encodeWav(input, 24, metadata);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    assert.equal(view.getUint32(40, true), 9);
    assert.equal(bytes[53], 0);
    assert.equal(view.getUint32(4, true), bytes.length - 8);
    assert.equal(bytes.length % 2, 0);
    if (metadata) assert.equal(String.fromCharCode(...bytes.subarray(54, 58)), 'LIST');
    else assert.equal(bytes.length, 54);
  }
});

test('effect tail and output metadata reflect the selected format', () => {
  assert.equal(Export.effectTailSeconds({ reverb: 0, echo: 0 }), 0);
  assert.equal(Export.effectTailSeconds({ reverb: 0, echo: 0, pitch: 5, fineTune: 0 }), 0.12);
  assert.ok(Export.effectTailSeconds({ reverb: 50, echo: 0 }) >= 2);
  assert.equal(Export.extensionFor('m4a'), 'm4a');
  assert.equal(Export.mimeFor('flac'), 'audio/flac');
});

test('playback rate follows speed without being changed by pitch or fine tune', () => {
  assert.equal(Engine.playbackRateForState({ speed: 1, pitch: 0, fineTune: 0 }, 'modified'), 1);
  assert.equal(Engine.playbackRateForState({ speed: 0.75, pitch: 0, fineTune: 0 }, 'modified'), 0.75);
  assert.equal(Engine.playbackRateForState({ speed: 1, pitch: 12, fineTune: 0 }, 'modified'), 1);
  assert.equal(Engine.playbackRateForState({ speed: 0.75, pitch: -12, fineTune: -100 }, 'modified'), 0.75);
  assert.equal(Engine.playbackRateForState({ speed: 0.5, pitch: -12, fineTune: -100 }, 'original'), 1);
});

test('dedicated pitch options are fully wet without feedback or extra delay', () => {
  assert.deepEqual(Engine.pitchShiftOptions({ pitch: 0, fineTune: 0 }), {
    pitch: 0, windowSize: 0.04, delayTime: 0, feedback: 0, wet: 0,
  });
  assert.deepEqual(Engine.pitchShiftOptions({ pitch: 12, fineTune: 0 }), {
    pitch: 12, windowSize: 0.08, delayTime: 0, feedback: 0, wet: 1,
  });
  const clamped = Engine.pitchShiftOptions({ pitch: 40, fineTune: 500 });
  assert.equal(clamped.pitch, 13);
  assert.equal(clamped.wet, 1);
  assert.ok(clamped.windowSize >= 0.04 && clamped.windowSize <= 0.08);
});

test('pitch-shifted playback creates exactly one regular player source', () => {
  const previousTone = globalThis.Tone;
  const created = { players: 0 };
  class FakePlayer {
    constructor(buffer) { this.buffer = buffer; this.playbackRate = 1; created.players += 1; }
    connect(target) { this.target = target; }
    disconnect() {}
    dispose() {}
  }
  globalThis.Tone = { Player: FakePlayer };
  try {
    const engine = new Engine.AudioEngine();
    engine.graph = { input: {}, bypassInput: {} };
    engine.workingBuffer = { duration: 10, sampleRate: 44100 };
    engine.effectState = { speed: 0.75, pitch: 12, fineTune: 0 };
    engine.createSource();
    assert.equal(created.players, 1);
    assert.equal(engine.sourceKind, 'single');
    assert.equal(engine.source.playbackRate, 0.75);
  } finally {
    globalThis.Tone = previousTone;
  }
});

test('pitch-shifted export keeps the selected tempo and creates one source', async () => {
  const previousTone = globalThis.Tone;
  const previousEngine = globalThis.AudioEditorEngine;
  const observed = { players: 0 };
  class FakePlayer {
    constructor(buffer) { this.buffer = buffer; this.playbackRate = 1; observed.players += 1; }
    set playbackRate(value) { this._playbackRate = value; observed.playbackRate = value; }
    get playbackRate() { return this._playbackRate; }
    connect(target) { this.target = target; }
    start(time, offset) { observed.start = [time, offset]; }
  }
  globalThis.Tone = {
    Player: FakePlayer,
    OfflineContext: class {
      constructor(channels, duration, sampleRate) {
        observed.offline = { duration, channels, sampleRate };
        this.rawContext = { currentTime: 0, startRendering: async () => ({ length: 4 }) };
      }
    },
    getContext() { return observed.context || 'live'; },
    setContext(context) { observed.context = context; },
  };
  globalThis.AudioEditorEngine = {
    playbackRateForState: Engine.playbackRateForState,
    createToneEffectGraph() { return { input: {} }; },
    disposeToneGraph() { observed.disposed = true; },
  };
  try {
    const buffer = { numberOfChannels: 2, length: 441000, duration: 10 };
    await Export.renderProcessedAudio(buffer, { speed: 0.75, pitch: 12, fineTune: 0, reverb: 0, echo: 0 }, { channels: 2, sampleRate: 44100 });
    assert.equal(observed.players, 1);
    assert.equal(observed.playbackRate, 0.75);
    assert.equal(observed.offline.duration, 10 / 0.75 + 0.12);
    assert.deepEqual(observed.start, [0, 0]);
    assert.equal(observed.context, 'live', 'playback keeps its own context after a render');
    assert.equal(observed.disposed, true, 'the render graph is freed');
  } finally {
    globalThis.Tone = previousTone;
    globalThis.AudioEditorEngine = previousEngine;
  }
});

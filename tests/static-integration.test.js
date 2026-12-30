const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'painel', 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const editorCore = fs.readFileSync(path.join(root, 'audio-editor-core.js'), 'utf8');
const audioEngine = fs.readFileSync(path.join(root, 'audio-engine.js'), 'utf8');
const loader = fs.readFileSync(path.join(root, 'loader.js'), 'utf8');
const exportEngine = fs.readFileSync(path.join(root, 'export-engine.js'), 'utf8');

test('all DOM ids referenced by the application exist and are unique', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  const references = [...script.matchAll(/\$\('([^']+)'\)/g)].map((match) => match[1]);
  const missing = [...new Set(references.filter((id) => !ids.includes(id)))];
  assert.deepEqual(missing, []);
});

test('static dependency order loads codecs and engine before the application', () => {
  const requiredOrder = [
    'theme.js',
    'device.js',
    'Tone.js',
    'loader.js',
    'icons.js',
    'audio-editor-core.js',
    'audio-engine.js',
    'export-engine.js',
    'project-store.js',
    'motion.js',
    'settings.js',
    'ai-tools.js',
    '/script.js',
  ];
  let previous = -1;
  requiredOrder.forEach((name) => {
    const position = html.indexOf(name);
    assert.ok(position > previous, `${name} is loaded out of order or missing`);
    previous = position;
  });
});

test('removed promotional labels and Portuguese UI copy are absent', () => {
  ['REAL-TIME AUDIO LAB', 'LIVE ENGINE', 'LOCAL PROCESSING', 'LIVE SPECTRUM', '24 BIT LOSSLESS']
    .forEach((label) => assert.equal(html.includes(label), false));
  assert.equal(/[À-ÿ]/.test(html), false);
});

test('runtime dependencies are pinned and preset rename is inline', () => {
  assert.match(html, /tone\/14\.8\.49\/Tone\.js/);
  assert.match(loader, /lamejs\/1\.2\.1\//);
  assert.match(loader, /flac@0\.2\.10\//);
  assert.doesNotMatch(html, /@latest/);
  assert.doesNotMatch(script, /window\.prompt|\bprompt\s*\(/);
  assert.match(script, /my-preset-rename-input/);
});

test('factory presets and accessible effect switches remain available', () => {
  const factoryBlock = script.match(/const FACTORY_PRESETS = \{([\s\S]*?)^  \};/m);
  assert.ok(factoryBlock, 'factory preset collection is missing');
  const presetCount = [...factoryBlock[1].matchAll(/^    (?:'[^']+'|[a-z0-9]+):/gm)].length;
  assert.equal(presetCount, 25);
  ['Normal', 'Nightcore', 'Deep Bass', '8D Orbit', 'Club Bathroom', 'Vocal Boost', 'Podcast']
    .forEach((label) => assert.ok(factoryBlock[1].includes(`label: '${label}'`)));
  assert.equal([...factoryBlock[1].matchAll(/factoryPreset\(/g)].length, 25);
  ['fineTune', 'gainDb', 'mid', 'advancedEq', 'vocalBoost', 'stereoWidth', 'distortionDrive', 'highPassEnabled', 'compressorEnabled']
    .forEach((property) => assert.ok(factoryBlock[1].includes(property), `${property} is not used by the factory presets`));
  const clubBathroom = factoryBlock[1].match(/^    clubbathroom: (.*)$/m);
  assert.ok(clubBathroom, 'Club Bathroom preset is missing');
  // through-the-door model: strong low-pass, boosted kick/sub, near-mono source,
  // a long tiled-room tail, and no compressor (it smeared the bass into the highs)
  assert.match(clubBathroom[1], /\blowPassEnabled:\s*true\b/);
  assert.match(clubBathroom[1], /\blowPassFrequency:\s*800\b/);
  assert.match(clubBathroom[1], /\breverbDecay:\s*1\.6\b/);
  assert.match(clubBathroom[1], /\bstereoWidth:\s*25\b/);
  assert.doesNotMatch(clubBathroom[1], /\bcompressorEnabled:\s*true\b/);
  assert.match(audioEngine, /function createRoomImpulse\(/);
  assert.match(audioEngine, /clamp\(state\.lowPassFrequency, 200, 20000\)/);
  assert.doesNotMatch(clubBathroom[1], /\b(?:speed|pitch|fineTune)\s*:/);
  ['eightDToggle', 'highPassToggle', 'lowPassToggle', 'compressorToggle', 'limiterToggle']
    .forEach((id) => assert.match(html, new RegExp(`id="${id}"[^>]+aria-label="[^"]+"`)));
  assert.match(html, /id="resetEffectBtn"[^>]+disabled>Reset Last Effect/);
});

test('simple mode and automatic clipping protection are wired accessibly', () => {
  assert.match(html, /id="simpleModeBtn"[^>]+aria-pressed="false"/);
  assert.match(html, /id="studioModeBtn"[^>]+aria-pressed="true"/);
  assert.match(html, /id="autoProtectBtn"[^>]+aria-describedby="autoProtectHint"/);
  assert.match(script, /audio-editor-ui-mode-v1/);
  assert.match(script, /function setEditorMode\(/);
  assert.match(script, /function autoProtectFromClipping\(/);
  assert.match(script, /ExportApi\.renderProcessedAudio/);
  assert.match(script, /Core\.protectiveGainDb/);
  assert.match(styles, /\.simple-mode \.studio-only-panel/);
});

test('preset summaries retain unclipped stacked layouts', () => {
  assert.match(html, /section-header section-header-rich/);
  assert.match(html, /class="preset-status" aria-live="polite"><span>Active<\/span>/);
  assert.match(styles, /\.preset-toolbar \.section-header-rich > div \{[\s\S]*?display: grid;/);
});


test('audio storage and zoomed waveform avoid full-size duplicate allocations', () => {
  assert.match(script, /cloneBuffers: false/);
  assert.match(script, /buffer\.getChannelData\(index\)/);
  assert.doesNotMatch(script, /new Float32Array\(buffer\.getChannelData\(index\)\)/);
  assert.match(script, /state\.originalBuffer = decoded/);
  assert.doesNotMatch(script, /decodeAudioData\(arrayBuffer\.slice/);
  assert.match(script, /canvas\.width = Math\.round\(viewportWidth \* dpr\)/);
  assert.match(script, /waveformScroll'\)\.addEventListener\('scroll'/);
  assert.match(styles, /#waveform \{ position: sticky; left: 0;/);
  assert.doesNotMatch(editorCore, /silentWindows/);
});

test('polished workspace navigation and tempo shortcuts remain connected', () => {
  ['basicPanel', 'editPanel', 'aiPanel', 'advancedPanel', 'historyPanel', 'metadataPanel', 'exportPanel']
    .forEach((id) => assert.match(html, new RegExp(`id="${id}"`)));
  assert.equal([...html.matchAll(/data-panel-target=/g)].length, 7);
  assert.equal([...html.matchAll(/data-speed-value=/g)].length, 4);
  assert.match(script, /function bindWorkspaceNavigation\(/);
  assert.match(script, /function syncSpeedShortcuts\(/);
  assert.match(styles, /\.workspace-nav \{/);
  assert.match(styles, /@supports selector\(details::details-content\)/);
  assert.match(styles, /\.tempo-shortcuts button\.active/);
});

test('slowed presets use one continuous source without pitch grains or echo', () => {
  ['slowedreverb', 'softslowed', 'deepslowed', 'ultraslowed'].forEach((key) => {
    const preset = script.match(new RegExp(`^    ${key}: (.*)$`, 'm'));
    assert.ok(preset, `${key} preset is missing`);
    assert.doesNotMatch(preset[1], /\bpitch\s*:/);
    assert.doesNotMatch(preset[1], /\bfineTune\s*:/);
    assert.match(preset[1], /\becho:\s*0\b/);
  });
});

test('pitch and export never construct layered grain players', () => {
  assert.doesNotMatch(audioEngine, /GrainPlayer|grainSize|overlap/);
  assert.doesNotMatch(exportEngine, /GrainPlayer|grainSize|overlap/);
  assert.match(audioEngine, /function playbackRateForState\(/);
  assert.match(audioEngine, /new Tone\.PitchShift\(pitchOptions\)/);
  assert.match(audioEngine, /graph\.pitchShift\.wet\.value = pitchOptions\.wet/);
  assert.match(exportEngine, /playbackRateForState\(state, 'modified'\)/);
});


test('playback UI survives graph rebuilds and keyboard input stays safe', () => {
  assert.match(script, /async function rebuildGraphKeepingUI\(/);
  assert.doesNotMatch(script, /engine\.rebuildGraph\(\)\.catch/);
  assert.doesNotMatch(script, /if \(rebuild\) await engine\.rebuildGraph\(\)/);
  // the seek bar is a range input: keyboard and drag never jump to 0:00
  assert.match(html, /<span class="lg-slider seek-slider"><input type="range" id="progressBar"/);
  assert.match(script, /bar\.addEventListener\('change', \(event\) => \{\s*if \(!event\.isTrusted/);
  assert.match(script, /plain && event\.key\.toLowerCase\(\) === 'j'/);
  assert.match(script, /plain && event\.key\.toLowerCase\(\) === 'l'/);
  assert.match(script, /isActivatableTarget\(event\.target\)/);
});

test('liquid glass is vendored, loaded before the app and used for buttons and sliders', () => {
  ['liquid-glass.js', 'liquid-glass.css', 'LICENSE'].forEach((name) => {
    assert.ok(fs.existsSync(path.join(root, 'vendor', 'liquid-glass-2.0.0', name)), `${name} is missing`);
  });
  const glassCss = html.indexOf('vendor/liquid-glass-2.0.0/liquid-glass.css');
  assert.ok(glassCss > -1 && glassCss < html.indexOf('styles.css'), 'liquid-glass.css must load before styles.css');
  const glassJs = html.indexOf('vendor/liquid-glass-2.0.0/liquid-glass.js');
  assert.ok(glassJs > -1 && glassJs < html.indexOf('script.js?'), 'liquid-glass.js must load before script.js');
  ['id="playBtn"', 'id="backBtn"', 'id="stopBtn"', 'id="forwardBtn"', 'id="presetToast"', 'id="processingOverlay"'].forEach((id) => {
    const tag = html.slice(html.lastIndexOf('<', html.indexOf(id)), html.indexOf('>', html.indexOf(id)));
    assert.match(tag, /class="(?:[^"]*\s)?glass(?:\s[^"]*)?"/, `${id} should be a glass element`);
  });
  assert.match(html, /class="workspace-nav glass"/);
  const buttons = [...html.matchAll(/<button[^>]*>/g)].map((match) => match[0]);
  buttons.filter((tag) => /glass-btn/.test(tag)).forEach((tag) => {
    assert.match(tag, /class="[^"]*glass-btn glass\b/, `${tag} should use liquid glass`);
    assert.match(tag, /data-glass-interactive/);
  });
  ['trimBtn', 'cutBtn', 'copyBtn', 'pasteBtn', 'deleteBtn', 'fadeInBtn', 'fadeOutBtn', 'reverseBtn', 'normalizeBtn'].forEach((id) => {
    assert.match(html, new RegExp(`class="glass" data-glass-interactive id="${id}"`));
  });
  const ranges = [...html.matchAll(/<input[^>]*type="range"[^>]*>/g)].length;
  assert.equal([...html.matchAll(/<span class="lg-slider[^"]*"><input[^>]*type="range"[^>]*><\/span>/g)].length, ranges, 'every range uses the glass slider');
  assert.match(script, /function syncRangeVisual\(/);
  assert.match(script, /if \(!event\.isTrusted\) return;/);
  assert.doesNotMatch(html, /fonts\.googleapis|fontshare/);
  assert.match(html, /data-glass-appearance="dark"/);
});

test('preset toast visibility class matches the script', () => {
  assert.match(script, /presetToast'\)\.classList\.add\('show'\)/);
  assert.match(styles, /\.preset-toast\.glass\.show/);
});

test('new tools are present and wired', () => {
  ['loopBtn', 'spectrumCanvas', 'recordBtn', 'monoBtn', 'overlayTrackBtn', 'insertTrackBtn', 'trackFileInput', 'sharePresetBtn', 'exportLoudness', 'videoExportBtn', 'fileTempo', 'fileKey']
    .forEach((id) => assert.match(html, new RegExp(`id="${id}"`)));
  assert.match(script, /function bindFeatures\(/);
  assert.match(fs.readFileSync(path.join(root, 'encode-worker.js'), 'utf8'), /Core\.detectTempo\(/, 'tempo is found away from the page');
  assert.match(script, /Core\.decodePresetLink\(/);
  assert.match(script, /ExportApi\.exportVideo\(/);
  assert.match(exportEngine, /loudnessNormalize/);
  assert.match(audioEngine, /setLoop\(region\)/);
  assert.match(styles, /@keyframes lavaDrift/);
  assert.match(styles, /prefers-reduced-motion: reduce\) \{\s*\.lava-blob \{ animation: none; \}/);
});

test('clean bass is an opt-in experimental switch with a visible hint', () => {
  assert.match(html, /<label class="lg-switch"><input type="checkbox" id="cleanBassToggle"(?![^>]*checked)[^>]*>/);
  assert.match(html, /Turn this on if the audio sounds distorted or clipped/);
  assert.match(script, /CLEAN_BASS_STORAGE_KEY/);
  assert.match(script, /cleanLimiter: state\.cleanBass/);
  assert.match(audioEngine, /createAudioWorkletNode\('editor-limiter'/);
  assert.match(exportEngine, /exportSettings\.cleanLimiter/);
});

test('effect switches are Liquid Glass switches backed by native checkboxes', () => {
  ['eightDToggle', 'highPassToggle', 'lowPassToggle', 'compressorToggle', 'limiterToggle', 'cleanBassToggle'].forEach((id) => {
    assert.match(html, new RegExp(`<label class="lg-switch"><input type="checkbox" id="${id}" aria-label="[^"]+"`));
  });
  assert.match(html, /id="limiterToggle"[^>]* checked>/);
  assert.doesNotMatch(html, /class="switch"/);
  assert.match(script, /addEventListener\('change', async \(\) => \{\s*if \(syncingSwitch\) return;/);
});

test('metadata editor is wired into every export', () => {
  ['metadataPanel', 'metaTitle', 'metaArtist', 'metaAlbum', 'metaAlbumArtist', 'metaGenre', 'metaYear', 'metaTrack', 'metaComment', 'coverChooseBtn', 'coverRemoveBtn', 'coverFileInput', 'metaRestoreBtn']
    .forEach((id) => assert.match(html, new RegExp(`id="${id}"`)));
  assert.match(script, /metadata: collectMetadata\(\)/);
  assert.match(script, /ExportApi\.readMetadata\(file\)/);
  assert.match(exportEngine, /wavMetadataChunks/);
  assert.match(exportEngine, /buildId3v2Tag/);
  assert.match(exportEngine, /setMetadataTags\(tagCore\.toMediabunnyTags/);
});

test('8D rotation speed updates live while the effect is on', () => {
  const update = audioEngine.slice(audioEngine.indexOf('function updateGraphValues'));
  assert.match(update, /if \(graph\.panLfo\) \{[\s\S]*?clamp\(state\.eightDSpeed, 0\.5, 5\) \/ \(Math\.PI \* 2\)[\s\S]*?graph\.panLfo\.frequency/);
});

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
  assert.match(html, /id="simpleModeBtn"[^>]+aria-pressed="true"/);
  assert.match(html, /id="studioModeBtn"[^>]+aria-pressed="false"/);
  assert.match(html, /id="autoProtectBtn"[^>]+aria-describedby="autoProtectHint"/);
  assert.match(script, /audio-editor-environment/);
  assert.match(script, /function setEditorMode\(/);
  assert.match(script, /function autoProtectFromClipping\(/);
  assert.match(script, /ExportApi\.renderProcessedAudio/);
  assert.match(script, /Core\.protectiveGainDb/);
  assert.match(styles, /\.studio-mode \.app-shell/);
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
  assert.match(html, /<span class="slider seek-slider"><input type="range" id="progressBar"/);
  assert.match(script, /bar\.addEventListener\('change', \(event\) => \{\s*if \(!event\.isTrusted/);
  assert.match(script, /plain && event\.key\.toLowerCase\(\) === 'j'/);
  assert.match(script, /plain && event\.key\.toLowerCase\(\) === 'l'/);
  assert.match(script, /isActivatableTarget\(event\.target\)/);
});

test('controls are solid surfaces, and glass or live blur lives only in the files of its option', () => {
  const file = (name) => fs.readFileSync(path.join(root, name), 'utf8');
  const every = fs.readdirSync(root, { recursive: true }).map((name) => name.replace(/\\/g, '/')).filter((name) => /\.(?:js|css|html)$/.test(name) && !/^(?:\.git|node_modules|vendor|tests|locales)\//.test(name));
  assert.ok(every.length > 40 && every.includes('studio/studio.css') && every.includes('landing.css'));
  every.filter((name) => !['glass.js', 'glass.css'].includes(name)).forEach((name) => {
    assert.doesNotMatch(file(name), /backdrop-?filter/i, name);
    if (!['loader.js', 'painel/index.html', 'settings.js'].includes(name)) assert.doesNotMatch(file(name), /liquid.?glass|\blg-[a-z]|\bglass\b|data-glass/i, name);
  });
  assert.doesNotMatch(file('settings.js'), /LiquidGlass|\blg-/);
  assert.doesNotMatch(html, /<(?:script|link)[^>]*(?:vendor\/liquid-glass|glass\.css)/, 'the page never asks for the library by itself');
  assert.match(html, /<script defer src="\.\.\/glass\.js\?v=\d+">/);
  ['id="playBtn"', 'id="backBtn"', 'id="stopBtn"', 'id="forwardBtn"', 'id="presetToast"', 'id="processingOverlay"', 'id="trimBtn"', 'id="downloadBtn"'].forEach((id) => {
    const tag = html.slice(html.lastIndexOf('<', html.indexOf(id)), html.indexOf('>', html.indexOf(id)));
    assert.match(tag, /class="(?:[^"]*\s)?solid(?:\s[^"]*)?"/, `${id} should be a solid control`);
  });
  const ranges = [...html.matchAll(/<input[^>]*type="range"[^>]*>/g)].length;
  assert.equal([...html.matchAll(/<span class="slider[^"]*"><input[^>]*type="range"[^>]*><\/span>/g)].length, ranges, 'every range uses the slider');
  assert.match(script, /setProperty\('--to'/);
  assert.match(script, /if \(!event\.isTrusted\) return;/);
  assert.doesNotMatch(html, /fonts\.googleapis|fontshare/);
});

test('Liquid Glass is off by default, downloads nothing then, and gives way to Performance Mode', async () => {
  const source = fs.readFileSync(path.join(root, 'glass.js'), 'utf8');
  const visit = (saved, lite) => {
    const asked = []; const listeners = [];
    const store = new Map(saved ? [['audio-editor-glass', saved]] : []);
    const window = { AudioEditorDevice: { lite, onChange: (run) => listeners.push(run) }, matchMedia: () => ({}) };
    window.document = { documentElement: {}, currentScript: { src: 'https://site.test/glass.js' }, createElement: () => ({ dataset: {}, remove() {} }), head: { appendChild: (node) => asked.push(node.src || node.href) } };
    const localStorage = { getItem: (key) => store.get(key) || null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) };
    require('node:vm').runInNewContext(source, { window, localStorage, URL, MutationObserver: class {} });
    return { glass: window.AudioEditorGlass, device: window.AudioEditorDevice, asked, store, listeners };
  };
  const first = visit(null, false);
  assert.equal(first.glass.on, false);
  assert.deepEqual(first.asked, []);
  first.glass.set(true);
  assert.equal(first.store.get('audio-editor-glass'), 'on');
  assert.equal(first.asked.length, 3);
  const held = visit('on', true);
  assert.equal(held.glass.on, true);
  assert.deepEqual(held.asked, [], 'Performance Mode holds it');
  held.device.lite = false; held.listeners.forEach((run) => run(false));
  assert.equal(held.asked.length, 3);
  held.glass.set(false);
  assert.ok(!held.store.has('audio-editor-glass'));
  // An installed app keeps the same files, but no other visit saves them.
  const loader = fs.readFileSync(path.join(root, 'loader.js'), 'utf8');
  held.asked.forEach((url) => assert.ok(loader.includes(`'${url.replace('https://site.test/', '')}'`), url));
  assert.match(loader, /const workerFiles = .*\|\^glass\|\^vendor\//);
  assert.match(html, /<select id="glassSelect"><option value="off">/);
  assert.match(fs.readFileSync(path.join(root, 'vendor/liquid-glass-2.0.0/LICENSE'), 'utf8'), /MIT License/);
});

test('preset toast visibility class matches the script', () => {
  assert.match(script, /presetToast'\)\.classList\.add\('show'\)/);
  assert.match(styles, /\.preset-toast\.solid\.show/);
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
  assert.match(html, /<label class="toggle-switch"><input type="checkbox" id="cleanBassToggle"(?![^>]*checked)[^>]*>/);
  assert.match(html, /Turn this on if the audio sounds distorted or clipped/);
  assert.match(script, /CLEAN_BASS_STORAGE_KEY/);
  assert.match(script, /cleanLimiter: state\.cleanBass/);
  assert.match(audioEngine, /createAudioWorkletNode\('editor-limiter'/);
  assert.match(exportEngine, /exportSettings\.cleanLimiter/);
});

test('effect switches are native checkboxes', () => {
  ['eightDToggle', 'highPassToggle', 'lowPassToggle', 'compressorToggle', 'limiterToggle', 'cleanBassToggle'].forEach((id) => {
    assert.match(html, new RegExp(`<label class="toggle-switch"><input type="checkbox" id="${id}" aria-label="[^"]+"`));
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

test('every Google Drive button shows the Drive logo, and the AI shine stops when it should', () => {
  const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
  assert.match(html, /id="driveImportBtn"[^>]*><img class="brand-mark" src="\.\.\/google-drive\.svg/);
  [...read('projects.js').matchAll(/button\('(?:Connect|Save to) Google Drive'.*/g)].forEach(([line]) => assert.match(line, /icon: 'google-drive'/));
  assert.match(read('studio/panels.js'), /button\('Google Drive', \(\) => app\.run\('drive'\), \{ icon: 'google-drive' \}/);
  assert.match(styles, /\.perf-lite [^{]*\[data-lab\]\)::after \{ display: none; \}/);
  assert.match(styles, /prefers-reduced-motion: reduce\) \{\s*:is\(\[data-panel-target="aiPanel"\]/);
});

test('sliders keep their own fill, and their lens is only there while held', () => {
  const glass = fs.readFileSync(path.join(root, 'glass.js'), 'utf8');
  assert.match(script, /input\.type !== 'range' \|\| input\.closest\('\.st-slider'\)\) return;/);
  // The renderer reads the whole page for every frame: it may not stay around.
  assert.equal([...glass.matchAll(/new Lens\(/g)].length, 1);
  assert.equal([...glass.matchAll(/new lib\.SwitchMotion\(/g)].length, 1);
  assert.match(glass, /if \(held\) held\(\);\s*if \(input\) holdSlider/, 'a new press ends the one before it');
  ['lens.remove()', 'motion.remove()', 'control.remove()'].forEach((call) => assert.ok(glass.includes(call), call));
  assert.doesNotMatch(glass, /lib\.glass\(/, 'no lasting glass with the page-reading renderer');
  assert.match(glass, /getContext\('webgl2'\)/);
  assert.ok(fs.existsSync(path.join(root, 'vendor/liquid-glass-0.1.3/LICENSE')));
});

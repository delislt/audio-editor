'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Zip = require('../zip.js');
const Fx = require('../studio/fx.js');
const I18n = require('../i18n.js');
require('../locales/pt-BR.js');
require('../locales/pt-BR.studio.js');
require('../locales/pt-BR.lab.js');
require('../locales/pt-BR.tour.js');

const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const STUDIO = fs.readdirSync(path.join(root, 'studio')).filter((name) => name.endsWith('.js'));

// Every quoted text and template of a file, with ${...} as {0}, {1}...
function texts(source) {
  const found = [];
  let i = 0;
  const scan = (end) => {
    while (i < source.length) {
      const c = source[i];
      if (c === end) return;
      if (c === '/' && source[i + 1] === '/') { while (i < source.length && source[i] !== '\n') i++; continue; }
      if (c === '/' && source[i + 1] === '*') { i = source.indexOf('*/', i) + 2; continue; }
      if (c === "'" || c === '"') {
        let text = ''; i++;
        while (source[i] !== c) { if (source[i] === '\\') i++; text += source[i++]; }
        i++; found.push(text); continue;
      }
      if (c === '`') {
        let text = ''; let slots = 0; i++;
        while (source[i] !== '`') {
          if (source[i] === '$' && source[i + 1] === '{') { i += 2; scan('}'); i++; text += `{${slots++}}`; } else { if (source[i] === '\\') i++; text += source[i++]; }
        }
        i++; found.push(text); continue;
      }
      if (c === '{') { i++; scan('}'); i++; continue; }
      // A regular expression, not a division.
      if (c === '/' && /[(,=:&|!?]\s*$/.test(source.slice(Math.max(0, i - 4), i))) {
        let list = false; i++;
        while (source[i] !== '/' || list) { if (source[i] === '\\') i++; else if (source[i] === '[') list = true; else if (source[i] === ']') list = false; i++; }
      }
      i++;
    }
  };
  scan();
  return found;
}

test('every text of the studio has its own translation', () => {
  const words = new Set(['pt-BR.js', 'pt-BR.studio.js', 'pt-BR.lab.js'].flatMap((name) => [...read(`locales/${name}`).matchAll(/'((?:[^'\\]|\\.)*)': '/g)].map((match) => match[1].replace(/\\'/g, "'"))));
  // Names of keys, file formats and code, not text for people.
  const code = /^(?:[A-Z]$|Shift .*|Arrow\w+|Home|Enter|Escape|Tab|Backspace|Ctrl|FX|LIM|RIFF|WAVE|Okie Dokie.*|QuotaExceededError|Left|Right|Preset|Shift|Google Drive|\{0\}.*|Audio Editor)$/;
  const seen = STUDIO.flatMap((name) => texts(read(`studio/${name}`))).map((text) => text.trim().replace(/\s+/g, ' ')).filter((text) => /^[A-Z][A-Za-z0-9]*[a-z]/.test(text) && !/[<>]/.test(text) && !code.test(text));
  assert.ok(seen.length > 400, `only ${seen.length} texts were found`);
  I18n.useForTests('pt-BR');
  assert.deepEqual([...new Set(seen)].filter((text) => !words.has(text) && I18n.t(text.replace(/\{\d\}/g, '7')) === text.replace(/\{\d\}/g, '7')), []);
  I18n.useForTests('en');
});

['studio', 'lab', 'tour'].forEach((pack) => test(`the ${pack} words keep their placeholders and are not repeated`, () => {
  const entries = [...read(`locales/pt-BR.${pack}.js`).matchAll(/'((?:[^'\\]|\\.)*)': '((?:[^'\\]|\\.)*)'/g)];
  const slots = (text) => (text.match(/\{\d\}/g) || []).sort().join();
  entries.forEach(([, key, value]) => assert.equal(slots(key), slots(value), key));
  const keys = entries.map((entry) => entry[1]);
  assert.deepEqual(keys.filter((key, index) => keys.indexOf(key) !== index), []);
}));

test('Simple Mode does not load the studio, and the loader knows every studio file', () => {
  assert.doesNotMatch(read('painel/index.html'), /studio\/[a-z-]+\.(?:js|css)/);
  const listed = /const STUDIO = \[([^\]]+)\]/.exec(read('loader.js'))[1].match(/[a-z-]+/g);
  // The worker and the worklets are loaded by the file that uses them.
  assert.deepEqual([...listed].sort(), STUDIO.map((name) => name.replace('.js', '')).filter((name) => !['dsp-worker', 'worklets'].includes(name)).sort());
  listed.forEach((name) => assert.ok(fs.existsSync(path.join(root, 'studio', `${name}.js`)), name));
});

test('a ZIP file gives back the same files, and a damaged one is refused', async () => {
  const files = [{ name: 'project.json', blob: new Blob(['{"a":1}']) }, { name: 'audio/01 voz é.wav', blob: new Blob([new Uint8Array([1, 2, 3, 255])]) }];
  const zip = await Zip.create(files);
  const back = await Zip.open(zip);
  assert.deepEqual([...back.keys()], files.map((file) => file.name));
  assert.equal(await back.get('project.json').text(), '{"a":1}');
  assert.deepEqual([...new Uint8Array(await back.get('audio/01 voz é.wav').arrayBuffer())], [1, 2, 3, 255]);
  await assert.rejects(Zip.open(new Blob(['not a zip'])), /damaged/);
  await assert.rejects(Zip.open(zip.slice(0, zip.size - 30)), /damaged/);
});

test('a Simple Mode sound becomes a chain, and speed and pitch stay with the clip', () => {
  assert.deepEqual(Fx.fromEffects({ limiterEnabled: true, limiterThreshold: -1 }).chain, []);
  const sound = Fx.fromEffects({ speed: 0.85, pitch: -2, reverb: 40, bass: 6, stereoWidth: 130, limiterEnabled: true, limiterThreshold: -1 });
  assert.deepEqual(sound.chain.map((fx) => fx.type), ['tone', 'width', 'reverb', 'limiter']);
  assert.equal(sound.speed, 0.85);
  assert.equal(sound.pitch, -2);
  assert.ok(sound.chain.every((fx) => fx.enabled && fx.id));
});

test('effect values are kept inside their range, and late effects are counted', () => {
  const gate = Fx.create('gate', { threshold: -500, attack: 'x' });
  const { controls } = Fx.EFFECTS.gate;
  assert.equal(gate.params.threshold, -80);
  assert.ok(gate.params.attack >= 0.5 && gate.params.attack <= 100);
  assert.ok(controls.threshold);
  const chain = [Fx.create('limiter'), Fx.create('gate'), { ...Fx.create('limiter'), enabled: false }];
  assert.ok(Math.abs(Fx.latency(chain) - 0.007) < 1e-9);
  assert.equal(Fx.tail([Fx.create('gain')]), 0);
  assert.ok(Fx.tail([Fx.create('echo')]) > 0.3);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I18n = require('../i18n.js');
require('../locales/pt-BR.js');
require('../locales/pt-BR.studio.js');
require('../locales/pt-BR.lab.js');
require('../locales/pt-BR.tour.js');
const Models = require('../ai-models.js');

const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const decode = (text) => text.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&middot;/g, '·').replace(/\s+/g, ' ').trim();

// Written the same in both languages: names, units, keys and formats.
const SAME = new Set(['Liquid Glass', 'Dolby Digital (AC-3)', 'Dolby Digital Plus (E-AC-3)', 'English (US)', '@ar.fidelis', 'Google Drive', 'Google Drive - Audio Editor', 'Shift', 'Audio Editor', 'v3.0', 'WAV', 'MP3', 'FLAC', 'M4A', 'M4A/AAC', 'MP4', 'RMS', 'Presets', 'Original', 'Normal', 'FX', 'Tags', 'Reverb', 'Mono', 'Fade In', 'Fade Out', 'Solo', 'Piano', 'Karaoke', 'Compressor', 'Experimental', 'Download', 'Instrumental', 'Slowed', 'Bitrate', 'Q', 'dB', 'Podcast', 'Nightcore', 'Slowcore', 'Lo-Fi', 'Vaporwave', 'Hyperpop', '8D', 'Tutorial', 'Vertical 9:16', '-14 LUFS (Spotify, YouTube)', '-16 LUFS (Apple Music, podcasts)']);
const NEUTRAL = /^(?:[^A-Za-z]*(?:dB|k?Hz|[KM]B|st|x|s|kbps|BPM|cents|%)?[^A-Za-z]*|J \/ L|Ctrl.*|\d+-bit|A# minor)$/;

// Terms Brazilian producers use in English (Pitch, Pan, Mute...) are written out in the dictionary as they are.
const WRITTEN = new Set(['', '.studio', '.lab', '.tour'].flatMap((pack) => [...read(`locales/pt-BR${pack}.js`).matchAll(/'((?:[^'\\]|\\.)*)': '/g)].map((match) => match[1].replace(/\\'/g, "'"))));

function missing(texts) {
  I18n.useForTests('pt-BR');
  return [...new Set(texts.map(decode))].filter((text) => text && !WRITTEN.has(text) && !SAME.has(text) && !NEUTRAL.test(text) && I18n.t(text) === text);
}

test('every text on both pages has a translation', () => {
  ['painel/index.html', 'index.html', 'privacy/index.html', 'google/index.html'].forEach((name) => {
    const html = read(name).replace(/<!--[\s\S]*?-->|<(script|style|svg)[\s\S]*?<\/\1>/g, '');
    const texts = [...html.matchAll(/>([^<]+)</g)].map((match) => match[1]);
    const attributes = [...html.matchAll(/\s(?:aria-label|title|placeholder|alt|data-note)="([^"]+)"/g)].map((match) => match[1]);
    const description = html.match(/name="description" content="([^"]+)"/)[1];
    assert.deepEqual(missing([...texts.filter((text) => /[A-Za-z]/.test(text)), ...attributes, description]), [], name);
  });
});

test('every message, label and error in the code has a translation', () => {
  const files = ['script.js', 'settings.js', 'ai-tools.js', 'ai-lab.js', 'studio/lab.js', 'ai-worker.js', 'audio-editor-core.js', 'audio-engine.js', 'export-engine.js', 'loader.js', 'landing.js', 'encode-worker.js', 'tour.js', 'zip.js', 'project-file.js', 'drive.js', 'projects.js', 'ai-text.js', 'media-import.js', 'tour-modules.js'];
  const calls = /(?:showMessage|setProcessing|setProgress|performEdit|performHeavyEdit|setSaveStatus|report|morphText|host\.message|host\.edit|currentSnapshot|friendlyError|withTimeout|row|new Error)\(|(?:textContent|innerHTML|title|text|confirm|cancel|label|description|name|message|detail)(?: =|:) |setAttribute\('aria-label',|\? |: |\|\| |return /;
  const ignore = /^(?:[a-z]|[A-Z]{2,}\b|Unknown library|IndexedDB|The (?:saved project is open|project could not)|A part of the saved|There is not enough space on this device\.$|Stopped\.|AI tools|Settings$|Effects$|Preset link|Escape|Enter$|Home$|End$|Arrow|Space$|Delete$|Backspace|Tab$|Audio Editor$|Fast$|Escape$|Okie Dokie|On now\$|Running on the (?:graphics card|processor)$|Shared preset$|Bearer )/;
  const found = [];
  files.forEach((name) => {
    read(name).split('\n').forEach((line) => {
      if (/^\s*(?:\/\/|\*)/.test(line) || !calls.test(line)) return;
      const code = line.replace(/\/\/ .*$/, '');
      for (const match of code.matchAll(/'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
        let text = (match[1] !== undefined ? match[1] : match[2]).replace(/\\'/g, "'");
        if (/<[a-z]/.test(text) || !/^[A-Z][a-z]+(?:[ .,:'].*|\.{3}|)$/.test(text) || !/ |\.\.\.$/.test(text)) continue;
        // Optional tails are written as their own key.
        text = text.replace(/\$\{(?:slow|loudnessNote|lighter \?[^}]*\}[^}]*\}[^}]*|reason \?[^}]*\}[^}]*)\}/g, '').replace(/\$\{[^}]*\}/g, '7');
        if (!ignore.test(text)) found.push(text);
      }
    });
  });
  assert.ok(found.length > 150, `only ${found.length} texts were found`);
  assert.deepEqual(missing(found), []);
});

test('sentences about the models have their own translation, not a piece of one', () => {
  const words = read('locales/pt-BR.js');
  const own = (text) => words.includes(`'${text.replace(/'/g, "\\'")}':`);
  const sentences = Object.values(Models.MODELS).flatMap((model) => [model.quality, model.speed, model.hardware, model.strengths, model.limits]);
  const titles = [...read('ai-tools.js').matchAll(/'(AI model for [^']+)'/g)].map((match) => match[1]);
  assert.ok(titles.length >= 7);
  assert.deepEqual([...new Set([...sentences, ...titles])].filter((text) => !own(text)), []);
});

test('model descriptions and preset names are translated', () => {
  const models = Object.values(Models.MODELS).flatMap((model) => [model.level, model.ram, model.vram, model.quality, model.speed, model.hardware, model.strengths, model.limits]);
  const presets = [...read('script.js').matchAll(/factoryPreset\(\{ label: '([^']+)'.*?description: '([^']+)'/g)].flatMap((match) => [match[1], match[2]]);
  assert.equal(presets.length, 50);
  assert.deepEqual(missing([...models, ...presets]), []);
});

test('patterns keep numbers and names, and translate the parts they know', () => {
  I18n.useForTests('pt-BR');
  assert.equal(I18n.t('song (1).mp3 is ready.'), 'song (1).mp3 está pronto.');
  assert.equal(I18n.t('Reverse applied.'), 'Edição aplicada: Inverter.');
  assert.equal(I18n.t('Export failed: There is no audio to export.'), 'Não foi possível exportar: Não há áudio para exportar.');
  assert.equal(I18n.t('Splitting the song, about 3 minutes left. No graphics acceleration here, so this is slow.'), 'Separando a música, faltam cerca de 3 minutos. Sem placa de vídeo, demora mais.');
  assert.equal(I18n.t('mix.mp3 exported successfully. Loudness -14 LUFS (was -9.8).'), 'mix.mp3 foi exportado. Loudness em -14 LUFS (antes: -9.8).');
  assert.equal(I18n.t(', edited with the studio\'s presets'), ', editada com os presets do estúdio');
  assert.equal(I18n.t('  Undo '), '  Desfazer ');
  assert.equal(I18n.t('-12.3 dB'), '-12.3 dB');
  assert.equal(I18n.t('My holiday song'), 'My holiday song');
  I18n.useForTests('en');
  assert.equal(I18n.t('Undo'), 'Undo');
});

test('the first visit follows the browser language', () => {
  assert.equal(I18n.detect(['pt-BR', 'pt', 'en-US']), 'pt-BR');
  assert.equal(I18n.detect(['pt-PT']), 'pt-BR');
  assert.equal(I18n.detect(['en-GB', 'pt-BR']), 'en');
  assert.equal(I18n.detect(['fr-FR', 'pt-BR']), 'pt-BR');
  assert.equal(I18n.detect(['ja']), 'en');
  I18n.LANGUAGES.forEach(({ flag }) => assert.ok(fs.existsSync(path.join(root, 'flags', `${flag}.svg`))));
});

test('Dashboard in English, Painel in Portuguese, and the address stays the same', () => {
  const html = read('painel/index.html');
  assert.match(html, /<title>Dashboard - Audio Editor<\/title>/);
  assert.doesNotMatch(html.replace(/\/painel\//g, ''), /Painel/);
  I18n.useForTests('pt-BR');
  assert.equal(I18n.t('Dashboard - Audio Editor'), 'Painel - Audio Editor');
  assert.match(html, /<select id="languageSelect" data-language-select/);
  assert.match(read('index.html'), /data-language-toggle/);
  assert.deepEqual(I18n.LANGUAGES.map(({ code }) => code), ['en', 'pt-BR']);
  I18n.LANGUAGES.slice(1).forEach(({ code }) => assert.ok(fs.existsSync(path.join(root, 'locales', `${code}.js`))));
});

test('placeholders match on both sides of every translation', () => {
  const entries = [...read('locales/pt-BR.js').matchAll(/'((?:[^'\\]|\\.)*)': '((?:[^'\\]|\\.)*)'/g)];
  assert.ok(entries.length > 400);
  const slots = (text) => (text.match(/\{\d\}/g) || []).sort().join();
  entries.forEach(([, key, value]) => assert.equal(slots(key), slots(value), key));
  const keys = entries.map((entry) => entry[1]);
  assert.deepEqual(keys.filter((key, index) => keys.indexOf(key) !== index), [], 'repeated keys');
});

test('the Portuguese keeps one word for each thing', () => {
  const values = ['', '.studio', '.lab', '.tour'].flatMap((pack) => [...read(`locales/pt-BR${pack}.js`).matchAll(/'(?:[^'\\]|\\.)*': '((?:[^'\\]|\\.)*)'/g)].map((match) => match[1]));
  const avoid = /aparelho|linha do tempo|limitador|não deu para|tente de novo|estourando|Modo (?:simples|estúdio|desempenho)|\bganho\b/i;
  assert.deepEqual(values.filter((text) => avoid.test(text.replace(/Modo (?:Simples|Estúdio|Desempenho)/g, ''))), []);
});

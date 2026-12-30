'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const landing = read('index.html');
const studio = read('painel/index.html');
const script = read('script.js');

function localFiles(html, base) {
  return [...html.matchAll(/(?:src|href)="(?!https?:|#|data:)([^"#?]+)/g)].map((match) => path.join(root, base, match[1]));
}

test('landing page and studio only reference files that exist', () => {
  [...localFiles(landing, '.'), ...localFiles(studio, 'painel')].forEach((file) => assert.ok(fs.existsSync(file), `${file} is missing`));
});

test('every way in leads to /painel/ and the old hero is gone', () => {
  assert.ok([...landing.matchAll(/href="painel\/"/g)].length >= 3);
  assert.match(landing, /location\.replace\('painel\/' \+ location\.hash\)/, 'old shared preset links must keep working');
  assert.doesNotMatch(studio, /class="hero"|unforgettable/);
  assert.equal(JSON.parse(read('site.webmanifest')).start_url, './painel/');
});

test('the preset wall lists every factory preset with its real name and colours', () => {
  const block = script.match(/const FACTORY_PRESETS = \{([\s\S]*?)^  \};/m)[1];
  const presets = [...block.matchAll(/^    '?([a-z0-9]+)'?: factoryPreset\(\{ label: '([^']+)'.*?colors: \['([^']+)', '([^']+)'\]/gm)];
  assert.equal(presets.length, 25);
  presets.forEach(([, key, label, a, b]) => assert.ok(landing.includes(`<a href="painel/#use=${key}" data-colors="${a},${b}"`) && landing.includes(`>${label}</a>`), `${label} is out of date on the landing page`));
  assert.match(script, /use=\(\[a-z0-9\]\+\)/);
});

test('demo clips exist for every tab and ids are unique', () => {
  const keys = [...landing.matchAll(/data-key="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(keys.length, 5);
  keys.forEach((key) => { assert.ok(fs.existsSync(path.join(root, 'demo', `${key}.mp3`))); assert.ok(read('landing.js').includes(`'${key}': {`)); });
  assert.match(landing, /<footer>[\s\S]*soundcloud\.com\/scandinavianz[\s\S]*<\/footer>/, 'the demo music must stay credited');
  const ids = [...landing.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test('the landing page always shows the full look', () => {
  assert.doesNotMatch(landing, /device\.js|data-manual/);
  assert.doesNotMatch(read('landing.css'), /perf-lite/);
});

test('landing motion respects Reduce Motion', () => {
  assert.match(read('landing.css'), /prefers-reduced-motion: reduce/);
});

test('both pages share one saved theme and the landing offers the toggle', () => {
  assert.match(landing, /<script src="theme\.js\?v=\d+"><\/script>[\s\S]*landing\.css/);
  assert.match(studio, /<script src="\.\.\/theme\.js\?v=\d+"><\/script>[\s\S]*styles\.css/);
  [landing, studio].forEach((html) => assert.equal([...html.matchAll(/data-theme-toggle/g)].length, 1));
  assert.match(read('landing.css'), /\[data-theme="light"\] \{[\s\S]*?--bg: #e7e9ee/);
});

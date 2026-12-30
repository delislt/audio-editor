'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const sources = ['.', 'studio', 'locales', 'painel', 'privacy', 'google'].flatMap((folder) => fs.readdirSync(path.join(root, folder)).filter((name) => /\.(?:js|html|css)$/.test(name)).map((name) => path.posix.join(folder, name)));

test('every file is asked for with one single version', () => {
  const studioVersion = /STUDIO_VERSION = '([^']+)'/.exec(read('loader.js'))[1];
  const versions = {};
  const add = (name, version, where) => { const file = path.posix.basename(name); versions[file] = versions[file] || {}; (versions[file][version] = versions[file][version] || []).push(where); };
  sources.forEach((name) => [...read(name).matchAll(/([\w./-]+\.(?:js|css|svg|png|webmanifest))\?v=([\w-]+)/g)].forEach(([, file, version]) => add(file, version, name)));
  [...read('i18n.js').matchAll(/locales\/\$\{code\}(\.\$\{name\})?\.js\?v=(\w+)/g)].forEach(([, pack, version]) => add(pack ? 'pt-BR.studio.js' : 'pt-BR.js', version, 'i18n.js'));
  [...read('loader.js').match(/const STUDIO = \[([^\]]+)\]/)[1].matchAll(/'([a-z]+)'/g)].forEach(([, name]) => { if (name !== 'icons') add(`${name}.js`, studioVersion, 'loader.js'); });
  assert.deepEqual(Object.entries(versions).filter(([, found]) => Object.keys(found).length > 1), []);
});

function worker(files, online) {
  const store = new Map();
  const cache = {
    match: async (key) => store.get(key.url || key), put: async (key, value) => { store.set(key.url || key, value); },
    keys: async () => [...store.keys()].map((url) => ({ url })), delete: async (key) => store.delete(key.url || key),
  };
  const listeners = {};
  const self = { registration: { scope: 'https://site.test/app/' }, addEventListener: (name, run) => { listeners[name] = run; }, skipWaiting() {}, clients: { claim: async () => {} } };
  const asked = [];
  const fetch = async (request) => { const url = (request.url || request).split('#')[0]; asked.push(url); if (!online.on || !files[url]) throw new TypeError('offline'); return { ok: true, type: 'basic', body: files[url], clone() { return this; } }; };
  vm.runInNewContext(read('sw.js'), { self, caches: { open: async () => cache, keys: async () => [], match: cache.match }, fetch, URL, Promise });
  const ask = async (url, mode, headers) => { let answer; const waits = []; listeners.fetch({ request: { url, method: 'GET', mode: mode || 'no-cors', headers: new Map(Object.entries(headers || {})) }, respondWith: (value) => { answer = value; }, waitUntil: (value) => waits.push(value) }); const result = answer && await answer; await Promise.all(waits); return result && result.body; };
  return { ask, store, asked, listeners };
}

test('pages come from the network first, versioned files from the saved copy, and the rest is left alone', async () => {
  const online = { on: true };
  const files = { 'https://site.test/app/painel/': 'page 1', 'https://site.test/app/script.js?v=1': 'one', 'https://site.test/app/script.js?v=2': 'two', 'https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js': 'tone' };
  const { ask, asked, store } = worker(files, online);
  assert.equal(await ask('https://site.test/app/painel/', 'navigate'), 'page 1');
  files['https://site.test/app/painel/'] = 'page 2';
  assert.equal(await ask('https://site.test/app/painel/#mode=studio', 'navigate'), 'page 2');
  await ask('https://site.test/app/script.js?v=1'); await ask('https://site.test/app/script.js?v=1');
  assert.equal(asked.filter((url) => url.endsWith('script.js?v=1')).length, 1, 'a saved version is not downloaded again');
  await ask('https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js');
  assert.equal(await ask('https://site.test/app/demo/normal.mp3?v=2'), undefined);
  assert.equal(await ask('https://site.test/app/README.md'), undefined);
  assert.equal(await ask('https://huggingface.co/model/resolve/main/model.onnx'), undefined);
  assert.equal(await ask('https://cdn.jsdelivr.net/npm/pack@1.0.0/model.tar.gz'), undefined);
  online.on = false;
  assert.ok(await ask('https://site.test/app/painel/', 'navigate'));
  assert.equal(await ask('https://site.test/app/script.js?v=1'), 'one');
  assert.equal(await ask('https://cdnjs.cloudflare.com/ajax/libs/tone/14.8.49/Tone.js'), 'tone');
  online.on = true;
  assert.equal(await ask('https://site.test/app/script.js?v=2'), 'two');
  assert.ok(!store.has('https://site.test/app/script.js?v=1'), 'the old version is dropped');
});

test('the files listed for an installed app exist', () => {
  const list = /const INSIDE = \[([^\]]+)\]/.exec(read('loader.js'))[1].match(/[\w./-]+(?=\?v=)/g);
  assert.ok(list.length >= 6);
  list.forEach((name) => assert.ok(fs.existsSync(path.join(root, name)), name));
  assert.match(read('painel/index.html'), /<script defer src="\.\.\/offline\.js\?v=\d+">/);
});

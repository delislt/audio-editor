'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../zip.js');
const ProjectFile = require('../project-file.js');
const Drive = require('../drive.js');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

// A small Google: sign-in, file list and resumable uploads that can break.
function fakeGoogle({ breaks = [], full = false } = {}) {
  const files = new Map(); const sessions = new Map(); const log = []; const prompts = [];
  let time = 0; let next = 1; let answer = null;
  const reply = (status, body, headers) => ({ ok: status < 300, status, headers: new Map(Object.entries(headers || {})), json: async () => body, blob: async () => body, body: null });
  const show = (file) => ({ id: file.id, name: file.name, mimeType: file.mimeType, size: String(file.blob.size), modifiedTime: new Date(file.at).toISOString(), md5Checksum: `${file.at}`, trashed: Boolean(file.trashed), appProperties: file.appProperties });
  const finish = async (session) => { const file = files.get(session.id) || { id: session.id }; Object.assign(file, session.meta, { blob: new Blob(session.parts), at: 1000 * next++ }); files.set(file.id, file); return { status: 200, range: null, text: JSON.stringify(show(file)) }; };
  const options = {
    clientId: 'test', now: () => time, wait: async () => {},
    google: () => ({ hasGrantedAllScopes: (value) => value.scope === Drive.SCOPE, initTokenClient: (config) => ({ requestAccessToken() { prompts.push(config); if (answer && answer.type) config.error_callback(answer); else config.callback(answer || { access_token: 'key', expires_in: 3600, scope: Drive.SCOPE }); } }) }),
    fetch: async (address, init) => {
      const url = new URL(address); const method = (init && init.method) || 'GET'; log.push(`${method} ${url.pathname}`);
      if (init.headers.Authorization !== 'Bearer key') return reply(401, {});
      if (url.pathname === '/drive/v3/about') return reply(200, { user: { emailAddress: 'a@b.c' } });
      const id = (/files\/([^/?]+)$/.exec(url.pathname) || [])[1];
      if (url.pathname.startsWith('/upload')) {
        if (full) return reply(403, { error: { errors: [{ reason: 'storageQuotaExceeded' }] } });
        const key = `https://up/${next++}`; sessions.set(key, { id: id || `f${next++}`, meta: JSON.parse(init.body), parts: [], got: 0, total: Number(init.headers['X-Upload-Content-Length']) });
        return reply(200, {}, { Location: key });
      }
      if (!id) return reply(200, { files: [...files.values()].filter((file) => !file.trashed).map(show) });
      if (!files.has(id)) return reply(404, { error: { errors: [{ reason: 'notFound' }] } });
      if (method === 'PATCH') { Object.assign(files.get(id), JSON.parse(init.body)); return reply(200, show(files.get(id))); }
      return reply(200, url.searchParams.get('alt') === 'media' ? files.get(id).blob : show(files.get(id)));
    },
    send: async (address, { headers, body, signal }) => {
      if (signal && signal.aborted) throw Object.assign(new Error('Cancelled.'), { cancelled: true });
      const session = sessions.get(address); const range = headers['Content-Range'] || `bytes 0-${session.total - 1}/${session.total}`;
      log.push(`PUT ${range}`);
      const held = () => ({ status: 308, range: session.got ? `bytes=0-${session.got - 1}` : null, text: '' });
      if (range.startsWith('bytes */')) return session.got === session.total ? finish(session) : held();
      assert.equal(Number(/bytes (\d+)-/.exec(range)[1]), session.got, 'goes on from the byte Google asked for');
      const broken = breaks.shift();
      if (broken !== undefined) { const part = body.slice(0, broken.keeps); session.parts.push(part); session.got += part.size; if (broken.status) return { status: broken.status, range: null, text: '{}' }; throw new Error('network'); }
      session.parts.push(body); session.got += body.size; return finish(session);
    },
  };
  return { options, files, log, prompts, set time(value) { time = value; }, set answer(value) { answer = value; } };
}
const bytes = (length) => new Blob([Uint8Array.from({ length }, (_, i) => i * 7 & 255)]);

test('asks only for the files this site created, and knows when it was refused', async () => {
  const google = fakeGoogle(); const drive = Drive.create(google.options);
  assert.equal(Drive.SCOPE, 'https://www.googleapis.com/auth/drive.file');
  await assert.rejects(drive.list(), { code: 'signin' });
  await drive.connect(); assert.ok(drive.connected()); assert.equal(google.prompts[0].scope, Drive.SCOPE);
  assert.equal(await drive.who(), 'a@b.c');
  google.time = 3600 * 1000; assert.equal(drive.connected(), false, 'the access ends after an hour');
  google.answer = { access_token: 'key', scope: '' }; await assert.rejects(drive.connect(), { code: 'denied' });
  google.answer = { error: 'access_denied' }; await assert.rejects(drive.connect(), { code: 'denied' });
  google.answer = { type: 'popup_closed' }; await assert.rejects(drive.connect(), { cancelled: true });
  google.answer = { type: 'popup_failed_to_open' }; await assert.rejects(drive.connect(), { code: 'popup' });
  drive.disconnect(); google.answer = null; await drive.connect(); assert.equal(google.prompts.at(-1).prompt, 'select_account');
});

test('saves, lists, opens, updates, renames and bins', async () => {
  const google = fakeGoogle(); const drive = Drive.create(google.options); await drive.connect();
  const first = await drive.save({ name: 'Song', mode: 'simple', blob: bytes(5000) });
  assert.deepEqual([first.name, first.mode, first.size], ['Song', 'simple', 5000]);
  assert.equal(google.files.get(first.id).name, 'Song.aepj');
  const second = await drive.save({ id: first.id, name: '', mode: 'simple', blob: bytes(6000) });
  assert.equal(second.id, first.id); assert.notEqual(second.mark, first.mark); assert.equal(google.files.size, 1);
  assert.deepEqual(Buffer.from(await (await drive.open(first.id, {})).arrayBuffer()), Buffer.from(await bytes(6000).arrayBuffer()));
  assert.equal((await drive.rename(first.id, 'Other')).name, 'Other');
  assert.equal((await drive.list()).length, 1);
  await drive.bin(first.id); assert.equal((await drive.list()).length, 0);
  assert.equal(await drive.look(first.id), null, 'a file in the bin counts as gone'); assert.equal(await drive.look('nothing'), null);
});

test('an exported file goes to Drive with its own name, and is not taken for a project', async () => {
  const google = fakeGoogle(); const drive = Drive.create(google.options); await drive.connect();
  const file = await drive.save({ name: 'mix final.mp3', blob: new Blob([await bytes(700).arrayBuffer()], { type: 'audio/mpeg' }) });
  const kept = google.files.get(file.id); assert.equal(kept.name, 'mix final.mp3'); assert.equal(kept.mimeType, 'audio/mpeg'); assert.ok(!kept.appProperties);
});

test('a chosen file is found with its whole name, or the person is told', async () => {
  const google = fakeGoogle(); const drive = Drive.create(google.options); await drive.connect();
  const { id } = await drive.save({ name: 'aula.mkv', blob: new Blob(['abc'], { type: 'video/x-matroska' }) });
  assert.deepEqual(await drive.info(id), { id, name: 'aula.mkv', size: 3, type: 'video/x-matroska' });
  await assert.rejects(drive.info('other'), /did not give access/);
  const page = read('google/index.html'); assert.match(page, /history\.replaceState/); assert.doesNotMatch(page, /get\('code'\)/, 'the code from Google is never used');
});

test('an upload that breaks goes on from where it stopped', async () => {
  const google = fakeGoogle({ breaks: [{ keeps: 1000 }, { keeps: 0, status: 503 }, { keeps: 2500 }] }); const drive = Drive.create(google.options); await drive.connect();
  const file = await drive.save({ name: 'Song', mode: 'studio', blob: bytes(9000) });
  assert.deepEqual(Buffer.from(await google.files.get(file.id).blob.arrayBuffer()), Buffer.from(await bytes(9000).arrayBuffer()));
  assert.ok(google.log.includes('PUT bytes 3500-8999/9000'));
});

test('gives up on a dead connection, a full Drive and a cancelled upload', async () => {
  const dead = fakeGoogle({ breaks: Array.from({ length: 50 }, () => ({ keeps: 0 })) }); const one = Drive.create(dead.options); await one.connect();
  await assert.rejects(one.save({ name: 'a', mode: 'simple', blob: bytes(100) }), { code: 'offline' }); assert.equal(dead.files.size, 0);
  const full = Drive.create(fakeGoogle({ full: true }).options); await full.connect();
  await assert.rejects(full.save({ name: 'a', mode: 'simple', blob: bytes(100) }), { code: 'full' });
  const stop = new AbortController(); const two = Drive.create(fakeGoogle().options); await two.connect(); stop.abort();
  await assert.rejects(two.save({ name: 'a', mode: 'simple', blob: bytes(100) }, { signal: stop.signal }), { cancelled: true });
});

test('a project of Simple Mode comes back exactly', async () => {
  const file = new File([bytes(3000)], 'canção.mp3', { type: 'audio/mpeg' });
  const channels = [Float32Array.from({ length: 2000 }, (_, i) => Math.sin(i) * 1.3), Float32Array.from({ length: 2000 }, (_, i) => Math.cos(i) / 3)];
  const record = { id: 'x', name: file.name, type: file.type, effects: { reverb: 20 }, colors: ['#112233', '#445566'], metadata: { title: 'A', cover: { data: Uint8Array.of(1, 2, 3), mimeType: 'image/png' } }, transcript: { words: [] } };
  const blob = await ProjectFile.pack(record, file, { sampleRate: 44100, channels });
  assert.equal(await ProjectFile.kindOf(blob), 'simple');
  const back = await ProjectFile.unpack(blob);
  assert.equal(back.file.name, 'canção.mp3'); assert.deepEqual(Buffer.from(await back.file.arrayBuffer()), Buffer.from(await file.arrayBuffer()));
  assert.deepEqual(back.saved.data, { sampleRate: 44100, channels }); assert.deepEqual(back.saved.effects, { reverb: 20 }); assert.deepEqual(back.saved.colors, record.colors);
  assert.deepEqual(back.saved.metadata, record.metadata);
  const whole = await ProjectFile.unpack(await ProjectFile.pack({ ...record, colors: ['red;}', 'x'] }, file, null)); assert.equal(whole.saved.data, null); assert.equal(whole.saved.colors, null);
  await assert.rejects(ProjectFile.unpack(blob.slice(0, blob.size - 40)), /damaged/); await assert.rejects(ProjectFile.kindOf(new Blob(['x'])), /damaged/);
});

test('Simple Mode reaches Drive without the studio, and no secret is in the code', () => {
  const list = /const PROJECTS = \[([^\]]+)\]/.exec(read('loader.js'))[1]; assert.doesNotMatch(list, /studio/);
  assert.match(/GOOGLE_CLIENT_ID = '([^']*)'/.exec(read('loader.js'))[1], /^$|^[\w-]+\.apps\.googleusercontent\.com$/);
  ['loader.js', 'drive.js', 'projects.js'].forEach((name) => assert.doesNotMatch(read(name), /GOCSPX/));
  assert.doesNotMatch(read('painel/index.html'), /accounts\.google/, 'Google is only called from the window');
});

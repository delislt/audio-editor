'use strict';

// Project files (.aepj). The studio writes its own in studio/store.js, with a
// project.json inside; the ones of Simple Mode are made and read here, with a
// simple.json: the original file, the settings, and the edited audio only when
// it differs from the original. No DOM; tested in Node.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorProjectFile = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  const VERSION = 1;
  const FRAMES = 1 << 20;
  const COVERS = ['image/jpeg', 'image/png', 'image/webp'];
  const damaged = () => new Error('This project file is damaged or incomplete.');
  const Zip = () => root.StudioZip;

  // record: what the automatic saving keeps. data: { sampleRate, channels } of
  // the edited audio, or null when the original was not cut or changed.
  async function pack(record, file, data) {
    const { cover, ...metadata } = record.metadata || {};
    const description = { app: 'audio-editor', version: VERSION, ...record, edited: null, metadata };
    const files = [];
    const known = /\.([a-z0-9]{2,4})$/i.exec(file.name || '');
    description.original = `audio/original.${known ? known[1].toLowerCase() : 'bin'}`;
    files.push({ name: description.original, blob: file });
    if (cover && cover.data) { description.cover = { file: 'cover', type: cover.mimeType }; files.push({ name: 'cover', blob: new Blob([cover.data]) }); }
    if (data) {
      description.edited = { sampleRate: data.sampleRate, length: data.channels[0].length, channels: data.channels.map((_, index) => `audio/edited-${index + 1}.f32`) };
      data.channels.forEach((channel, index) => {
        // Small pieces, so the browser can move them out of memory.
        const parts = [];
        for (let at = 0; at < channel.length; at += FRAMES) parts.push(new Blob([channel.subarray(at, at + FRAMES)]));
        files.push({ name: description.edited.channels[index], blob: new Blob(parts) });
      });
    }
    return Zip().create([{ name: 'simple.json', blob: new Blob([JSON.stringify(description)], { type: 'application/json' }) }, ...files], 'application/octet-stream');
  }

  // Which environment a project file belongs to.
  async function kindOf(blob) {
    const files = await Zip().open(blob);
    if (files.has('simple.json')) return 'simple';
    if (files.has('project.json')) return 'studio';
    throw new Error('This file is not an Audio Editor project.');
  }

  async function unpack(blob) {
    const files = await Zip().open(blob);
    const description = files.get('simple.json');
    if (!description) throw new Error('This file is not an Audio Editor project.');
    let record;
    try { record = JSON.parse(await description.text()); } catch (error) { throw damaged(); }
    if (!record || typeof record !== 'object') throw damaged();
    if (Number(record.version) > VERSION) throw new Error('This project was made with a newer version of Audio Editor. Reload the page and try again.');
    const original = files.get(record.original);
    if (!original) throw damaged();
    const { edited, cover } = record;
    let data = null;
    if (edited) {
      const { length, sampleRate, channels } = edited;
      if (!Number.isInteger(length) || length < 1 || !(sampleRate >= 3000 && sampleRate <= 768000) || !Array.isArray(channels) || channels.length < 1 || channels.length > 8) throw damaged();
      data = { sampleRate, channels: [] };
      for (const name of channels) {
        const part = files.get(name);
        if (!part || part.size !== length * 4) throw damaged();
        data.channels.push(new Float32Array(await part.arrayBuffer()));
      }
    }
    const metadata = { ...(record.metadata || {}) };
    delete metadata.cover;
    if (cover && COVERS.includes(cover.type) && files.get(cover.file)) metadata.cover = { data: new Uint8Array(await files.get(cover.file).arrayBuffer()), mimeType: cover.type };
    const name = String(record.name || 'audio').slice(0, 300);
    const type = /^audio\/[\w.+-]+$/.test(record.type || '') ? record.type : '';
    const colors = Array.isArray(record.colors) && record.colors.length === 2 && record.colors.every((color) => /^#[0-9a-f]{6}$/i.test(color)) ? record.colors : null;
    return {
      file: new File([original], name, { type }),
      saved: { ...record, name, type, metadata, colors, edited: null, imported: true, data },
    };
  }

  return { pack, unpack, kindOf };
});

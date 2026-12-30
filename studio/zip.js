'use strict';

// A small ZIP writer and reader, for .aepj projects and for exporting several
// files at once. Files are stored as they are (audio does not get smaller), so
// parts of the ZIP point to the original data instead of copying it.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.StudioZip = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  const TABLE = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const PIECE = 8 * 1024 * 1024;
  const LIMIT = 0xfffffffe;

  function crcUpdate(crc, bytes) {
    let c = crc;
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return c;
  }

  async function crcOf(blob) {
    let crc = 0xffffffff;
    for (let at = 0; at < blob.size; at += PIECE) crc = crcUpdate(crc, new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer()));
    return (crc ^ 0xffffffff) >>> 0;
  }

  function header(signature, fields) {
    const size = fields.reduce((total, [bytes]) => total + bytes, 4);
    const view = new DataView(new ArrayBuffer(size));
    view.setUint32(0, signature, true);
    let at = 4;
    fields.forEach(([bytes, value]) => { if (bytes === 4) view.setUint32(at, value, true); else view.setUint16(at, value, true); at += bytes; });
    return new Uint8Array(view.buffer);
  }

  // files: [{ name, blob }]
  async function create(files, type) {
    const now = new Date();
    const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1;
    const date = Math.max(0, now.getFullYear() - 1980) << 9 | now.getMonth() + 1 << 5 | now.getDate();
    const parts = [];
    const directory = [];
    let offset = 0;
    for (const { name, blob } of files) {
      const label = new TextEncoder().encode(name);
      const crc = await crcOf(blob);
      const common = [[2, 0x0800], [2, 0], [2, time], [2, date], [4, crc], [4, blob.size], [4, blob.size], [2, label.length], [2, 0]];
      const local = header(0x04034b50, [[2, 20], ...common]);
      parts.push(local, label, blob);
      directory.push(header(0x02014b50, [[2, 20], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), label);
      offset += local.length + label.length + blob.size;
      if (offset > LIMIT) throw new Error('This is too large for one file (over 4 GB).');
    }
    const size = directory.reduce((total, part) => total + part.length, 0);
    const end = header(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]]);
    return new root.Blob([...parts, ...directory, end], { type: type || 'application/zip' });
  }

  // Resolves to Map(name -> Blob). Data stays in the original file until used.
  async function open(blob) {
    const damaged = () => new Error('This file is damaged or is not an Audio Editor project.');
    const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer());
    let end = tail.byteLength - 22;
    while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw damaged();
    const count = tail.getUint16(end + 10, true);
    const size = tail.getUint32(end + 12, true);
    const start = tail.getUint32(end + 16, true);
    if (start + size > blob.size) throw damaged();
    const list = new DataView(await blob.slice(start, start + size).arrayBuffer());
    const files = new Map();
    let at = 0;
    for (let i = 0; i < count; i++) {
      if (at + 46 > list.byteLength || list.getUint32(at, true) !== 0x02014b50) throw damaged();
      const method = list.getUint16(at + 10, true);
      const packed = list.getUint32(at + 20, true);
      const nameSize = list.getUint16(at + 28, true);
      const skip = list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
      const position = list.getUint32(at + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameSize));
      const local = new DataView(await blob.slice(position, position + 30).arrayBuffer());
      if (local.byteLength < 30 || local.getUint32(0, true) !== 0x04034b50) throw damaged();
      const from = position + 30 + local.getUint16(26, true) + local.getUint16(28, true);
      let data = blob.slice(from, from + packed);
      if (data.size !== packed) throw damaged();
      // Somebody may have zipped the project again with a normal tool.
      if (method === 8) data = await new root.Response(data.stream().pipeThrough(new root.DecompressionStream('deflate-raw'))).blob();
      else if (method !== 0) throw damaged();
      files.set(name, data);
      at += 46 + nameSize + skip;
    }
    return files;
  }

  return { create, open, crcOf };
});

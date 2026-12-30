'use strict';

// Projects in the Google Drive of the person, with no server in between: the
// browser talks to Google. The only permission asked for is `drive.file`, which
// shows this site nothing but the files it created. The access token stays in
// memory and lasts about an hour. No DOM; tested in Node with a fake Drive.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AudioEditorDrive = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com/drive/v3';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const FIELDS = 'id,name,size,modifiedTime,md5Checksum,trashed,appProperties';
  const ENDING = '.aepj';
  const RETRIES = 5;

  const failure = (code, message) => Object.assign(new Error(message), { code });
  const cancelled = () => Object.assign(new Error('Cancelled.'), { cancelled: true });
  const signedOut = () => failure('signin', 'Your Google session ended. Connect again to go on.');
  const offline = () => failure('offline', 'Google Drive could not be reached. Check your connection and try again.');
  const plain = (name) => String(name || '').replace(/\.aepj$/i, '');

  // XMLHttpRequest, because fetch does not tell how much was already sent.
  function sendWithXhr(url, { headers, body, signal, onSent }) {
    return new Promise((resolve, reject) => {
      const request = new root.XMLHttpRequest();
      const stop = () => request.abort();
      const done = () => { if (signal) signal.removeEventListener('abort', stop); };
      request.open('PUT', url);
      Object.entries(headers).forEach(([name, value]) => request.setRequestHeader(name, value));
      if (onSent) request.upload.onprogress = (event) => onSent(event.loaded);
      request.onload = () => { done(); resolve({ status: request.status, range: request.getResponseHeader('Range'), text: request.responseText }); };
      request.onerror = () => { done(); reject(offline()); };
      request.onabort = () => { done(); reject(cancelled()); };
      if (signal) { if (signal.aborted) { reject(cancelled()); return; } signal.addEventListener('abort', stop); }
      request.send(body);
    });
  }

  function create(options) {
    const { clientId } = options;
    const ask = options.fetch || ((...args) => root.fetch(...args));
    const send = options.send || sendWithXhr;
    const google = options.google || (() => root.google && root.google.accounts && root.google.accounts.oauth2);
    const wait = options.wait || ((ms) => new Promise((resolve) => { root.setTimeout(resolve, ms); }));
    const now = options.now || Date.now;
    let token = null;
    let account = '';
    let choose = false;

    const connected = () => Boolean(token && token.until > now());

    // Opens Google's window. Call it straight from a click, or the browser
    // blocks the window.
    function connect() {
      const oauth = google();
      if (!oauth) return Promise.reject(offline());
      return new Promise((resolve, reject) => {
        const client = oauth.initTokenClient({
          client_id: clientId,
          scope: SCOPE,
          // Asks only the first time, or which account after a disconnection.
          prompt: choose ? 'select_account' : '',
          ...(account ? { login_hint: account } : {}),
          callback: (answer) => {
            if (answer.error || !answer.access_token) { reject(answer.error === 'access_denied' ? failure('denied', 'Google Drive was not connected, because the permission was not given.') : failure('google', 'Google did not finish the connection. Try again.')); return; }
            if (!oauth.hasGrantedAllScopes(answer, SCOPE)) { reject(failure('denied', 'Google Drive was not connected, because the permission was not given.')); return; }
            // A minute less, so it does not end in the middle of a request.
            choose = false;
            token = { value: answer.access_token, until: now() + (Number(answer.expires_in) || 3600) * 1000 - 60000 };
            resolve();
          },
          error_callback: (error) => reject(error && error.type === 'popup_failed_to_open' ? failure('popup', 'The browser blocked Google\'s window. Allow pop-ups for this site and try again.') : error && error.type === 'popup_closed' ? cancelled() : failure('google', 'Google did not finish the connection. Try again.')),
        });
        client.requestAccessToken();
      });
    }
    function disconnect() { token = null; account = ''; choose = true; }

    async function problem(response) {
      let reason = '';
      try { const body = await response.json(); const error = body.error || {}; reason = (error.errors && error.errors[0] && error.errors[0].reason) || error.status || ''; } catch (error) {}
      if (response.status === 401) { token = null; return signedOut(); }
      if (response.status === 404) return failure('missing', 'This project is no longer in Google Drive.');
      if (/storageQuota/i.test(reason)) return failure('full', 'Your Google Drive is full. Free some space there and try again.');
      if (/rateLimit/i.test(reason) || response.status === 429) return failure('busy', 'Google Drive is busy. Wait a moment and try again.');
      if (/accessNotConfigured|insufficient/i.test(reason)) return failure('denied', 'Google Drive refused this site. Connect again and give the permission.');
      return failure('google', `Google Drive answered with an error (${response.status}). Try again.`);
    }

    async function request(url, init, signal) {
      if (!connected()) throw signedOut();
      let response;
      for (let attempt = 0; ; attempt++) {
        try {
          response = await ask(url, { ...init, signal, headers: { ...(init && init.headers), Authorization: `Bearer ${token.value}` } });
        } catch (error) { if (signal && signal.aborted) throw cancelled(); throw offline(); }
        if (response.ok) return response;
        // Making a file twice is worse than an error, so only reads repeat.
        const again = (response.status >= 500 || response.status === 429) && attempt < 2 && (!init || !init.method);
        if (!again) throw await problem(response);
        await wait(700 * 2 ** attempt);
        if (signal && signal.aborted) throw cancelled();
      }
    }
    const describe = (file) => ({ id: file.id, name: plain(file.name), size: Number(file.size) || 0, at: Date.parse(file.modifiedTime) || 0, mark: file.md5Checksum || '', mode: (file.appProperties && file.appProperties.mode) || '', trashed: Boolean(file.trashed) });
    const json = (value) => ({ headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(value) });

    async function who() {
      const { user } = await (await request(`${API}/about?fields=user(emailAddress)`)).json();
      account = (user && user.emailAddress) || '';
      return account;
    }

    async function list() {
      const found = [];
      let page = '';
      do {
        const query = new URLSearchParams({ q: "trashed = false and appProperties has { key='app' and value='audio-editor' }", orderBy: 'modifiedTime desc', pageSize: '100', fields: `nextPageToken,files(${FIELDS})`, ...(page ? { pageToken: page } : {}) });
        const answer = await (await request(`${API}/files?${query}`)).json();
        found.push(...(answer.files || []).map(describe));
        page = answer.nextPageToken || '';
      } while (page);
      return found;
    }

    // null when the file was erased or is in the bin.
    async function look(id) {
      try { const file = describe(await (await request(`${API}/files/${encodeURIComponent(id)}?fields=${FIELDS}`)).json()); return file.trashed ? null : file; } catch (error) { if (error.code === 'missing') return null; throw error; }
    }

    // A file the person has just chosen in Google's window, with its whole name.
    // The access to it can take a moment to count.
    async function info(id) {
      for (let attempt = 0; ; attempt++) {
        try { const file = await (await request(`${API}/files/${encodeURIComponent(id)}?fields=id,name,size,mimeType`)).json(); return { id: file.id, name: file.name, size: Number(file.size) || 0, type: file.mimeType || '' }; } catch (error) {
          if (error.code !== 'missing') throw error;
          if (attempt === 3) throw failure('missing', 'Google did not give access to this file. Choose it again, with the account that is connected.');
          await wait(700 * 2 ** attempt);
        }
      }
    }

    const nextByte = (range) => { const match = /(\d+)\s*$/.exec(range || ''); return match ? Number(match[1]) + 1 : 0; };

    // Google's resumable upload: one request with everything and, if it breaks,
    // a question about how much arrived and another request with the rest.
    // A project, or with `mode` empty any other file, under its own name.
    async function save({ id, name, mode, blob }, { onProgress, signal } = {}) {
      const type = (!mode && blob.type.split(';')[0]) || 'application/octet-stream';
      const metadata = { ...(name ? { name: mode ? `${name}${ENDING}` : name } : {}), ...(id ? {} : { mimeType: type, ...(mode ? { appProperties: { app: 'audio-editor', mode } } : {}) }) };
      const { headers, body } = json(metadata);
      const start = await request(`${UPLOAD}${id ? `/${encodeURIComponent(id)}` : ''}?uploadType=resumable&fields=${FIELDS}`, { method: id ? 'PATCH' : 'POST', headers: { ...headers, 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(blob.size) }, body }, signal);
      const address = start.headers.get('Location');
      if (!address) throw failure('google', 'Google did not accept the upload. Try again.');
      const total = blob.size;
      let from = 0;
      let failed = 0;
      let asking = false;
      for (;;) {
        if (signal && signal.aborted) throw cancelled();
        let answer = null;
        try {
          answer = asking
            ? await send(address, { headers: { 'Content-Range': `bytes */${total}` }, signal })
            : await send(address, { headers: from ? { 'Content-Range': `bytes ${from}-${total - 1}/${total}` } : {}, body: from ? blob.slice(from) : blob, signal, onSent: (sent) => { if (onProgress) onProgress(Math.min(1, (from + sent) / total)); } });
        } catch (error) { if (error.cancelled) throw error; }
        if (answer && (answer.status === 200 || answer.status === 201)) return describe(JSON.parse(answer.text));
        if (answer && answer.status === 308) {
          const next = nextByte(answer.range);
          if (next > from) failed = 0; else if (!asking) failed += 1;
          from = next; asking = false;
        } else if (!answer || answer.status >= 500 || answer.status === 429) {
          failed += 1; asking = true;
          if (failed <= RETRIES) await wait(1000 * 2 ** (failed - 1));
        } else {
          throw await problem({ status: answer.status === 401 || answer.status === 404 ? 410 : answer.status, json: async () => JSON.parse(answer.text) });
        }
        if (failed > RETRIES) throw offline();
      }
    }

    async function open(id, { size, onProgress, signal } = {}) {
      const response = await request(`${API}/files/${encodeURIComponent(id)}?alt=media`, undefined, signal);
      if (!response.body || !response.body.getReader) return response.blob();
      const reader = response.body.getReader();
      const parts = [];
      let got = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value); got += value.length;
          if (onProgress && size) onProgress(Math.min(1, got / size));
        }
      } catch (error) { if (signal && signal.aborted) throw cancelled(); throw offline(); }
      if (size && got !== size) throw offline();
      return new Blob(parts, { type: 'application/octet-stream' });
    }

    const change = async (id, values) => describe(await (await request(`${API}/files/${encodeURIComponent(id)}?fields=${FIELDS}`, { method: 'PATCH', ...json(values) })).json());
    const rename = (id, name) => change(id, { name: `${name}${ENDING}` });
    const bin = (id) => change(id, { trashed: true });

    return { connect, disconnect, connected, who, list, look, info, save, open, rename, bin, get account() { return account; }, };
  }

  return { create, SCOPE };
});

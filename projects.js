'use strict';

// The Projects window, the same in both environments: a project file on this
// device and, when the person wants it, projects in their own Google Drive.
// It never touches a project by itself: script.js gives it a `stage`.
// Loaded by AudioEditorLoader.needProjects() the first time it opens.
(function (root) {
  const { document } = root;
  const Loader = root.AudioEditorLoader;
  const icon = (name) => { const holder = document.createElement('i'); holder.innerHTML = root.AudioEditorIcons.svg(name); return holder.firstChild; };
  const LINKS_KEY = 'audio-editor-drive-links';
  const GOOGLE = 'https://accounts.google.com/gsi/client';
  const CHOOSER = 'https://accounts.google.com/o/oauth2/v2/auth';
  // Where Google comes back to. It must be in the client's authorized redirect URIs.
  const RETURN = new URL('google/', document.currentScript.src).href;
  // What Google's window offers: audio, video and project files.
  const PICKED = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave', 'audio/flac', 'audio/x-flac', 'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/x-aac', 'audio/ogg', 'audio/opus', 'audio/webm', 'application/ogg', 'video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska', 'video/x-m4v', 'video/3gpp', 'video/3gpp2', 'video/mp2t', 'video/ogg', 'application/octet-stream'].join(',');

  function el(tag, props, ...children) {
    const [name, ...classes] = tag.split('.');
    const node = document.createElement(name || 'div');
    if (classes.length) node.className = classes.join(' ');
    Object.entries(props || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (key === 'text') node.textContent = value;
      else if (key in node && !['type', 'translate'].includes(key)) node[key] = value;
      else node.setAttribute(key, value === true ? '' : value);
    });
    children.flat().forEach((child) => { if (child) node.append(child); });
    if (name === 'button' && !node.hasAttribute('type')) node.type = 'button';
    return node;
  }
  const button = (label, onclick, props) => el(`button.pj-btn${props && props.main ? '.main' : ''}`, { onclick, disabled: props && props.disabled }, props && props.icon ? icon(props.icon) : null, el('span', { text: label }));
  const size = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);
  const when = (time) => new Date(time).toLocaleString(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });

  // Which Drive file each project of this browser goes to, and how it was the
  // last time: { key: { id, mark, name, at } }.
  function links() { try { return JSON.parse(root.localStorage.getItem(LINKS_KEY)) || {}; } catch (error) { return {}; } }
  function link(key, file, name) {
    if (!key) return;
    const all = links();
    if (file) all[key] = { id: file.id, mark: file.mark, name, at: Date.now() }; else delete all[key];
    const kept = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 200);
    try { root.localStorage.setItem(LINKS_KEY, JSON.stringify(Object.fromEntries(kept))); } catch (error) {}
  }

  let drive = null;
  let googleReady = null;
  function theDrive() { if (!drive && Loader.driveId) drive = root.AudioEditorDrive.create({ clientId: Loader.driveId }); return drive; }
  function needGoogle() {
    if (!googleReady) {
      googleReady = new Promise((resolve, reject) => {
        const script = el('script', { src: GOOGLE });
        script.onload = resolve;
        script.onerror = () => { script.remove(); googleReady = null; reject(new Error('Google could not be reached. Check your connection, or a blocker in this browser, and try again.')); };
        document.head.append(script);
      });
    }
    return googleReady;
  }

  // A small question before anything that needs Drive, because Google's window
  // has to open from a click. Resolves to true once connected.
  function ensure() {
    if (theDrive().connected()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const status = el('p.pj-status', { role: 'status' });
      const go = button('Connect Google Drive', async () => { status.textContent = ''; try { await drive.connect(); node.returnValue = 'ok'; node.close('ok'); } catch (error) { if (!error.cancelled) { status.textContent = error.message; status.dataset.kind = 'error'; } } }, { icon: 'google-drive', main: true, disabled: true });
      const node = el('dialog.app-dialog.pj-connect', { 'aria-labelledby': 'connectTitle' }, el('h2', { id: 'connectTitle', text: 'Connect Google Drive' }), el('p', { text: 'Google asks which account to use. This site only sees the files it creates in your Drive and the ones you choose.' }), status, el('div.pj-row', {}, go, button('Cancel', () => node.close(''))));
      node.addEventListener('close', () => { node.remove(); resolve(node.returnValue === 'ok'); }, { once: true });
      node.addEventListener('keydown', (event) => event.stopPropagation());
      document.body.append(node); node.showModal();
      needGoogle().then(() => { go.disabled = false; go.focus(); }, (error) => { status.textContent = error.message; status.dataset.kind = 'error'; });
    });
  }

  // Google's own page to choose files, in a window of its own. The version that
  // opens inside the site needs third-party cookies, which many browsers block.
  // The site gets access to the chosen files only, and no API key is needed.
  // Resolves to the ids, empty when cancelled.
  function choose(multiple) {
    const state = Array.from(root.crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const address = `${CHOOSER}?${new URLSearchParams({ client_id: Loader.driveId, scope: root.AudioEditorDrive.SCOPE, redirect_uri: RETURN, response_type: 'code', prompt: 'consent', trigger_onepick: 'true', state, mimetypes: PICKED, ...(multiple ? { allow_multiple: 'true' } : {}), ...(drive.account ? { login_hint: drive.account } : {}) })}`;
    return new Promise((resolve) => {
      let picked = []; let page = null; const channel = new root.BroadcastChannel('audio-editor-google');
      const status = el('p.pj-status', { role: 'status' });
      const say = (text, kind) => { status.textContent = text; status.dataset.kind = kind || ''; };
      const go = button('Choose files', () => {
        const width = Math.min(1000, root.screen.availWidth); const height = Math.min(720, root.screen.availHeight);
        page = root.open(address, 'audio-editor-google', `popup,width=${width},height=${height},left=${Math.max(0, (root.screen.availWidth - width) / 2)},top=${Math.max(0, (root.screen.availHeight - height) / 2)}`);
        if (page) say('Choose the files in the Google window.'); else say('The browser blocked Google\'s window. Allow pop-ups for this site and try again.', 'error');
      }, { icon: 'google-drive', main: true });
      const node = el('dialog.app-dialog.pj-connect', { 'aria-labelledby': 'chooseTitle' }, el('h2', { id: 'chooseTitle', text: 'Import from Google Drive' }), el('p', { text: 'Google opens in a window of its own. This site only gets access to the files you choose there.' }), status, el('div.pj-row', {}, go, button('Cancel', () => node.close())));
      channel.onmessage = ({ data }) => {
        if (!data || data.state !== state) return;
        picked = String(data.ids).split(',').filter(Boolean);
        if (data.error && data.error !== 'access_denied') { say('Google did not finish the connection. Try again.', 'error'); return; }
        node.close();
      };
      node.addEventListener('close', () => { channel.close(); try { if (page) page.close(); } catch (error) {} node.remove(); resolve(picked); }, { once: true });
      node.addEventListener('keydown', (event) => event.stopPropagation());
      document.body.append(node); node.showModal(); go.focus();
    });
  }

  // Resolves to [{ name, size, type, load(options) }], empty when cancelled.
  async function pick({ multiple } = {}) {
    if (!(await ensure())) return [];
    // The same account in both windows.
    if (!drive.account) await drive.who().catch(() => {});
    const files = await Promise.all((await choose(multiple)).map((id) => drive.info(id)));
    return files.map((file) => ({ ...file, load: (options) => drive.open(file.id, options) }));
  }

  // Any exported file, to the Drive of the person.
  const send = (blob, name, options) => theDrive().save({ name, blob }, options);

  class Window {
    constructor(stage) {
      this.stage = stage; this.files = null; this.job = null; this.editing = ''; this.question = null; this.wanted = Boolean(Loader.driveId);
      theDrive();
      this.body = el('div.pj-body');
      this.status = el('p.pj-status', { role: 'status' });
      this.input = el('input', { type: 'file', accept: '.aepj', hidden: true, onchange: () => { const [file] = this.input.files; this.input.value = ''; if (file) this.openFile(file); } });
      this.node = el('dialog.app-dialog.projects', { 'aria-labelledby': 'projectsTitle' },
        el('div.pj-head', {}, el('h2', { id: 'projectsTitle', text: 'Projects' }), el('button.pj-close', { onclick: () => this.node.close(), 'aria-label': 'Close' }, icon('x'))), this.body, this.status, this.input);
      this.node.addEventListener('click', (event) => { if (event.target === this.node && !this.job) this.node.close(); });
      this.node.addEventListener('cancel', (event) => { if (this.job) { event.preventDefault(); this.job.controller.abort(); } });
      this.node.addEventListener('close', () => { if (this.job) this.job.controller.abort(); this.node.remove(); });
      this.leaving = (event) => { if (this.job && this.job.sending) event.preventDefault(); };
      document.body.append(this.node);
      this.draw(); this.node.showModal();
      if (this.wanted) {
        needGoogle().then(() => { this.google = true; this.draw(); if (drive.connected()) this.refresh(); }, (error) => { this.googleError = error.message; this.draw(); });
      }
    }

    say(text, kind) { this.status.textContent = text || ''; this.status.dataset.kind = kind || ''; }
    fail(error) {
      if (error && error.cancelled) { this.say(''); return; }
      root.AudioEditorDevice.logError(String((error && error.message) || error));
      this.say((error && error.message) || 'Something went wrong. Try again.', 'error');
    }

    // One thing at a time, with progress and Cancel.
    async work(label, action, sending) {
      if (this.job) return undefined;
      const job = { label, share: null, controller: new AbortController(), sending };
      this.job = job; this.say(''); this.draw(); root.addEventListener('beforeunload', this.leaving);
      const step = (share, text) => { job.share = share; if (text) job.label = text; this.paint(); };
      try { return await action(step, job.controller.signal); } catch (error) { this.fail(error); return undefined; } finally { this.job = null; root.removeEventListener('beforeunload', this.leaving); if (this.node.isConnected) this.draw(); }
    }
    paint() {
      const { job } = this; if (!job || !this.bar) return;
      const percent = job.share === null ? '' : ` ${Math.round(job.share * 100)}%`;
      this.barText.textContent = job.label; this.barMore.textContent = percent;
      if (job.share === null) this.bar.removeAttribute('value'); else this.bar.value = job.share;
    }

    // ---------------- What is on screen ----------------
    draw() {
      const focus = document.activeElement && this.node.contains(document.activeElement) ? document.activeElement.dataset.keep : '';
      const project = this.stage.current(); const busy = Boolean(this.job || this.question);
      const parts = [];
      parts.push(el('section.pj-part', {},
        el('h3', { text: 'This project' }),
        project ? el('p.pj-name', { text: project.name, translate: 'no' }) : el('p', { text: 'Nothing is open yet. Open a project here, or start with a song.' }),
        el('div.pj-row', {},
          project && this.wanted ? button('Save to Google Drive', () => this.save(), { main: true, icon: 'google-drive', disabled: busy || !this.google }) : null,
          project ? button('Save project file', () => this.saveFile(), { icon: 'download', main: !this.wanted, disabled: busy }) : null,
          button('Open project file', () => this.input.click(), { icon: 'folder-open', disabled: busy })),
        el('p.pj-note', { text: 'A project keeps the audio and every setting, so you can go on editing later or on another device.' })));
      if (this.question) parts.push(this.question);
      if (this.job) {
        this.barText = el('span'); this.barMore = el('span', { translate: 'no' }); this.bar = el('progress', { max: 1, 'aria-label': 'Progress' });
        parts.push(el('div.pj-progress', {}, el('p', {}, this.barText, this.barMore), this.bar, button('Cancel', () => this.job && this.job.controller.abort())));
        this.paint();
      }
      if (this.wanted) parts.push(this.drivePart(busy));
      this.body.replaceChildren(...parts);
      if (focus) { const again = this.body.querySelector(`[data-keep="${CSS.escape(focus)}"]`); if (again) again.focus(); }
    }

    drivePart(busy) {
      const about = el('p.pj-note', {}, el('span', { text: 'Optional. The files go straight to your own Drive, and this site only sees the ones it created there or that you choose.' }), ' ', el('a', { href: new URL('privacy/', Loader.base).href, target: '_blank', rel: 'noopener', text: 'Privacy' }));
      if (!drive.connected()) {
        return el('section.pj-part', {}, el('h3', { text: 'Google Drive' }), el('p', { text: 'Keep your projects in your own Google Drive and open them on another device.' }),
          this.googleError ? el('p.pj-status', { 'data-kind': 'error', text: this.googleError }) : null,
          el('div.pj-row', {}, button('Connect Google Drive', () => this.connect(), { icon: 'google-drive', disabled: busy || !this.google })), about);
      }
      const rows = !this.files ? [el('p', { text: 'Reading your projects...' })] : this.files.length ? [el('ul.pj-list', {}, this.files.map((file) => this.row(file, busy)))] : [el('p', { text: 'No projects in your Drive yet.' })];
      return el('section.pj-part', {}, el('h3', { text: 'Google Drive' }),
        el('p.pj-account', {}, el('span', { text: drive.account, translate: 'no' }), el('button.text-btn', { text: 'Disconnect', disabled: busy, onclick: () => { drive.disconnect(); this.files = null; this.say('Disconnected. Your projects are still in your Drive.'); this.draw(); } })),
        el('div.pj-row', {}, button('Import audio or video', () => { this.node.close(); this.stage.importFromDrive(); }, { icon: 'google-drive', disabled: busy })),
        ...rows, about);
    }

    row(file, busy) {
      if (this.editing === file.id) {
        const input = el('input', { type: 'text', value: file.name, maxLength: 120, 'aria-label': 'Project name', autocomplete: 'off' });
        const apply = () => { const name = input.value.trim(); this.editing = ''; if (!name || name === file.name) { this.draw(); return; } this.work('Renaming', async () => { await drive.rename(file.id, name); await this.reload(); }); };
        const form = el('form.pj-rename', { onsubmit: (event) => { event.preventDefault(); apply(); } }, input, el('button.pj-btn.main', { type: 'submit' }, el('span', { text: 'Save' })), button('Cancel', () => { this.editing = ''; this.draw(); }));
        input.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.editing = ''; this.draw(); } });
        root.setTimeout(() => { input.focus(); input.select(); });
        return el('li', {}, form);
      }
      const small = (name, label, run) => el('button.pj-icon', { 'aria-label': label, title: label, disabled: busy, 'data-keep': `${name}-${file.id}`, onclick: run }, icon(name));
      return el('li', {},
        el('button.pj-open', { disabled: busy, 'data-keep': `open-${file.id}`, onclick: () => this.open(file) }, el('strong', { text: file.name, translate: 'no' }), el('small', {}, el('span', { text: file.mode === 'studio' ? 'Studio Mode' : 'Simple Mode' }), el('span', { text: `, ${when(file.at)}, ${size(file.size)}`, translate: 'no' }))),
        small('pencil', 'Rename', () => { this.editing = file.id; this.draw(); }), small('trash-2', 'Move to the Drive bin', () => this.bin(file)));
    }

    // Asks inside the window. Resolves to the value of the button.
    ask(title, text, actions) {
      return new Promise((resolve) => {
        const answer = (value) => { this.question = null; this.node.removeEventListener('close', close); resolve(value); if (this.node.isConnected) this.draw(); };
        const close = () => answer('');
        this.node.addEventListener('close', close);
        this.question = el('div.pj-question', { role: 'group', 'aria-label': title }, el('strong', { text: title }), el('p', { text }), el('div.pj-row', {}, actions.map(([value, label, main]) => button(label, () => answer(value), { main }))));
        this.draw(); this.question.querySelector('button').focus();
      });
    }

    // ---------------- Google Drive ----------------
    async connect() {
      try { await drive.connect(); this.say(''); await this.refresh(); return true; } catch (error) { this.fail(error); this.draw(); return false; }
    }
    async refresh() { this.draw(); try { await this.reload(); } catch (error) { this.fail(error); } if (this.node.isConnected) this.draw(); }
    async reload() { if (!drive.account) await drive.who(); this.files = await drive.list(); }

    async save() {
      // Google's window has to open from the click itself.
      if (!drive.connected() && !(await this.connect())) return;
      const project = this.stage.current(); if (!project) return;
      const known = links()[project.key]; let id = '';
      if (known) {
        const file = await this.work('Checking your Drive', () => drive.look(known.id).then((found) => ({ found })));
        if (!file) return;
        if (file.found) {
          id = file.found.id;
          if (file.found.mark !== known.mark) {
            const answer = await this.ask('The project in your Drive is different', `It was changed on ${when(file.found.at)}, probably on another device. Replacing it loses that version.`, [['copy', 'Save as another project', true], ['replace', 'Replace it'], ['', 'Cancel']]);
            if (!answer) return;
            if (answer === 'copy') id = '';
          }
        }
      }
      await this.work('Making the project file', async (step, signal) => {
        const blob = await project.pack((share) => step(share));
        if (signal.aborted) throw Object.assign(new Error('Cancelled.'), { cancelled: true });
        step(0, 'Sending to Google Drive');
        // A name changed in Drive stays, unless it was also changed here.
        const name = !id || known.name !== project.name ? project.name : '';
        const file = await drive.save({ id, name, mode: project.mode, blob }, { signal, onProgress: (share) => step(share) });
        link(project.key, file, project.name);
        await this.reload().catch(() => {});
        this.say('Saved to your Google Drive.', 'success');
      }, true);
    }

    async open(file) {
      const blob = await this.work('Downloading the project', (step, signal) => { step(0); return drive.open(file.id, { size: file.size, signal, onProgress: (share) => step(share) }); });
      if (blob && this.node.isConnected) await this.hand(blob, file);
    }

    async bin(file) {
      if (!(await this.ask('Move to the Drive bin?', `${file.name} leaves this list. Google keeps it in the bin for 30 days, and you can bring it back from there.`, [['', 'Cancel'], ['yes', 'Move to bin']]))) return;
      await this.work('Moving to the bin', async () => { await drive.bin(file.id); await this.reload(); this.say('Moved to the Drive bin.', 'success'); });
    }

    // ---------------- Files ----------------
    async saveFile() {
      const project = this.stage.current(); if (!project) return;
      await this.work('Making the project file', async (step, signal) => {
        const blob = await project.pack((share) => step(share)); if (signal.aborted) return;
        this.stage.download(blob, project.name);
        this.say('Project file saved. It opens on any device, with all the audio.', 'success');
      });
    }
    openFile(file) { return this.hand(file, null); }
    // The page shows how the opening goes, so the window leaves first.
    async hand(blob, file) {
      let kind;
      try { kind = await root.AudioEditorProjectFile.kindOf(blob); } catch (error) { this.fail(error); return; }
      this.node.close();
      const key = await this.stage.open(blob, kind, file ? file.name : '');
      if (key && file) link(key, file, (this.stage.current() || {}).name || file.name);
    }
  }

  root.AudioEditorProjects = { ensure, pick, send, open: (stage) => { if (!document.querySelector('dialog.projects')) return new Window(stage); return null; } };
})(window);

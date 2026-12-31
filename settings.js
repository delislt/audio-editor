'use strict';

// Settings and confirmation dialogs.
(function () {
  const Device = window.AudioEditorDevice;
  const Glass = window.AudioEditorGlass;
  const $ = (id) => document.getElementById(id);

  // Resolves to true only when the main button is pressed.
  function confirm(options) {
    const dialog = $('confirmDialog');
    if (typeof dialog.showModal !== 'function') return Promise.resolve(window.confirm(`${options.title}\n\n${options.text}`));
    $('confirmTitle').textContent = options.title;
    $('confirmText').textContent = options.text;
    $('confirmDetail').textContent = options.detail || '';
    $('confirmOkBtn').textContent = options.confirm || 'Continue';
    $('confirmCancelBtn').textContent = options.cancel || 'Cancel';
    dialog.returnValue = '';
    dialog.showModal();
    // The safe choice is the one Enter presses.
    $('confirmCancelBtn').focus();
    return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true }));
  }

  // ---------------- Diagnostics ----------------
  const megabytes = (bytes) => `${Math.round(bytes / 1e6)} MB`;
  const yes = (value) => (value ? 'Yes' : 'No');

  async function diagnostics(host) {
    const list = $('diagnosticsList');
    const gpu = await Device.gpu();
    let storage = 'Unknown';
    try { const { usage, quota } = await navigator.storage.estimate(); storage = `${megabytes(usage || 0)} of about ${Math.round((quota || 0) / 1e9)} GB`; } catch (error) {}
    const studio = window.AudioEditorStudio && window.AudioEditorStudio.current;
    const report = studio ? studio.report() : null;
    const simple = host.simpleReport();
    const sections = [
      ['Browser', [
        ['WebGPU', gpu ? `Available (${gpu.name || 'graphics card'})` : navigator.gpu ? 'Supported, but no graphics card was offered' : 'Not supported'],
        ['WebAssembly', yes(typeof WebAssembly === 'object')],
        ['AudioWorklet', yes(typeof AudioWorkletNode === 'function')],
        ['Several threads for the AI', yes(window.crossOriginIsolated)],
        ['Graphics card', Device.graphics() || 'Hidden by the browser'],
        ['Processor threads', String(navigator.hardwareConcurrency || 'Unknown')],
        ['Memory reported', navigator.deviceMemory ? `${navigator.deviceMemory} GB (browsers stop at 8)` : 'Hidden by the browser'],
        ['Storage in use', storage],
      ]],
      ['Simple Mode', [['Audio in memory (estimate)', megabytes(simple.audio)], ['Undo history (estimate)', megabytes(simple.undo)], ['Audio engine', simple.engine]]],
      ...(report ? [['Studio Mode', [
        ['Tracks and clips', `${report.tracks} tracks, ${report.clips} clips`],
        ['Clips sounding now', String(report.voices)],
        ['Audio in memory (estimate)', megabytes(report.memory.audio)],
        ['Pitch and stretch versions (estimate)', megabytes(report.memory.made)],
        ['Undo history (estimate)', megabytes(report.undo)],
        ['Audio engine', report.context ? `${report.context.rate} Hz, ${report.context.state}, output ${Math.round((report.context.base + report.context.output) * 1000)} ms, effects ${Math.round(report.context.wait * 1000)} ms` : 'Starts with the first Play'],
      ]]] : []),
      ['AI models', host.models().map((model) => [model.name, !model.bytes ? 'Included' : model.saved ? 'On this device' : 'Not downloaded'])],
      ['Recent errors', Device.errors.length ? Device.errors.slice(-8).reverse().map((entry) => [new Date(entry.at).toLocaleTimeString(), entry.text]) : [['This visit', 'Nothing went wrong.']]],
    ];
    list.replaceChildren(...sections.map(([title, rows]) => {
      const box = document.createElement('section');
      const head = document.createElement('h3'); head.textContent = title;
      const table = document.createElement('dl');
      rows.forEach(([name, value]) => { const a = document.createElement('dt'); a.textContent = name; const b = document.createElement('dd'); b.textContent = value; table.append(a, b); });
      box.append(head, table);
      return box;
    }));
    $('diagnosticsCopyBtn').onclick = async () => {
      const text = sections.map(([title, rows]) => `${title}\n${rows.map((row) => `  ${row.join(': ')}`).join('\n')}`).join('\n\n');
      try { await navigator.clipboard.writeText(`${text}\n\n${navigator.userAgent}`); $('diagnosticsCopyBtn').textContent = 'Copied'; setTimeout(() => { $('diagnosticsCopyBtn').textContent = 'Copy report'; }, 1600); } catch (error) {}
    };
    if (!$('diagnosticsDialog').open) $('diagnosticsDialog').showModal();
    $('diagnosticsDialog').scrollTop = 0;
  }

  function init(host) {
    const describe = () => {
      const { profile, lite, mode } = Device;
      const facts = [profile.cores ? `${profile.cores} processor threads` : '', profile.memory ? profile.memory >= 8 ? '8 GB of memory or more' : `${profile.memory} GB of memory` : '', Device.graphics()].filter(Boolean);
      $('deviceFacts').replaceChildren(...facts.map((fact) => { const item = document.createElement('li'); item.textContent = fact; return item; }));
      document.querySelectorAll('[data-device-power]').forEach((select) => { select.value = Device.power; });
      const reason = profile.mobile ? 'this is a phone or tablet' : profile.tier === 'low' ? 'this computer seems modest' : '';
      $('performanceNote').textContent = mode !== 'auto' ? '' : lite ? `On now${reason ? `: ${reason}` : ''}.` : 'Off now: this device can handle the full interface.';
      $('glassSelect').value = Glass.on ? 'on' : 'off';
      $('glassNote').textContent = !Glass.on ? '' : lite ? 'Off for now, because Performance Mode is on.'
        : Glass.failed ? 'A part of the editor could not be downloaded. Check your connection and try again.'
          : Device.softwareGraphics ? 'No graphics card was found, so the editor may become slow with it on.'
            : Glass.bends ? '' : 'This browser only blurs what is behind the glass. Chrome and Edge also bend it.';
    };
    const showStorage = async () => {
      let used = 0;
      try { used = (await navigator.storage.estimate()).usage || 0; } catch (error) {}
      $('storageNote').textContent = used ? `${Math.round(used / 1e6)} MB in use, counting the saved project and downloaded AI models.` : 'Nothing is stored yet.';
    };
    const latency = $('latencyInput');
    try { latency.value = JSON.parse(localStorage.getItem('audio-editor-record-latency')) || 0; } catch (error) {}
    latency.addEventListener('change', () => { const value = Math.max(-500, Math.min(500, Math.round(Number(latency.value) || 0))); latency.value = value; try { localStorage.setItem('audio-editor-record-latency', JSON.stringify(value)); } catch (error) {} });
    $('managerBtn').addEventListener('click', () => host.manageModels());
    $('diagnosticsBtn').addEventListener('click', () => diagnostics(host));
    $('settingsBtn').addEventListener('click', () => {
      $('performanceSelect').value = Device.mode;
      $('autosaveSelect').value = host.autosave.enabled ? 'on' : 'off';
      describe();
      showStorage();
      $('settingsDialog').showModal();
    });
    $('performanceSelect').addEventListener('change', (event) => { Device.set(event.target.value); describe(); });
    $('glassSelect').addEventListener('change', async (event) => { const change = Glass.set(event.target.value === 'on'); describe(); await change; describe(); });
    $('autosaveSelect').addEventListener('change', (event) => { host.autosave.enabled = event.target.value === 'on'; if (host.autosave.enabled) host.saveNow(); });
    $('clearProjectBtn').addEventListener('click', async () => { try { await host.clearProject(); } catch (error) {} showStorage(); });
    document.querySelectorAll('[data-device-power]').forEach((select) => select.addEventListener('change', () => { Device.setPower(select.value); describe(); }));
    // A click on the backdrop closes the dialog.
    ['settingsDialog', 'confirmDialog', 'managerDialog', 'diagnosticsDialog'].forEach((id) => $(id).addEventListener('click', (event) => { if (event.target === $(id)) $(id).close(''); }));
  }

  window.AudioEditorSettings = { confirm, init };
})();

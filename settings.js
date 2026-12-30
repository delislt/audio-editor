'use strict';

// Settings and confirmation dialogs.
(function () {
  const Device = window.AudioEditorDevice;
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

  function init(host) {
    const describe = () => {
      const { profile, lite, mode } = Device;
      const facts = [profile.cores ? `${profile.cores} processor threads` : '', profile.memory ? profile.memory >= 8 ? '8 GB of memory or more' : `${profile.memory} GB of memory` : '', Device.graphics()].filter(Boolean);
      $('deviceFacts').replaceChildren(...facts.map((fact) => { const item = document.createElement('li'); item.textContent = fact; return item; }));
      document.querySelectorAll('[data-device-power]').forEach((select) => { select.value = Device.power; });
      const reason = profile.mobile ? 'this is a phone or tablet' : profile.tier === 'low' ? 'this computer seems modest' : '';
      $('performanceNote').textContent = mode !== 'auto' ? '' : lite ? `On now${reason ? `: ${reason}` : ''}.` : 'Off now: this device can handle the full interface.';
    };
    const showStorage = async () => {
      let used = 0;
      try { used = (await navigator.storage.estimate()).usage || 0; } catch (error) {}
      $('storageNote').textContent = used ? `${Math.round(used / 1e6)} MB in use, counting the saved project and downloaded AI models.` : 'Nothing is stored yet.';
    };
    $('settingsBtn').addEventListener('click', () => {
      $('performanceSelect').value = Device.mode;
      $('autosaveSelect').value = host.autosave.enabled ? 'on' : 'off';
      describe();
      showStorage();
      $('settingsDialog').showModal();
    });
    $('performanceSelect').addEventListener('change', (event) => { Device.set(event.target.value); describe(); });
    $('autosaveSelect').addEventListener('change', (event) => { host.autosave.enabled = event.target.value === 'on'; if (host.autosave.enabled) host.saveNow(); });
    $('clearProjectBtn').addEventListener('click', async () => { try { await host.clearProject(); } catch (error) {} showStorage(); });
    document.querySelectorAll('[data-device-power]').forEach((select) => select.addEventListener('change', () => { Device.setPower(select.value); describe(); }));
    // A click on the backdrop closes the dialog.
    ['settingsDialog', 'confirmDialog'].forEach((id) => $(id).addEventListener('click', (event) => { if (event.target === $(id)) $(id).close(''); }));
  }

  window.AudioEditorSettings = { confirm, init };
})();

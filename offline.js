'use strict';

// Registers the worker that lets the editor open without a connection (sw.js),
// and gives it what this visit already downloaded. An installed app also gets
// the parts that normally load on demand, so everything but the AI models works
// offline from the first day.
(function () {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const base = new URL('.', document.currentScript.src);
  const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  async function start() {
    try {
      await navigator.serviceWorker.register(new URL('sw.js', base), { scope: base.href, updateViaCache: 'none' });
      const { active } = await navigator.serviceWorker.ready;
      const list = performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.startsWith('http'));
      list.push(window.location.href.split(/[?#]/)[0]);
      // Small files that run inside workers, which the list above leaves out.
      if (window.AudioEditorLoader) list.push(...window.AudioEditorLoader.workerFiles(Boolean(window.AudioEditorStudio)));
      if (installed && window.AudioEditorLoader) list.push(...window.AudioEditorLoader.offlineFiles());
      active.postMessage({ keep: [...new Set(list)] });
    } catch (error) { /* without it, the site only needs a connection */ }
  }
  // After everything the visitor is waiting for.
  window.addEventListener('load', () => setTimeout(start, 4000), { once: true });
})();

'use strict';

// Heavy libraries load the first time something needs them, not with the page.
(function (root) {
  const base = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
  const local = (path) => (base ? new URL(path, base).href : path);
  const LIBRARIES = {
    lame: { urls: ['https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js'], ready: () => root.lamejs },
    flacDecoder: { urls: ['https://unpkg.com/@wasm-audio-decoders/flac@0.2.10/dist/flac-decoder.min.js'], integrity: 'sha384-tciqShB7iuowinoNxgDdys4blXjmhgoOs2OuG0oXoxPlQtuAqPnaFiZy5w17NvVT', ready: () => root['flac-decoder'] },
    mediabunny: { urls: [local('vendor/mediabunny-1.53.0/mediabunny.min.js')], ready: () => root.Mediabunny },
    aacEncoder: { urls: [local('vendor/mediabunny-1.53.0/mediabunny-aac-encoder.min.js')], ready: () => root.MediabunnyAacEncoder },
    flacEncoder: { urls: [local('vendor/mediabunny-1.53.0/mediabunny-flac-encoder.min.js')], ready: () => root.MediabunnyFlacEncoder },
  };
  const pending = {};

  function inject(url, integrity) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.charset = 'UTF-8';
      if (integrity) { script.integrity = integrity; script.crossOrigin = 'anonymous'; }
      script.onload = resolve;
      script.onerror = () => { script.remove(); reject(new Error('A part of the editor could not be downloaded. Check your connection and try again.')); };
      document.head.appendChild(script);
    });
  }

  function need(name) {
    const library = LIBRARIES[name];
    if (!library) return Promise.reject(new Error(`Unknown library: ${name}`));
    if (library.ready()) return Promise.resolve(library.ready());
    // A failed download is forgotten, so the next attempt tries again.
    pending[name] = pending[name] || library.urls.reduce((chain, url) => chain.then(() => inject(url, library.integrity)), Promise.resolve())
      .then(() => { if (!library.ready()) throw new Error('A part of the editor could not be downloaded. Check your connection and try again.'); return library.ready(); })
      .finally(() => { delete pending[name]; });
    return pending[name];
  }

  root.AudioEditorLoader = { need, urls: (name) => LIBRARIES[name].urls.slice() };
  if (typeof module === 'object' && module.exports) module.exports = root.AudioEditorLoader;
})(typeof window !== 'undefined' ? window : globalThis);

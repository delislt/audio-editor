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

  // The Google Cloud client of this site, for projects in Google Drive. It is
  // public by design: Google only accepts it from the addresses registered for
  // it. While it is empty, nothing about Drive shows up. Never put a client
  // secret here.
  const GOOGLE_CLIENT_ID = '811167110467-skftnrcc5vd539octkn2fba1j045844i.apps.googleusercontent.com';

  // The .aepj writer and reader, shared by both environments.
  const ZIP = 'zip.js?v=1';
  const needZip = () => (loaded.has('zip') ? Promise.resolve() : inject(local(ZIP)).then(() => loaded.add('zip')));

  // Everything only Studio Mode needs, in the order it depends on. Simple Mode
  // never downloads any of it.
  const STUDIO_VERSION = '20261231-39';
  const STUDIO = ['icons', 'model', 'dsp', 'store', 'fx', 'assets', 'engine', 'ui', 'timeline', 'panels', 'export', 'lab', 'tools', 'studio'];
  let studio = null;
  function needStudio() {
    if (!studio) {
      const style = new Promise((resolve, reject) => {
        const link = document.createElement('link');
        link.rel = 'stylesheet'; link.href = `${local('studio/studio.css')}?v=${STUDIO_VERSION}`;
        link.onload = resolve;
        link.onerror = () => { link.remove(); reject(new Error('A part of the editor could not be downloaded. Check your connection and try again.')); };
        document.head.appendChild(link);
      });
      const words = root.AudioEditorI18n ? root.AudioEditorI18n.pack('studio') : null;
      const scripts = STUDIO.reduce((chain, name) => chain.then(() => (loaded.has(name) ? null : inject(`${local(`studio/${name}.js`)}?v=${STUDIO_VERSION}`).then(() => loaded.add(name)))), needZip());
      studio = Promise.all([style, words, scripts]).then(() => root.AudioEditorStudio);
      studio.catch(() => { studio = null; });
    }
    return studio;
  }
  // The AI tools that open in a window of their own, in both environments.
  const LAB_VERSION = '3';
  const LAB = ['ai-transcript', 'ai-midi', 'ai-lab', 'ai-text'];
  let lab = null;
  function needLab() {
    if (!lab) {
      const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = `${local('ai-lab.css')}?v=${LAB_VERSION}`;
      const style = new Promise((resolve, reject) => { link.onload = resolve; link.onerror = () => { link.remove(); reject(new Error('A part of the editor could not be downloaded. Check your connection and try again.')); }; });
      document.head.appendChild(link);
      const words = root.AudioEditorI18n ? root.AudioEditorI18n.pack('lab') : null;
      lab = Promise.all([style, words, LAB.reduce((chain, name) => chain.then(() => (loaded.has(name) ? null : inject(`${local(`${name}.js`)}?v=${LAB_VERSION}`).then(() => loaded.add(name)))), Promise.resolve())]).then(() => root.AudioEditorLab);
      lab.catch(() => { lab = null; });
    }
    return lab;
  }
  // The Projects window: project files and Google Drive.
  const PROJECTS_VERSION = '4';
  const PROJECTS = ['project-file', 'drive', 'projects'];
  let projects = null;
  function needProjects() {
    if (!projects) {
      const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = `${local('projects.css')}?v=${PROJECTS_VERSION}`;
      const style = new Promise((resolve, reject) => { link.onload = resolve; link.onerror = () => { link.remove(); reject(new Error('A part of the editor could not be downloaded. Check your connection and try again.')); }; });
      document.head.appendChild(link);
      projects = Promise.all([style, PROJECTS.reduce((chain, name) => chain.then(() => (loaded.has(name) ? null : inject(`${local(`${name}.js`)}?v=${PROJECTS_VERSION}`).then(() => loaded.add(name)))), needZip())]).then(() => root.AudioEditorProjects);
      projects.catch(() => { projects = null; });
    }
    return projects;
  }
  // The complete tutorials, with their words.
  const TOUR = 'tour-modules.js?v=7';
  let tour = null;
  function needTour() {
    if (!tour) { tour = Promise.all([root.AudioEditorI18n ? root.AudioEditorI18n.pack('tour') : null, inject(local(TOUR))]).then(() => root.AudioEditorTourModules); tour.catch(() => { tour = null; }); }
    return tour;
  }
  // Taking the sound out of a video.
  const VIDEO = 'media-import.js?v=1';
  let video = null;
  function needVideo() {
    if (!video) { video = Promise.all([need('mediabunny'), inject(local(VIDEO))]).then(() => root.AudioEditorMedia); video.catch(() => { video = null; }); }
    return video;
  }
  const loaded = new Set();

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

  // For an installed app: what loads on demand or inside workers. A test keeps
  // these versions equal to the ones in use.
  const INSIDE = ['google-drive.svg?v=1', 'encode-worker.js?v=20261230-23', 'limiter-worklet.js?v=20261230-10', 'ai-worker.js?v=15', 'resample-worker.js?v=1', 'ai-whisper.js?v=1', 'ai-midi.js?v=1', 'ai-speech.js?v=1', 'ai-highs.js?v=3', 'vendor/basic-pitch-0.4.0/nmp.onnx?v=1', 'vendor/denoise-dereverb-0.6.1/dereverb.js', 'locales/pt-BR.lab.js?v=12', 'locales/pt-BR.tour.js?v=12', 'studio/dsp-worker.js?v=20261231-39', 'studio/worklets.js?v=20261230-38', 'locales/pt-BR.js?v=22', 'locales/pt-BR.studio.js?v=12', 'glass.css?v=3', 'vendor/liquid-glass-0.1.3/liquid-glass.js?v=1', 'vendor/liquid-glass-2.0.0/liquid-glass.css?v=1', 'vendor/liquid-glass-2.0.0/liquid-glass.js?v=1'];
  const workerFiles = (inStudio) => INSIDE.filter((name) => !/^ai-|^resample|\.lab\.|\.tour\.|^glass|^vendor/.test(name) && (inStudio || !name.includes('studio'))).map(local);
  const offlineFiles = () => [...Object.values(LIBRARIES).flatMap((library) => library.urls), ...INSIDE.map(local), local(ZIP), local(TOUR), local(VIDEO), `${local('projects.css')}?v=${PROJECTS_VERSION}`, ...PROJECTS.map((name) => `${local(`${name}.js`)}?v=${PROJECTS_VERSION}`), `${local('ai-lab.css')}?v=${LAB_VERSION}`, ...LAB.map((name) => `${local(`${name}.js`)}?v=${LAB_VERSION}`), `${local('studio/studio.css')}?v=${STUDIO_VERSION}`, ...STUDIO.map((name) => `${local(`studio/${name}.js`)}?v=${STUDIO_VERSION}`)];

  root.AudioEditorLoader = { need, needStudio, needLab, needProjects, needTour, needVideo, driveId: GOOGLE_CLIENT_ID, base: local('./'), offlineFiles, workerFiles, urls: (name) => LIBRARIES[name].urls.slice() };
  if (typeof module === 'object' && module.exports) module.exports = root.AudioEditorLoader;
})(typeof window !== 'undefined' ? window : globalThis);

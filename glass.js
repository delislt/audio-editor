'use strict';

// Liquid Glass, an option in Settings that is off by default. While it is off
// nothing here is downloaded and the page keeps its solid look. While it is on,
// the library in vendor/liquid-glass-2.0.0 lays a glass layer inside every
// `.solid` element, glass.css paints it, and turning it off takes everything
// away again without a reload. Performance Mode always wins.
(function (root) {
  const KEY = 'audio-editor-glass';
  const FILES = ['vendor/liquid-glass-2.0.0/liquid-glass.css?v=1', 'glass.css?v=1', 'vendor/liquid-glass-2.0.0/liquid-glass.js?v=1'];
  const doc = root.document;
  const html = doc.documentElement;
  const Device = root.AudioEditorDevice;
  const base = doc.currentScript.src;
  const still = ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)'].map((query) => root.matchMedia(query));
  const kept = new Map(); // element -> the key listeners the library never removes
  const styles = [];
  let on = false;
  try { on = localStorage.getItem(KEY) === 'on'; } catch (error) {}
  let files = null;
  let failed = false;
  let running = false;

  // ---------------- The files, on first use ----------------
  function add(name) {
    return new Promise((resolve, reject) => {
      const script = name.includes('.js?');
      const node = doc.createElement(script ? 'script' : 'link');
      node.onload = () => resolve(node);
      node.onerror = () => { node.remove(); reject(new Error('A part of the editor could not be downloaded. Check your connection and try again.')); };
      // data-manual: the library must not start by itself, nor watch the page.
      if (script) { node.dataset.manual = ''; node.src = new URL(name, base).href; } else { node.rel = 'stylesheet'; node.href = new URL(name, base).href; styles.push(node); }
      doc.head.appendChild(node);
    });
  }
  function load() {
    if (!files) {
      files = Promise.all(FILES.map(add));
      files.catch(() => { files = null; styles.splice(0).forEach((node) => node.remove()); });
    }
    return files;
  }

  // ---------------- One element ----------------
  function hex(color) {
    const text = String(color).trim();
    if (/^#[\da-f]{6}$/i.test(text)) return text;
    const parts = /^rgb/.test(text) && text.match(/[\d.]+/g);
    return parts ? `#${parts.slice(0, 3).map((part) => Math.round(Number(part)).toString(16).padStart(2, '0')).join('')}` : '#8b5cf6';
  }
  // The preset's colour. It fades on the page, so the value being set comes first.
  const tint = (node) => hex(node.style.getPropertyValue('--tint') || html.style.getPropertyValue('--vibe-primary') || root.getComputedStyle(html).getPropertyValue('--vibe-primary'));

  function cover(node) {
    if (kept.has(node)) return;
    const interactive = node.matches('button, a, .upload-btn');
    const options = { interactive };
    // A thin bar would bend its whole content; a softer rim keeps it readable.
    if (!interactive) options.refraction = 16;
    if (node.matches('.tinted')) options.tint = tint(node);
    const listeners = [];
    node.addEventListener = (type, run, settings) => { listeners.push([type, run]); EventTarget.prototype.addEventListener.call(node, type, run, settings); };
    try { root.LiquidGlass.apply(node, options); } finally { delete node.addEventListener; }
    kept.set(node, listeners);
  }

  const PROPERTIES = ['--lg-tint', '--lg-r', '--lg-px', '--lg-py', '--lg-press', 'translate', 'scale'];
  function tidy(node) {
    if (root.LiquidGlass.get(node)) return; // turned on again meanwhile
    PROPERTIES.forEach((name) => node.style.removeProperty(name));
    if (!node.getAttribute('style')) node.removeAttribute('style');
  }
  function uncover(node) {
    const glass = root.LiquidGlass.get(node);
    // Let go of a press that is still moving the element.
    if (glass && glass.springs) { glass._up(); Object.entries(glass.springs).forEach(([name, spring]) => spring.set(name === 's' ? 1 : 0)); }
    root.LiquidGlass.destroy(node);
    kept.get(node).forEach(([type, run]) => node.removeEventListener(type, run));
    kept.delete(node);
    ['data-lg-variant', 'data-lg-appearance', 'data-lg-tinted'].forEach((name) => node.removeAttribute(name));
    tidy(node);
    // The library may write once more in its last frame.
    root.requestAnimationFrame(() => root.requestAnimationFrame(() => tidy(node)));
  }

  // ---------------- The page ----------------
  const inside = (node) => [...(node.matches('.solid') ? [node] : []), ...node.querySelectorAll('.solid')];
  const refresh = () => kept.forEach((_, node) => root.LiquidGlass.refresh(node));

  const watcher = new MutationObserver((changes) => {
    let gone = false;
    changes.forEach((change) => {
      if (change.attributeName === 'data-theme') { html.setAttribute('data-glass-appearance', html.getAttribute('data-theme')); refresh(); return; }
      if (change.type === 'attributes') { kept.forEach((_, node) => { const glass = root.LiquidGlass.get(node); if (glass.opts.tint && glass.opts.tint !== tint(node)) glass.update({ tint: tint(node) }); }); return; }
      change.addedNodes.forEach((node) => { if (node.nodeType === 1 && node.isConnected) inside(node).forEach(cover); });
      if (!change.removedNodes.length) return;
      gone = true;
      // Text written over a whole button takes its glass away: put it back.
      const glass = kept.has(change.target) && root.LiquidGlass.get(change.target);
      if (glass && !glass.layers.parentNode) change.target.prepend(glass.layers);
    });
    if (gone) [...kept.keys()].forEach((node) => { if (!node.isConnected) uncover(node); });
  });

  function start() {
    running = true;
    styles.forEach((node) => { node.media = 'all'; });
    html.classList.add('glass-on');
    html.setAttribute('data-glass-appearance', html.getAttribute('data-theme') || 'dark');
    inside(doc.body).forEach(cover);
    watcher.observe(html, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    watcher.observe(doc.body, { childList: true, subtree: true });
    still.forEach((query) => query.addEventListener('change', refresh));
  }
  // `media` switches a style sheet at once; `disabled` would load it again.
  function stop() {
    running = false;
    watcher.disconnect();
    still.forEach((query) => query.removeEventListener('change', refresh));
    [...kept.keys()].forEach(uncover);
    doc.querySelectorAll('svg[data-liquid-glass]').forEach((node) => node.remove());
    html.classList.remove('glass-on');
    html.removeAttribute('data-glass-appearance');
    styles.forEach((node) => { node.media = 'not all'; });
  }

  const wanted = () => on && !Device.lite;
  async function update() {
    if (wanted() && !running) {
      try { await load(); failed = false; } catch (error) { failed = true; return; }
    }
    // Things may have changed during the download.
    if (wanted() && !running) start();
    else if (!wanted() && running) stop();
  }

  root.AudioEditorGlass = {
    get on() { return on; },
    get active() { return running; },
    get failed() { return failed; },
    // False where the browser can only blur what is behind, not bend it.
    get bends() { return !root.LiquidGlass || root.LiquidGlass.supports.backdropRefraction; },
    // Resolves when the look has changed.
    set(value) {
      on = Boolean(value);
      failed = false;
      try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch (error) {}
      return update();
    },
  };
  Device.onChange(update);
  update();
})(window);

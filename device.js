'use strict';

// What this device can handle, and the Performance Mode that follows from it.
// Loaded in the editor's <head>, before the first paint. The landing page does
// not use it: it always shows the full look. Browsers only give
// rough numbers (Safari and Firefox do not report memory at all), so budgets
// are deliberately careful and everything can be changed in Settings.
(function (root) {
  const KEY = 'audio-editor-performance';
  const POWER_KEY = 'audio-editor-device';
  const nav = root.navigator || {};
  const MB = 1024 * 1024;

  // Dedicated cards and Apple chips: whoever has one has a capable computer.
  // Firefox only names the family ("Radeon R9 200 Series, or similar").
  const STRONG_GPU = /\bRTX\b|GTX (?:9[5-9]0|1\d{3})|\bRX (?:4[6-9]0|5[5-9]0|[5-9]\d{3})|Radeon (?:VII|Pro)|\bR9\b|\bArc\b|Apple M\d/i;
  const SOFTWARE_GPU = /SwiftShader|llvmpipe|Basic Render|Software/i;

  // `source` is a navigator; `gpu` the name of the graphics card, '' when hidden.
  // tier: 'low' gets Performance Mode by itself, 'high' the heavier AI models.
  function detect(source, gpu) {
    const n = source || nav;
    const agent = String(n.userAgent || '');
    const iPad = n.platform === 'MacIntel' && Number(n.maxTouchPoints) > 1;
    const ios = /iPad|iPhone|iPod/.test(agent) || iPad;
    const mobile = ios || Boolean(n.userAgentData && n.userAgentData.mobile) || /Android|Mobile/.test(agent);
    // Brave answers with invented numbers to stop tracking, so they say nothing.
    const memory = (!n.brave && Number(n.deviceMemory)) || null;
    const cores = (!n.brave && Number(n.hardwareConcurrency)) || null;
    const result = { mobile, ios, memory, cores };
    if (mobile) return { ...result, tier: 'low' };
    // Strong numbers settle it. Otherwise the graphics card has a say, because
    // several browsers report less memory and fewer cores than there are.
    if (cores >= 8 && (!memory || memory >= 8)) return { ...result, tier: 'high' };
    const name = typeof gpu === 'function' ? gpu() : gpu || '';
    if (STRONG_GPU.test(name)) return { ...result, tier: 'high' };
    const few = Boolean(cores && cores <= 4);
    if ((cores && cores <= 2) || (few && memory && memory <= 4) || (few && SOFTWARE_GPU.test(name))) return { ...result, tier: 'low' };
    return { ...result, tier: 'medium' };
  }

  // "ANGLE (AMD, AMD Radeon RX 6600 (0x000073FF) Direct3D11 ...)" -> "AMD Radeon RX 6600"
  function cleanGpuName(raw) {
    const inside = /^ANGLE \(([^,]+), ([\s\S]+)$/.exec(raw);
    const name = (inside ? inside[2] : raw).replace(/^ANGLE Metal Renderer: /, '').replace(/\s*(?:\(0x|Direct3D|OpenGL|\bvs_|, D3D|, Unspecified|, or similar).*$/i, '').replace(/\((?:R|TM)\)/g, '').replace(/\s+/g, ' ').trim();
    return name.slice(0, 60);
  }

  // Making a WebGL context is the only way to read the name, so it is done once
  // and only when somebody needs it.
  let graphicsName = null;
  function graphics() {
    if (graphicsName !== null) return graphicsName;
    graphicsName = '';
    try {
      const gl = root.document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: false });
      const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
      graphicsName = cleanGpuName(String((info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || (gl && gl.getParameter(gl.RENDERER)) || ''));
      const release = gl && gl.getExtension('WEBGL_lose_context');
      if (release) release.loseContext();
      if (/^(?:WebKit WebGL|Mozilla)$/.test(graphicsName)) graphicsName = '';
    } catch (error) {}
    return graphicsName;
  }

  // Megabytes of audio the undo history may keep, and how much decoded audio is
  // reasonable to open before warning.
  function budgetsFor(profile, lite) {
    if (profile.ios) return { history: 48 * MB, singleStep: 130 * MB, audioWarning: 230 * MB, aiSeconds: 300 };
    if (profile.mobile) return { history: 64 * MB, singleStep: 180 * MB, audioWarning: 330 * MB, aiSeconds: 300 };
    if (lite || profile.tier === 'low') return { history: 96 * MB, singleStep: 240 * MB, audioWarning: 480 * MB, aiSeconds: 420 };
    return { history: 256 * MB, singleStep: 700 * MB, audioWarning: 1400 * MB, aiSeconds: 600 };
  }

  const measured = detect(null, graphics);
  // The person can correct what the browser reports.
  let power = 'auto';
  try { const saved = localStorage.getItem(POWER_KEY); if (['low', 'medium', 'high'].includes(saved)) power = saved; } catch (error) {}
  const listeners = [];
  let mode = 'auto';
  try { const saved = localStorage.getItem(KEY); if (['auto', 'on', 'off'].includes(saved)) mode = saved; } catch (error) {}
  // A crash or a freeze during heavy work turns the mode on for this visit.
  let forced = false;

  // The last few problems, for Settings, Diagnostics. They never leave the page.
  const errors = [];
  function logError(text) { errors.push({ text: String(text).slice(0, 300), at: Date.now() }); if (errors.length > 20) errors.shift(); }
  if (root.addEventListener) {
    root.addEventListener('error', (event) => { if (event.message) logError(event.message); });
    root.addEventListener('unhandledrejection', (event) => { const reason = event.reason; if (reason && !reason.cancelled) logError(reason.message || reason); });
  }

  const api = {
    errors,
    logError,
    detect,
    cleanGpuName,
    graphics,
    get softwareGraphics() { return SOFTWARE_GPU.test(graphics()); },
    budgetsFor,
    get profile() { return power === 'auto' ? measured : { ...measured, tier: power }; },
    get crashed() { return forced; },
    get power() { return power; },
    setPower(next) {
      if (!['auto', 'low', 'medium', 'high'].includes(next)) return;
      power = next;
      forced = false;
      try { localStorage.setItem(POWER_KEY, next); } catch (error) {}
      apply();
    },
    get mode() { return mode; },
    get lite() { return mode === 'on' || forced || (mode === 'auto' && api.profile.tier === 'low'); },
    get budgets() { return budgetsFor(api.profile, api.lite); },
    set(next) {
      if (!['auto', 'on', 'off'].includes(next)) return;
      mode = next;
      forced = false;
      try { localStorage.setItem(KEY, next); } catch (error) {}
      apply();
    },
    // A strong computer keeps its look: one failure does not make it weak.
    forceLite() {
      if (!forced && api.profile.tier !== 'high') { forced = true; apply(); }
      return forced;
    },
    onChange(listener) { listeners.push(listener); },
    // Asked only when the AI panel needs it: requesting an adapter wakes the GPU.
    gpu() {
      if (!api.gpuPromise) {
        api.gpuPromise = (async () => {
          try {
            const adapter = nav.gpu && await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
            if (!adapter) return null;
            const info = adapter.info || {};
            if (adapter.isFallbackAdapter || info.isFallbackAdapter) return null;
            return { name: [info.vendor, info.architecture].filter(Boolean).join(' '), maxBuffer: adapter.limits.maxStorageBufferBindingSize, f16: adapter.features.has('shader-f16') };
          } catch (error) { return null; }
        })();
      }
      return api.gpuPromise;
    },
  };

  // Liquid Glass is for the full look only. In Performance Mode nothing keeps a
  // glass layer: styles.css paints the same elements in solid colours, and only
  // the library's plain slider and switch behaviour stays.
  let started = false;
  let watcher = null;
  const each = (scope, selector, run) => { if (scope.matches && scope.matches(selector)) run(scope); if (scope.querySelectorAll) scope.querySelectorAll(selector).forEach(run); };
  function flatten(scope) {
    const { components, destroy } = root.LiquidGlass;
    each(scope, '.lg-slider', components.slider);
    each(scope, '.lg-switch', components.switch);
    each(scope, '.lg-ready', destroy);
  }
  function glass(lite) {
    if (!root.LiquidGlass) return;
    if (watcher) { watcher.disconnect(); watcher = null; }
    if (!lite) {
      root.LiquidGlass.init({ mode: 'auto' });
      root.document.querySelectorAll('.lg-slider-knob:not(.lg-ready), .lg-switch-knob:not(.lg-ready)').forEach((knob) => root.LiquidGlass.apply(knob, { variant: 'clear', refraction: 3, magnify: 1.15 }));
      return;
    }
    flatten(root.document);
    watcher = new root.MutationObserver((changes) => changes.forEach(({ addedNodes }) => addedNodes.forEach((node) => { if (node.nodeType === 1 && node.isConnected) flatten(node); })));
    watcher.observe(root.document.body, { childList: true, subtree: true });
  }

  function apply() {
    const lite = api.lite;
    const html = root.document && root.document.documentElement;
    if (html) {
      html.classList.toggle('perf-lite', lite);
      if (started) glass(lite);
    }
    listeners.forEach((listener) => listener(lite));
  }

  root.AudioEditorDevice = api;
  if (root.document) {
    apply();
    // Someone who works in the studio should not see the other editor first.
    try { if (localStorage.getItem('audio-editor-environment') === 'studio' && !/[#&](?:use|preset|mode=simple)/.test(root.location.hash)) root.document.documentElement.classList.add('studio-wait'); } catch (error) {}
    // The glass starts here, once its script is in, and only when it is used.
    root.document.addEventListener('DOMContentLoaded', () => { started = true; glass(api.lite); });
  }
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

'use strict';

// What this device can handle, and the Performance Mode that follows from it.
// Loaded in <head> on both pages, before the first paint. Browsers only give
// rough numbers (Safari and Firefox do not report memory at all), so budgets
// are deliberately careful and everything can be changed in Settings.
(function (root) {
  const KEY = 'audio-editor-performance';
  const nav = root.navigator || {};
  const MB = 1024 * 1024;

  function detect(source) {
    const n = source || nav;
    const agent = String(n.userAgent || '');
    const iPad = n.platform === 'MacIntel' && Number(n.maxTouchPoints) > 1;
    const ios = /iPad|iPhone|iPod/.test(agent) || iPad;
    const mobile = ios || Boolean(n.userAgentData && n.userAgentData.mobile) || /Android|Mobile/.test(agent);
    const memory = Number(n.deviceMemory) || null;
    const cores = Number(n.hardwareConcurrency) || null;
    let tier = 'high';
    if (mobile) tier = 'low';
    else if ((memory && memory <= 4) || (cores && cores <= 2)) tier = 'low';
    else if ((memory && memory < 8) || (cores && cores <= 4) || (!memory && !cores)) tier = 'medium';
    return { mobile, ios, memory, cores, tier };
  }

  // Megabytes of audio the undo history may keep, and how much decoded audio is
  // reasonable to open before warning.
  function budgetsFor(profile, lite) {
    if (profile.ios) return { history: 48 * MB, singleStep: 130 * MB, audioWarning: 230 * MB, aiSeconds: 300 };
    if (profile.mobile) return { history: 64 * MB, singleStep: 180 * MB, audioWarning: 330 * MB, aiSeconds: 300 };
    if (lite || profile.tier === 'low') return { history: 96 * MB, singleStep: 240 * MB, audioWarning: 480 * MB, aiSeconds: 420 };
    return { history: 256 * MB, singleStep: 700 * MB, audioWarning: 1400 * MB, aiSeconds: 600 };
  }

  const profile = detect();
  const listeners = [];
  let mode = 'auto';
  try { const saved = localStorage.getItem(KEY); if (['auto', 'on', 'off'].includes(saved)) mode = saved; } catch (error) {}
  // A crash or a freeze during heavy work turns the mode on for this visit.
  let forced = false;

  const api = {
    detect,
    budgetsFor,
    profile,
    get mode() { return mode; },
    get lite() { return mode === 'on' || (mode === 'auto' && (forced || profile.tier === 'low')); },
    get budgets() { return budgetsFor(profile, api.lite); },
    set(next) {
      if (!['auto', 'on', 'off'].includes(next)) return;
      mode = next;
      try { localStorage.setItem(KEY, next); } catch (error) {}
      apply();
    },
    forceLite() { if (!forced) { forced = true; apply(); } },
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

  function apply() {
    const lite = api.lite;
    const html = root.document && root.document.documentElement;
    if (html) {
      html.classList.toggle('perf-lite', lite);
      // Glass becomes a flat surface: no live blur or refraction to repaint.
      if (root.LiquidGlass) {
        root.LiquidGlass.defaults.mode = lite ? 'fallback' : 'auto';
        root.document.querySelectorAll('.lg-ready').forEach((node) => { const glass = root.LiquidGlass.get(node); if (glass) glass.update({ mode: lite ? 'fallback' : 'auto' }); });
      }
    }
    listeners.forEach((listener) => listener(lite));
  }

  root.AudioEditorDevice = api;
  if (root.document) {
    apply();
    // The glass starts here, once its script is in, with the right mode.
    root.document.addEventListener('DOMContentLoaded', () => { if (root.LiquidGlass) root.LiquidGlass.init({ mode: api.lite ? 'fallback' : 'auto' }); });
  }
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

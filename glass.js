'use strict';

// Liquid Glass, an option in Settings that is off by default. While it is off
// nothing here is downloaded and the page keeps its solid look. While it is on,
// two libraries share the work. vendor/liquid-glass-2.0.0 lays a glass layer
// inside every `.solid` element, which the browser composes by itself.
// vendor/liquid-glass-0.1.3 (Glass HQ) draws the lens that the thumb of a slider
// or a switch turns into, with the measures, springs and optics of iOS. It reads
// the whole page for each frame, so it is only there while a thumb is held.
// Turning the option off takes everything away again without a reload.
// Performance Mode always wins.
(function (root) {
  const KEY = 'audio-editor-glass';
  const FILES = ['vendor/liquid-glass-2.0.0/liquid-glass.css?v=1', 'glass.css?v=3', 'vendor/liquid-glass-2.0.0/liquid-glass.js?v=1'];
  // The lens of sliders and switches: Glass HQ's own renderer (WebGL2).
  const LENS = 'vendor/liquid-glass-0.1.3/liquid-glass.js?v=1';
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
      loadLens();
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

  // ---------------- Sliders and switches ----------------
  let lib = null;
  function loadLens() {
    // Without WebGL2 the thumbs stay the plain white ones of glass.css.
    if (lib || !root.OffscreenCanvas || !doc.createElement('canvas').getContext('webgl2')) return;
    import(new URL(LENS, base).href).then((module) => { module.theEngine(); lib = module; }).catch(() => {});
  }

  // iOS's slider: its thumb at rest and lifted, for a control 34 pixels high.
  const REST = [37, 24];
  const LIFTED = [57.35, 37.2];
  const SLIDERS = '.slider > input[type="range"], .st-slider > input[type="range"]';
  const part = (name, parent) => { const node = doc.createElement('span'); node.className = name; if (parent) parent.append(node); return node; };
  let held = null;

  // Lays a copy of the control over the real one, which stays there unseen and
  // keeps the pointer, the keyboard and the value.
  function cast(real, className) {
    const control = part(className);
    control.setAttribute('aria-hidden', 'true');
    control.style.cssText = `left:${real.offsetLeft}px;top:${real.offsetTop}px;width:${real.offsetWidth}px;height:${real.offsetHeight}px`;
    return control;
  }

  function holdSlider(input, event) {
    const { Lens, Spring, band, clamp, mix, pullOf, theEngine } = lib;
    const engine = theEngine();
    const upright = Boolean(input.closest('.vertical'));
    const size = parseFloat(root.getComputedStyle(input).getPropertyValue('--thumb')) / REST[0] || 1;
    const rest = REST.map((value) => value * size);
    const lifted = LIFTED.map((value) => value * size);
    const control = cast(input, `glass-slider${upright ? ' upright' : ''}`);
    const track = part('glass-track', control);
    const fill = part('glass-fill', track);
    const thumb = part('glass-thumb', control);
    const long = upright ? input.offsetHeight : input.offsetWidth;
    const wide = upright ? input.offsetWidth : input.offsetHeight;
    const line = parseFloat(root.getComputedStyle(input).getPropertyValue('--line')) || 6;
    const min = Number(input.min) || 0;
    const max = input.max === '' ? 100 : Number(input.max);
    const share = () => (max > min ? (Number(input.value) - min) / (max - min) : 0);
    // The studio's fill grows from zero, wherever zero is.
    const zero = input.closest('.st-slider') && min < 0 && max > 0 ? -min / (max - min) : 0;
    const box = input.getBoundingClientRect();
    const place = ({ clientX, clientY }) => ((upright ? box.bottom - clientY : clientX - box.left) - rest[0] / 2) / (long - rest[0]);
    const start = share();
    const grabbed = Math.abs(place(event) - start) * (long - rest[0]) <= rest[0] / 2 ? place(event) - start : 0;
    const at = new Spring(start, [0.4, 1]);
    const pull = pullOf(event);
    let pointer = null; // where the pointer wants it, past the ends too
    let down = true;

    input.after(control);
    input.classList.add('glass-held');
    const lens = new Lens(engine, { material: 'thumb', control, pill: thumb });
    const move = (next) => { if (next.pointerId !== event.pointerId) return; pointer = next.shiftKey ? null : place(next) - grabbed; engine.animate(tick); };
    const release = (next) => { if (next.pointerId !== event.pointerId) return; down = false; lens.lower(); engine.animate(tick); };

    // The same steps as the library's own slider. The value comes from the real
    // input, so steps, precise dragging and keys all hold.
    function tick(step) {
      if (held !== end) return false;
      const value = share();
      const beyond = down && pointer !== null && ((value >= 1 && pointer > 1) || (value <= 0 && pointer < 0));
      const target = beyond ? pointer : value;
      if (target !== at.target) at.to(target, [0.4, down ? 1 : 0.8]);
      const moving = at.step(step, 1e-4);
      const inside = clamp(at.value);
      const give = band((at.value - inside) * long, pull);
      const length = long + 0.73 * Math.abs(give);
      const from = (long - length) / 2 + 0.77 * give;
      const spot = (value1) => from + (length - rest[0]) * value1 + rest[0] / 2;
      const thin = mix(line, line / 3, clamp(Math.abs(give) / 12));
      const [low, high] = zero ? [Math.min(zero, inside), Math.max(zero, inside)] : [0, inside];
      const begin = zero ? spot(low) - from : 0;
      const set = (node, offset, extent) => { node.style[upright ? 'bottom' : 'left'] = `${offset}px`; node.style[upright ? 'height' : 'width'] = `${Math.max(0, extent)}px`; };
      set(track, from, length); track.style[upright ? 'width' : 'height'] = `${thin}px`;
      // Near the ends the fill runs to the end of the track, or leaves it empty.
      const edge = inside <= 0.02 ? inside / 0.02 : inside >= 0.98 ? 2 - (1 - inside) / 0.02 : 1;
      set(fill, begin, zero ? spot(high) - from - begin : (length - rest[0]) * inside + rest[0] / 2 * edge);
      const along = spot(inside);
      const turn = ([x, y]) => (upright ? [y, x] : [x, y]);
      lens.place(upright ? { x: wide / 2, y: long - along } : { x: along, y: wide / 2 }, turn(rest), turn(lifted));
      const working = lens.step(step);
      if (!input.isConnected || (!down && !lens.lifted && !moving && !working)) { end(); return false; }
      return working || moving || down;
    }
    function end() {
      if (held !== end) return;
      held = null;
      root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', release); root.removeEventListener('pointercancel', release);
      lens.remove(); control.remove(); input.classList.remove('glass-held');
    }
    held = end;
    root.addEventListener('pointermove', move, { passive: true }); root.addEventListener('pointerup', release); root.addEventListener('pointercancel', release);
    lens.lift();
    engine.animate(tick);
  }

  function holdSwitch(label, event) {
    const input = label.querySelector('input');
    if (!input || input.disabled) return;
    const control = cast(input, 'glass-switch');
    control.setAttribute('data-lg-switch', '');
    const track = part('', control); track.setAttribute('data-lg-track', '');
    const fill = part('', track); fill.setAttribute('data-lg-fill', '');
    const thumb = part('', control); thumb.setAttribute('data-lg-thumb', '');
    label.append(control);
    label.classList.add('glass-held');
    let timer = 0;
    // The library's own switch decides, by tap or by pull. The real checkbox is
    // pressed for it, and the click that follows the pointer is left out.
    const motion = new lib.SwitchMotion(lib.theEngine(), { control, pill: thumb, fill }, input.checked, (on) => { if (input.checked !== on) input.click(); });
    const swallow = (click) => { if (click.detail > 0) { click.preventDefault(); click.stopPropagation(); } };
    const release = (next) => { if (next.pointerId === event.pointerId && !timer) timer = setTimeout(end, 1400); };
    function end() {
      if (held !== end) return;
      held = null; clearTimeout(timer);
      label.removeEventListener('click', swallow, true); root.removeEventListener('pointerup', release); root.removeEventListener('pointercancel', release);
      motion.remove(); control.remove(); label.classList.remove('glass-held');
    }
    held = end;
    label.addEventListener('click', swallow, true); root.addEventListener('pointerup', release); root.addEventListener('pointercancel', release);
    control.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId, pointerType: event.pointerType }));
  }

  function hold(event) {
    if (!lib || event.button || !event.isTrusted || !event.target.closest) return;
    const input = event.target.closest(SLIDERS);
    const label = !input && event.target.closest('.toggle-switch');
    if (!label && (!input || input.disabled)) return;
    if (held) held();
    if (input) holdSlider(input, event); else holdSwitch(label, event);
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
    doc.addEventListener('pointerdown', hold, true);
  }
  // `media` switches a style sheet at once; `disabled` would load it again.
  function stop() {
    running = false;
    watcher.disconnect();
    still.forEach((query) => query.removeEventListener('change', refresh));
    doc.removeEventListener('pointerdown', hold, true);
    if (held) held();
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

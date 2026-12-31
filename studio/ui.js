'use strict';

// Small pieces of interface shared by every panel of the studio. Text is
// written in English and translated by i18n.js when it reaches the page.
(function (root) {
  const document = root.document;

  // el('button.name', { onclick, title, ... }, children)
  function el(tag, props, ...children) {
    const [name, ...classes] = tag.split('.');
    const node = document.createElement(name || 'div');
    if (classes.length) node.className = classes.join(' ');
    Object.entries(props || {}).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (key === 'style') Object.entries(value).forEach(([name_, v]) => node.style.setProperty(name_, v));
      else if (key === 'data') Object.assign(node.dataset, value);
      else if (key === 'text') node.textContent = value;
      else if (key in node && !['list', 'type', 'translate', 'role'].includes(key)) node[key] = value;
      else node.setAttribute(key, value === true ? '' : value);
    });
    children.flat(Infinity).forEach((child) => { if (child !== null && child !== undefined && child !== false) node.append(child); });
    if (name === 'button' && !node.hasAttribute('type')) node.type = 'button';
    return node;
  }

  // Lucide icons, drawn from the shared list.
  const icon = (name) => { const holder = document.createElement('i'); holder.innerHTML = root.AudioEditorIcons.svg(name); return holder.firstChild; };
  const button = (label, onclick, props) => el(`button.${(props && props.kind) || 'st-btn'}`, { onclick, ...(props || {}), kind: undefined, icon: undefined }, props && props.icon ? icon(props.icon) : null, label ? el('span', { text: label }) : null);
  const iconButton = (name, label, onclick, props) => el('button.st-icon', { onclick, title: label, 'aria-label': label, ...(props || {}) }, icon(name));
  const press = (node, on) => { node.setAttribute('aria-pressed', String(Boolean(on))); };

  // A labelled slider. `log` spreads frequencies evenly by octave. Double-click
  // or Delete goes back to the default.
  function slider(options) {
    const { min, max, log } = options;
    const toPosition = (value) => (log ? Math.log(value / min) / Math.log(max / min) * 1000 : value);
    const fromPosition = (position) => { const value = log ? min * (max / min) ** (position / 1000) : position; const step = options.step || 1; return Math.min(max, Math.max(min, Math.round(value / step) * step)); };
    const input = el('input', { type: 'range', min: log ? 0 : min, max: log ? 1000 : max, step: log ? 1 : options.step || 1, 'aria-label': options.label });
    const output = el('output', { translate: options.words ? undefined : 'no' });
    const node = el(`label.st-slider${options.className ? `.${options.className}` : ''}`, {}, el('span.st-slider-head', {}, options.hideLabel ? null : el('span', { text: options.label }), output), input);
    let value = options.value;
    const paint = () => {
      const share = (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100;
      const origin = min < 0 && max > 0 && !log ? -min / (max - min) * 100 : 0;
      input.style.setProperty('--from', `${Math.min(share, origin)}%`); input.style.setProperty('--to', `${Math.max(share, origin)}%`);
      const text = options.format ? options.format(value) : String(value);
      output.textContent = text; input.setAttribute('aria-valuetext', text);
    };
    node.set = (next) => { if (next === value && node.ready) return; value = next; node.ready = true; input.value = String(toPosition(next)); paint(); };
    const change = (next, done) => { value = next; paint(); options.onInput(next, done); };
    input.addEventListener('input', () => change(fromPosition(Number(input.value)), false));
    input.addEventListener('change', () => change(fromPosition(Number(input.value)), true));
    const reset = () => { if (options.reset === undefined) return; input.value = String(toPosition(options.reset)); change(options.reset, true); };
    input.addEventListener('dblclick', reset);
    input.addEventListener('keydown', (event) => { if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); reset(); } });
    node.input = input;
    node.set(options.value);
    return node;
  }

  // A text box that only reports valid values. parse returns null for invalid.
  function field(options) {
    const input = el('input', { type: 'text', 'aria-label': options.label, spellcheck: false, autocomplete: 'off', translate: 'no', maxlength: options.maxlength || 40, inputmode: options.inputmode });
    const node = el('label.st-field', {}, options.hideLabel ? null : el('span', { text: options.label }), input);
    let shown = '';
    const commit = () => {
      if (input.value === shown) return;
      const value = options.parse ? options.parse(input.value) : input.value.trim() || null;
      if (value === null) { input.value = shown; return; }
      options.onCommit(value);
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (event) => { event.stopPropagation(); if (event.key === 'Enter') { commit(); input.blur(); } else if (event.key === 'Escape') { input.value = shown; input.blur(); } });
    node.set = (text) => { shown = String(text); if (document.activeElement !== input) input.value = shown; };
    node.input = input;
    node.set(options.value === undefined ? '' : options.value);
    return node;
  }

  // options: [[value, label, translate?]] or groups { label, options }
  function select(options) {
    const input = el('select', { 'aria-label': options.label, onchange: () => options.onChange(input.value) });
    const node = el('label.st-field', {}, options.hideLabel ? null : el('span', { text: options.label }), input);
    let made = '';
    node.fill = (list) => {
      const key = JSON.stringify(list);
      if (key === made) return;
      made = key;
      const option = ([value, label, own]) => el('option', { value, text: label, translate: own ? 'no' : undefined });
      input.replaceChildren(...list.map((item) => (Array.isArray(item) ? option(item) : el('optgroup', { label: item.label }, item.options.map(option)))));
    };
    node.set = (value) => { input.value = value; };
    node.input = input;
    node.fill(options.options || []);
    if (options.value !== undefined) node.set(options.value);
    return node;
  }

  function toggle(label, onChange, checked) {
    const input = el('input', { type: 'checkbox', checked: Boolean(checked), onchange: () => onChange(input.checked) });
    const node = el('label.st-check', {}, input, el('span', { text: label }));
    node.set = (value) => { input.checked = Boolean(value); };
    return node;
  }

  // ---------------- Menus ----------------
  // items: [{ label, key, run, enabled, checked, danger, items } | '-' | { title }]
  let openMenu = null;
  function closeMenu() { if (openMenu) { const { node, back } = openMenu; openMenu = null; node.remove(); document.removeEventListener('pointerdown', outside, true); if (back && back.isConnected) { back.setAttribute('aria-expanded', 'false'); if (node.contains(document.activeElement) || document.activeElement === document.body) back.focus({ preventScroll: true }); } } }
  function outside(event) { if (openMenu && !openMenu.node.contains(event.target)) { const same = openMenu.back && openMenu.back.contains(event.target); if (!same) closeMenu(); } }

  function menu(items, at) {
    const again = openMenu && openMenu.back && openMenu.back === at.anchor;
    closeMenu();
    if (again && !at.replace) return null;
    const node = el('div.st-menu', { role: 'menu', tabIndex: -1 });
    items.forEach((item) => {
      if (!item) return;
      if (item === '-') { node.append(el('hr')); return; }
      if (item.title) { node.append(el('p', { text: item.title })); return; }
      const row = el('button', { role: item.checked === undefined ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': item.checked === undefined ? undefined : String(Boolean(item.checked)), disabled: item.enabled === false, onclick: () => { closeMenu(); item.run(); } },
        item.icon ? el(`span.st-menu-tick.${item.icon}`, {}, icon(item.icon)) : el('span.st-menu-tick', { text: item.checked ? '\u2713' : '' }), el('span', { text: item.label, translate: item.own ? 'no' : undefined }), item.key ? el('kbd', { text: item.key, translate: 'no' }) : null);
      if (item.danger) row.classList.add('danger');
      node.append(row);
    });
    document.body.append(node);
    const box = at.anchor ? at.anchor.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y };
    const width = node.offsetWidth; const height = node.offsetHeight;
    const above = box.bottom + height + 8 > root.innerHeight && box.top > height;
    node.style.left = `${Math.max(8, Math.min(root.innerWidth - width - 8, at.right ? box.right - width : box.left))}px`;
    node.style.top = `${Math.max(8, above ? box.top - height - 4 : Math.min(root.innerHeight - height - 8, box.bottom + 4))}px`;
    if (at.anchor) at.anchor.setAttribute('aria-expanded', 'true');
    openMenu = { node, back: at.anchor };
    document.addEventListener('pointerdown', outside, true);
    node.addEventListener('keydown', (event) => {
      const rows = [...node.querySelectorAll('button:not(:disabled)')]; const index = rows.indexOf(document.activeElement);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); rows[(index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].focus(); }
      else if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); closeMenu(); }
      event.stopPropagation();
    });
    const first = node.querySelector('button:not(:disabled)'); (first || node).focus({ preventScroll: true });
    return node;
  }

  // ---------------- Dialogs ----------------
  // Resolves to the value of the button that closed it, '' when dismissed.
  function dialog(options) {
    const actions = el('div.dialog-actions', {}, (options.actions || [['ok', 'Done', true]]).map(([value, label, main]) => el(`button.${main ? 'dialog-primary' : 'dialog-secondary'}`, { type: 'submit', value, text: label })));
    const node = el(`dialog.app-dialog.st-dialog${options.wide ? '.wide' : ''}`, { 'aria-label': options.title }, el('form', { method: 'dialog' }, el('h2', { text: options.title }), options.text ? el('p', { text: options.text }) : null, options.body, actions));
    document.body.append(node);
    node.addEventListener('click', (event) => { if (event.target === node) node.close(''); });
    node.addEventListener('keydown', (event) => {
      event.stopPropagation();
      // Enter in a field means the main button; the browser would press the
      // first one, which is Cancel.
      if (event.key === 'Enter' && !event.isComposing && event.target.matches('input:not([type="checkbox"])')) { const main = actions.querySelector('.dialog-primary'); if (main) { event.preventDefault(); event.target.blur(); main.click(); } }
    });
    node.showModal();
    const focus = node.querySelector('[autofocus]') || node.querySelector('.dialog-primary'); if (focus) { focus.focus(); if (focus.select) focus.select(); }
    const done = new Promise((resolve) => node.addEventListener('close', () => { node.remove(); resolve(node.returnValue); }, { once: true }));
    done.close = (value) => node.close(value || '');
    done.node = node; done.actions = actions;
    return done;
  }

  async function ask(title, value, action) {
    const input = el('input', { type: 'text', value, maxlength: 80, autocomplete: 'off', autofocus: true, translate: 'no', 'aria-label': title });
    const answer = await dialog({ title, body: el('div.st-field.st-ask', {}, input), actions: [['', 'Cancel'], ['ok', action || 'Save', true]] });
    return answer === 'ok' && input.value.trim() ? input.value.trim() : null;
  }

  // ---------------- Canvas ----------------
  // Matches the bitmap to the size on screen. Returns the 2D context in CSS pixels.
  function canvasOf(canvas, limit) {
    const width = canvas.clientWidth; const height = canvas.clientHeight; const scale = Math.min(root.devicePixelRatio || 1, limit || 2);
    const w = Math.max(1, Math.round(width * scale)); const h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const context = canvas.getContext('2d'); context.setTransform(scale, 0, 0, scale, 0, 0); context.clearRect(0, 0, width, height);
    return { context, width, height };
  }

  // Theme colours for drawing, looked up again when the theme or preset changes.
  let palette = null;
  // Animated colours come back as rgb(); drawing wants #rrggbb.
  function hex(value, fallback) { if (/^#[0-9a-f]{6}$/i.test(value)) return value; const parts = /^rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(value); return parts ? `#${parts.slice(1, 4).map((part) => Math.round(Number(part)).toString(16).padStart(2, '0')).join('')}` : fallback; }
  function colors() {
    if (!palette) {
      const style = root.getComputedStyle(document.documentElement); const get = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
      const dark = document.documentElement.dataset.theme !== 'light';
      palette = { dark, text: get('--text', '#ece8e1'), muted: get('--text-muted', '#9a9ea9'), faint: get('--text-faint', '#6c717d'), bg: get('--bg', '#121318'), lane: dark ? 'rgba(18,19,24,.5)' : 'rgba(255,255,255,.62)', laneOther: dark ? 'rgba(24,26,32,.55)' : 'rgba(246,247,250,.62)', line: dark ? 'rgba(236,232,225,.07)' : 'rgba(23,25,31,.08)', strong: dark ? 'rgba(236,232,225,.16)' : 'rgba(23,25,31,.18)', primary: hex(get('--vibe-primary', ''), '#8b5cf6'), secondary: hex(get('--vibe-secondary', ''), '#22d3ee'), font: get('--font-body', 'sans-serif') };
    }
    return palette;
  }
  new root.MutationObserver(() => { palette = null; api.onPalette.forEach((listener) => listener()); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'] });

  // Follows a pointer until it is released. move and end get the event.
  function drag(event, move, end) {
    const target = event.currentTarget || event.target; const { pointerId } = event;
    try { target.setPointerCapture(pointerId); } catch (error) {}
    const onMove = (next) => { if (next.pointerId === pointerId) move(next); };
    const onEnd = (next) => { if (next.pointerId !== pointerId) return; ['pointermove', 'pointerup', 'pointercancel'].forEach((name) => target.removeEventListener(name, name === 'pointermove' ? onMove : onEnd)); if (end) end(next, next.type === 'pointercancel'); };
    target.addEventListener('pointermove', onMove); target.addEventListener('pointerup', onEnd); target.addEventListener('pointercancel', onEnd);
  }

  const api = { el, icon, button, iconButton, press, slider, field, select, toggle, menu, closeMenu, dialog, ask, canvasOf, colors, drag, onPalette: [] };
  root.StudioUi = api;
})(window);

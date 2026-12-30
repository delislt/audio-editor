'use strict';

// Hold Shift while dragging any slider to move it ten times finer. The browser
// puts the thumb under the pointer; from the first Shift until the button is
// released, this file decides the value instead, from how far the pointer went.
// It changes the value before any other listener reads it, so no slider needs
// to know about it.
(function (root) {
  const FINE = 0.1;
  // Value after moving `pixels` along a slider `travel` pixels long.
  const moved = (value, pixels, travel, min, max, fine) => Math.min(max, Math.max(min, value + pixels / Math.max(1, travel) * (max - min) * (fine ? FINE : 1)));
  if (typeof module === 'object' && module.exports) { module.exports = { moved, FINE }; return; }

  let drag = null;
  const number = (text, fallback) => (text === '' || !Number.isFinite(Number(text)) ? fallback : Number(text));
  const along = (event) => (drag.vertical ? -event.clientY : event.clientX);

  root.addEventListener('pointerdown', (event) => {
    const input = event.target;
    drag = null;
    if (event.button || !input.matches || !input.matches('input[type="range"]') || input.disabled) return;
    const box = input.getBoundingClientRect();
    const vertical = box.height > box.width;
    drag = { input, vertical, travel: Math.max(box.width, box.height) - Math.min(box.width, box.height), min: number(input.min, 0), max: number(input.max, 100), on: event.shiftKey, value: Number(input.value), at: 0 };
    drag.at = along(event);
  }, true);

  root.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const at = along(event);
    // Until Shift is first pressed the browser is in charge.
    if (!drag.on) { if (!event.shiftKey) return; drag.on = true; drag.value = Number(drag.input.value); drag.at = at; return; }
    drag.value = moved(drag.value, at - drag.at, drag.travel, drag.min, drag.max, event.shiftKey);
    drag.at = at;
  }, true);

  const settle = (event) => { if (drag && drag.on && event.target === drag.input) drag.input.value = String(drag.value); };
  root.addEventListener('input', settle, true);
  root.addEventListener('change', (event) => { settle(event); if (drag && event.target === drag.input) drag = null; }, true);
  // `change` comes after the button is released, when it comes at all.
  ['pointerup', 'pointercancel'].forEach((name) => root.addEventListener(name, () => { const old = drag; setTimeout(() => { if (drag === old) drag = null; }, 60); }, true));
})(typeof window !== 'undefined' ? window : globalThis);

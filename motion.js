(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AudioEditorMotion = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  // Interface transitions. Each helper sets the final state straight away and
  // only decorates it, so nothing depends on an animation finishing. With
  // Reduce Motion on, only the final state is applied.

  const SPRING = 'cubic-bezier(.2,.9,.25,1.15)';
  const SMOOTH = 'cubic-bezier(.22,.8,.24,1)';

  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
  function smoothstep(value) { const t = clamp(value, 0, 1); return t * t * (3 - 2 * t); }

  function canAnimate(element) {
    if (!element || typeof element.animate !== 'function') return false;
    return !(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // ---------------- Pure helpers (tested under Node) ----------------

  // Pairs the letters two labels share, in order (longest common subsequence).
  function matchLetters(from, to) {
    const a = Array.from(from);
    const b = Array.from(to);
    const table = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
    const pairs = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { pairs.push([i, j]); i++; j++; }
      else if (table[i + 1][j] >= table[i][j + 1]) i++;
      else j++;
    }
    return pairs;
  }

  // Aligns two readouts on the decimal point (or the end of the number), so
  // "9.5 dB" to "10.5 dB" only rolls the digits that changed.
  function odometerCells(from, to) {
    const anchor = (text) => {
      const point = text.indexOf('.');
      if (point >= 0) return point;
      const match = /\d(?!.*\d)/.exec(text);
      return match ? match.index + 1 : text.length;
    };
    const shift = anchor(from) - anchor(to);
    return Array.from(to, (char, index) => {
      const previous = from[index + shift] || '';
      return { char, previous, changed: previous !== char };
    });
  }

  function arcPoint(dx, dy, lift, t) {
    // quadratic curve from 0,0 to dx,dy whose control point sits above both ends
    const controlX = dx / 2;
    const controlY = Math.min(0, dy) - lift;
    return { x: 2 * (1 - t) * t * controlX + t * t * dx, y: 2 * (1 - t) * t * controlY + t * t * dy };
  }

  // Left and right edge of the genie funnel at height y (0 = source top,
  // 1 = target). bend goes from 0 (plain rectangle) to 1 (fully funnelled).
  function genieEdges(source, target, y, bend) {
    const mix = smoothstep(y) * bend;
    return {
      left: source.left + (target.left - source.left) * mix,
      right: source.right + (target.right - source.right) * mix,
    };
  }

  // ---------------- 2. Arc paths ----------------
  function flyArc(from, to, options) {
    const settings = options || {};
    if (!canAnimate(from) || !to) return;
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    if (!a.width || !b.width || b.bottom < 0 || b.top > root.innerHeight) return;
    const chip = root.document.createElement('span');
    chip.className = 'motion-chip';
    chip.setAttribute('aria-hidden', 'true');
    chip.textContent = settings.label || '';
    if (!settings.label) chip.innerHTML = '<i></i><i></i><i></i><i></i><i></i>';
    root.document.body.appendChild(chip);
    const size = chip.getBoundingClientRect();
    const startX = a.left + a.width / 2 - size.width / 2;
    const startY = a.top + a.height / 2 - size.height / 2;
    const dx = b.left + b.width / 2 - size.width / 2 - startX;
    const dy = b.top + b.height / 2 - size.height / 2 - startY;
    const lift = clamp(Math.hypot(dx, dy) * 0.35, 50, 140);
    chip.style.left = `${startX}px`;
    chip.style.top = `${startY}px`;
    const frames = [];
    for (let step = 0; step <= 24; step++) {
      const t = step / 24;
      const point = arcPoint(dx, dy, lift, t);
      const scale = t < 0.15 ? 0.6 + t / 0.15 * 0.4 : 1 - smoothstep((t - 0.6) / 0.4) * 0.6;
      frames.push({ transform: `translate(${point.x}px, ${point.y}px) scale(${scale})`, opacity: t > 0.92 ? 0 : 1 });
    }
    const flight = chip.animate(frames, { duration: 620, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'both' });
    const land = () => { chip.remove(); if (to.isConnected) to.animate([{ scale: '1' }, { scale: '1.09 .93' }, { scale: '.98 1.03' }, { scale: '1' }], { duration: 360, easing: 'ease-out' }); };
    flight.onfinish = land;
    flight.oncancel = () => chip.remove();
  }

  // ---------------- 3. Squash and stretch ----------------
  // The thumb moves with `translate`, so `transform` is free for the stretch in
  // flight and the squash on landing.
  function squashSwitch(input) {
    const label = input && input.closest('.toggle-switch');
    const knob = label && label.querySelector('i');
    if (!canAnimate(knob)) return;
    knob.animate([
      { transform: 'scale(1, 1)' },
      { transform: 'scale(1.26, .8)', offset: 0.28 },
      { transform: 'scale(.8, 1.14)', offset: 0.58 },
      { transform: 'scale(1.06, .97)', offset: 0.8 },
      { transform: 'scale(1, 1)' },
    ], { duration: 420, easing: 'ease-out' });
  }

  // ---------------- 4. Text morph ----------------
  const morphs = new WeakMap();
  function morphText(element, englishText) {
    if (!element) return;
    // Letters are animated one by one, so the translation has to come first.
    const text = root.AudioEditorI18n ? root.AudioEditorI18n.t(englishText) : englishText;
    const running = morphs.get(element);
    if (running) running();
    const previous = element.textContent;
    if (previous === text) return;
    if (!canAnimate(element) || !element.getClientRects().length) { element.textContent = text; return; }
    const range = root.document.createRange();
    const measure = () => {
      const node = element.firstChild;
      const origin = element.getBoundingClientRect();
      return Array.from({ length: node ? node.length : 0 }, (_, index) => {
        range.setStart(node, index); range.setEnd(node, index + 1);
        return range.getBoundingClientRect().left - origin.left;
      });
    };
    const oldWidth = element.getBoundingClientRect().width;
    const oldLeft = measure();
    element.textContent = text;
    const newWidth = element.getBoundingClientRect().width;
    const newLeft = measure();
    const pairs = matchLetters(previous, text);
    const kept = new Map(pairs.map(([i, j]) => [j, i]));
    const reused = new Set(pairs.map(([i]) => i));
    const layer = root.document.createElement('span');
    layer.className = 'motion-morph-layer';
    layer.setAttribute('aria-hidden', 'true');
    const add = (char, left) => {
      const letter = root.document.createElement('span');
      letter.textContent = char; letter.style.left = `${left}px`;
      layer.appendChild(letter);
      return letter;
    };
    element.classList.add('motion-morphing');
    element.dataset.motionText = text;
    element.appendChild(layer);
    const animations = [];
    Array.from(previous).forEach((char, index) => {
      if (reused.has(index)) return;
      animations.push(add(char, oldLeft[index]).animate([{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(4px)' }], { duration: 140, fill: 'both' }));
    });
    Array.from(text).forEach((char, index) => {
      const letter = add(char, newLeft[index]);
      if (kept.has(index)) animations.push(letter.animate([{ transform: `translateX(${oldLeft[kept.get(index)] - newLeft[index]}px)` }, { transform: 'none' }], { duration: 340, easing: SMOOTH, fill: 'both' }));
      else animations.push(letter.animate([{ opacity: 0, filter: 'blur(4px)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 200, delay: 130, fill: 'both' }));
    });
    const width = element.animate([{ width: `${oldWidth}px` }, { width: `${newWidth}px` }], { duration: 340, easing: SMOOTH });
    let timer = 0;
    const finish = () => {
      clearTimeout(timer);
      morphs.delete(element);
      width.cancel();
      animations.forEach((animation) => animation.cancel());
      element.classList.remove('motion-morphing');
      delete element.dataset.motionText;
      element.textContent = text;
    };
    morphs.set(element, finish);
    timer = setTimeout(finish, 360);
  }

  // ---------------- 5. Stagger ----------------
  function stagger(elements, origin) {
    const visible = Array.from(elements).filter((element) => !element.hidden);
    if (!visible.length || !canAnimate(visible[0])) return;
    const start = origin && origin.getBoundingClientRect();
    const rects = visible.map((element) => element.getBoundingClientRect());
    visible.forEach((element, index) => {
      element.getAnimations().forEach((animation) => { if (animation.id === 'stagger') animation.cancel(); });
      let x = 0;
      let y = 14;
      if (start) {
        x = clamp((start.left + start.width / 2 - rects[index].left - rects[index].width / 2) * 0.12, -70, 70);
        y = -26;
      }
      const animation = element.animate([
        { opacity: 0, transform: `translate(${x}px, ${y}px) scale(.86)` },
        { opacity: 1, transform: 'none' },
      ], { duration: 380, delay: Math.min(index, 24) * 24, easing: SPRING, fill: 'backwards' });
      animation.id = 'stagger';
    });
  }

  // ---------------- 6. Genie effect ----------------
  // Draws the image one row at a time through a funnel that narrows into the
  // target. reverse pours it back out. Resolves when the drawing is done.
  function genie(image, target, reverse) {
    if (!canAnimate(image) || !target || !image.naturalWidth) return Promise.resolve();
    const box = image.getBoundingClientRect();
    const goal = target.getBoundingClientRect();
    if (!box.width || !goal.width) return Promise.resolve();
    const targetY = goal.top + goal.height / 2;
    if (targetY <= box.top + box.height * 0.5) return Promise.resolve();
    const middle = goal.left + goal.width / 2;
    const pad = 4;
    const left = Math.min(box.left, middle - 10) - pad;
    const width = Math.max(box.right, middle + 10) + pad - left;
    const height = Math.max(targetY, box.bottom) - box.top;
    const dpr = Math.min(root.devicePixelRatio || 1, 2);
    const canvas = root.document.createElement('canvas');
    canvas.className = 'motion-genie';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    Object.assign(canvas.style, { left: `${left}px`, top: `${box.top}px`, width: `${width}px`, height: `${height}px` });
    const context = canvas.getContext('2d');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const cropX = (image.naturalWidth - side) / 2;
    const cropY = (image.naturalHeight - side) / 2;
    // a bitmap copy, because the caller may revoke the image's URL right away
    const copy = root.document.createElement('canvas');
    copy.width = copy.height = Math.round(box.width * dpr);
    copy.getContext('2d').drawImage(image, cropX, cropY, side, side, 0, 0, copy.width, copy.height);
    const source = { left: box.left - left, right: box.right - left };
    const funnel = { left: middle - 7 - left, right: middle + 7 - left };
    const travel = targetY - box.top;
    const draw = (progress) => {
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const bend = smoothstep(progress / 0.45);
      const slide = Math.pow(clamp((progress - 0.22) / 0.78, 0, 1), 1.7) * travel;
      const last = Math.min(slide + box.height, height);
      for (let y = Math.floor(slide); y < last; y++) {
        const row = (y - slide) / box.height;
        if (row < 0 || row >= 1) continue;
        const edges = genieEdges(source, funnel, y / travel, bend);
        context.drawImage(copy, 0, row * copy.height, copy.width, Math.max(1, copy.height / box.height), edges.left, y, edges.right - edges.left, 1.35);
      }
    };
    root.document.body.appendChild(canvas);
    draw(reverse ? 1 : 0);
    return new Promise((resolve) => {
      const duration = 560;
      const begin = root.performance.now();
      const step = (now) => {
        const t = clamp((now - begin) / duration, 0, 1);
        draw(reverse ? 1 - t : t);
        if (t < 1) root.requestAnimationFrame(step);
        else { canvas.remove(); resolve(); }
      };
      root.requestAnimationFrame(step);
    });
  }

  // ---------------- 7. Icon swap ----------------
  // The CSS cross-fades stacked icons with blur; this only names the one shown.
  function swapIcon(stack, name) {
    if (stack && stack.dataset.show !== name) stack.dataset.show = name;
  }

  // ---------------- 8. Odometer ----------------
  function odometer(element, text) {
    if (!element) return;
    const next = String(text);
    const previous = element.textContent;
    if (previous === next) return;
    // Words go in whole: the translation needs them in one piece.
    if (/[A-Za-z]{4}/.test(next) || !canAnimate(element) || !previous || !element.getClientRects().length) { element.textContent = next; return; }
    const direction = (parseFloat(next) || 0) >= (parseFloat(previous) || 0) ? 1 : -1;
    element.textContent = '';
    odometerCells(previous, next).forEach((cell, index) => {
      if (!cell.changed || !/\d/.test(cell.char)) { element.appendChild(root.document.createTextNode(cell.char)); return; }
      const slot = root.document.createElement('span');
      slot.className = 'motion-digit';
      slot.dataset.previous = /\d/.test(cell.previous) ? cell.previous : '';
      slot.style.setProperty('--roll', String(direction));
      slot.style.setProperty('--digit', String(index));
      const digit = root.document.createElement('span');
      digit.textContent = cell.char;
      slot.appendChild(digit);
      element.appendChild(slot);
    });
  }

  return {
    arcPoint,
    flyArc,
    genie,
    genieEdges,
    matchLetters,
    morphText,
    odometer,
    odometerCells,
    squashSwitch,
    stagger,
    swapIcon,
  };
});

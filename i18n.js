'use strict';

// Interface languages. English in the page is the source; every other language
// is one file in locales/ that maps English text to its translation. Whatever
// text the editor puts on the page, from any file, passes through here, so no
// other file needs to know about languages. `{0}` in a key matches anything,
// such as a file name or a number, and the match is translated too if it can be.
// To add a language: add it to LANGUAGES and create locales/<code>.js.
// Names people wrote (files, presets) sit in elements with translate="no".
(function (root) {
  const KEY = 'audio-editor-language';
  const LANGUAGES = [
    { code: 'en', name: 'English', flag: 'gb' },
    { code: 'pt-BR', name: 'Portugu\u00eas (Brasil)', flag: 'br' },
  ];
  const ATTRIBUTES = ['aria-label', 'title', 'placeholder', 'alt', 'aria-valuetext', 'content', 'label'];
  const document = root.document;
  const base = document && document.currentScript ? document.currentScript.src : '';
  const dictionaries = { en: null };
  const listeners = [];
  let language = 'en';
  let exact = null;
  let patterns = [];
  let misses = new Set();

  const hasPlaceholder = (text) => /\{\d\}/.test(text);
  const escape = (text) => text.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');

  function compile(dictionary) {
    exact = new Map();
    patterns = [];
    misses = new Set();
    Object.entries(dictionary || {}).forEach(([key, value]) => {
      if (!hasPlaceholder(key)) { exact.set(key, value); return; }
      const order = [];
      const source = escape(key).replace(/\\\{(\d)\\\}/g, (match, index) => { order.push(Number(index)); return '([\\s\\S]+?)'; });
      patterns.push({ test: new RegExp(`^${source}$`), order, value, weight: key.replace(/\{\d\}/g, '').length });
    });
    // The most specific pattern first.
    patterns.sort((a, b) => b.weight - a.weight);
  }

  // Numbers with a unit read the same everywhere.
  const NEUTRAL = /^[^A-Za-z]*(?:dB|k?Hz|[KMG]B|st|x|s|kbps|LUFS|BPM|cents|%)?[^A-Za-z]*$/;

  function t(text) {
    if (!exact || typeof text !== 'string') return text;
    const clean = text.trim().replace(/\s+/g, ' ');
    if (!clean || NEUTRAL.test(clean) || misses.has(clean)) return text;
    let result = exact.get(clean);
    if (result === undefined) {
      for (const pattern of patterns) {
        const match = pattern.test.exec(clean);
        if (!match) continue;
        const values = {};
        pattern.order.forEach((index, position) => { values[index] = t(match[position + 1]); });
        result = pattern.value.replace(/\{(\d)\}/g, (_, index) => values[index]);
        break;
      }
    }
    if (result === undefined) { if (misses.size > 600) misses.clear(); misses.add(clean); return text; }
    // Keep the spaces around the text: they separate it from its neighbours.
    return text.slice(0, text.length - text.trimStart().length) + result + text.slice(text.trimEnd().length);
  }

  // Back from a translation to English, for text that was already translated
  // when it reached the page.
  function english(text) {
    const clean = String(text).trim().replace(/\s+/g, ' ');
    if (exact && clean) for (const [key, value] of exact) if (value === clean) return text.slice(0, text.length - text.trimStart().length) + key + text.slice(text.trimEnd().length);
    return text;
  }

  // ---------------- The page ----------------
  const sources = new WeakMap(); // text node -> { source, shown }
  const attributeSources = new WeakMap(); // element -> { name: { source, shown } }
  let observer = null;

  function skipped(element) {
    return !element || Boolean(element.closest('[translate="no"], script, style, textarea, svg'));
  }

  function renderText(node) {
    if (!/[A-Za-z]/.test(node.data) || skipped(node.parentElement)) return;
    const known = sources.get(node);
    const source = known && known.shown === node.data ? known.source : node.data;
    const shown = t(source);
    if (shown === source && !known) return;
    sources.set(node, { source, shown });
    if (node.data !== shown) node.data = shown;
  }

  function renderAttribute(element, name) {
    const value = element.getAttribute(name);
    // translate="no" on a control protects its text, not its label.
    if (!value || !/[A-Za-z]/.test(value) || skipped(element.hasAttribute('data-language-toggle') ? element : element.parentElement || element)) return;
    if (name === 'content' && !(element.name === 'description' || /^og:(title|description)$/.test(element.getAttribute('property')))) return;
    const all = attributeSources.get(element) || {};
    const known = all[name];
    const source = known && known.shown === value ? known.source : value;
    const shown = t(source);
    if (shown === source && !known) return;
    all[name] = { source, shown };
    attributeSources.set(element, all);
    if (value !== shown) element.setAttribute(name, shown);
  }

  function render(node) {
    if (node.nodeType === 3) { renderText(node); return; }
    if (node.nodeType !== 1 && node.nodeType !== 9) return;
    const walker = document.createTreeWalker(node, 5);
    let current = node;
    while (current) {
      if (current.nodeType === 3) renderText(current);
      else if (current.nodeType === 1) ATTRIBUTES.forEach((name) => { if (current.hasAttribute(name)) renderAttribute(current, name); });
      current = walker.nextNode();
    }
  }

  // Runs before the browser paints, so nobody sees the English text first.
  function watch(active) {
    if (observer) { observer.disconnect(); observer = null; }
    if (!active) return;
    observer = new MutationObserver((changes) => {
      changes.forEach((change) => {
        if (change.type === 'childList') change.addedNodes.forEach(render);
        else if (change.type === 'characterData') renderText(change.target);
        else renderAttribute(change.target, change.attributeName);
      });
      observer.takeRecords(); // our own changes
    });
    observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  }

  function controls() {
    document.querySelectorAll('[data-language-select]').forEach((select) => {
      if (!select.options.length) LANGUAGES.forEach(({ code, name }) => select.add(new Option(name, code)));
      select.value = language;
    });
    // A flag goes to the other language.
    document.querySelectorAll('[data-language-toggle]').forEach((button) => {
      const next = LANGUAGES[(LANGUAGES.findIndex(({ code }) => code === language) + 1) % LANGUAGES.length];
      const flag = document.createElement('img');
      flag.src = new URL(`flags/${next.flag}.svg`, base).href;
      flag.alt = '';
      flag.width = 60; flag.height = 40;
      button.replaceChildren(flag);
      button.setAttribute('aria-label', next.name);
      button.title = next.name;
      button.setAttribute('lang', next.code);
      button.dataset.next = next.code;
    });
  }

  function apply(code) {
    const wasTranslated = language !== 'en';
    // Text that was translated before it reached the page has no source yet.
    if (wasTranslated && code !== language) backToEnglish();
    language = code;
    if (code === 'en') { exact = null; patterns = []; } else compile(dictionaries[code]);
    document.documentElement.lang = code === 'en' ? 'en' : code;
    if (code !== 'en') render(document);
    watch(code !== 'en');
    controls();
    document.documentElement.classList.remove('i18n-wait');
    listeners.forEach((listener) => listener(code));
  }

  function backToEnglish() {
    watch(false);
    const walker = document.createTreeWalker(document, 5);
    let node = walker.nextNode();
    while (node) {
      if (node.nodeType === 3) {
        const known = sources.get(node);
        if (known && known.shown === node.data) node.data = known.source;
        else if (/[A-Za-z]/.test(node.data) && !skipped(node.parentElement)) { const source = english(node.data); if (source !== node.data) node.data = source; }
        sources.delete(node);
      } else {
        const all = attributeSources.get(node);
        if (all) Object.entries(all).forEach(([name, { source, shown }]) => { if (node.getAttribute(name) === shown) node.setAttribute(name, source); });
        attributeSources.delete(node);
      }
      node = walker.nextNode();
    }
  }

  // Extra words for parts of the site that load later, such as the studio:
  // locales/<code>.<name>.js. They also follow a later change of language.
  const packs = new Set();
  const packed = new Set();
  function loadPacks(code) {
    if (code === 'en') return Promise.resolve();
    return Promise.all([...packs].filter((name) => !packed.has(`${code}.${name}`)).map((name) => new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = new URL(`locales/${code}.${name}.js?v=12`, base).href;
      script.onload = () => { packed.add(`${code}.${name}`); if (language === code) { compile(dictionaries[code]); render(document); } resolve(); };
      script.onerror = () => { script.remove(); resolve(); };
      document.head.appendChild(script);
    })));
  }

  let request = 0;
  function load(code) {
    if (code === 'en' || dictionaries[code]) { apply(code); return Promise.resolve(true); }
    const mine = ++request;
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = new URL(`locales/${code}.js?v=22`, base).href;
      script.onload = () => { if (dictionaries[code]) loadPacks(code); if (mine === request && dictionaries[code]) apply(code); resolve(Boolean(dictionaries[code])); };
      script.onerror = () => { script.remove(); document.documentElement.classList.remove('i18n-wait'); controls(); resolve(false); };
      document.head.appendChild(script);
    });
  }

  function set(code) {
    if (!LANGUAGES.some((entry) => entry.code === code) || code === language) return Promise.resolve(true);
    try { localStorage.setItem(KEY, code); } catch (error) {}
    if (code === 'en') request += 1;
    return load(code);
  }

  // The first language of the browser that the site speaks; English otherwise.
  function detect(preferred) {
    for (const wanted of preferred || []) {
      const short = String(wanted).toLowerCase().split('-')[0];
      const match = LANGUAGES.find(({ code }) => code.toLowerCase().split('-')[0] === short);
      if (match) return match.code;
    }
    return 'en';
  }

  const api = {
    LANGUAGES,
    detect,
    get language() { return language; },
    t,
    set,
    // The English text behind what an element shows.
    original(element) { return Array.from(element.childNodes).map((node) => { const known = node.nodeType === 3 && sources.get(node); return known && known.shown === node.data ? known.source : node.textContent; }).join(''); },
    add(code, dictionary) { dictionaries[code] = Object.assign(dictionaries[code] || {}, dictionary); },
    pack(name) { packs.add(name); return loadPacks(language); },
    onChange(listener) { listeners.push(listener); },
  };
  root.AudioEditorI18n = api;

  if (document) {
    // A choice made on the site wins over the language of the browser.
    let saved = '';
    try { saved = localStorage.getItem(KEY) || ''; } catch (error) {}
    if (!LANGUAGES.some(({ code }) => code === saved)) saved = detect(root.navigator.languages || [root.navigator.language]);
    if (saved !== 'en') {
      // Hold the first paint for the language file, but never for long.
      document.documentElement.classList.add('i18n-wait');
      root.setTimeout(() => document.documentElement.classList.remove('i18n-wait'), 2500);
      load(saved);
    }
    document.addEventListener('DOMContentLoaded', controls);
    document.addEventListener('change', (event) => { if (event.target.matches && event.target.matches('[data-language-select]')) set(event.target.value); });
    document.addEventListener('click', (event) => { const button = event.target.closest && event.target.closest('[data-language-toggle]'); if (button) set(button.dataset.next); });
    root.addEventListener('storage', (event) => { if (event.key === KEY && event.newValue) set(event.newValue); });
  } else {
    api.useForTests = (code) => { language = code; if (code === 'en') { exact = null; patterns = []; } else compile(dictionaries[code]); };
  }
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

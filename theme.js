'use strict';

// Shared by the landing page and the studio. Loaded in <head>, before the first
// paint, so the saved theme never flashes.
(function () {
  const KEY = 'audio-editor-theme';
  const root = document.documentElement;
  const read = () => { try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch (error) { return root.getAttribute('data-theme') || 'dark'; } };

  function apply(theme) {
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-glass-appearance', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#121318' : '#e7e9ee');
    document.querySelectorAll('[data-theme-toggle]').forEach((button) => button.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'));
  }

  apply(read());
  document.addEventListener('DOMContentLoaded', () => apply(root.getAttribute('data-theme')));
  document.addEventListener('click', (event) => {
    if (!event.target.closest || !event.target.closest('[data-theme-toggle]')) return;
    const theme = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    apply(theme);
    try { localStorage.setItem(KEY, theme); } catch (error) {}
  });
  // Another tab changed it, or the back button restored an old page.
  window.addEventListener('storage', (event) => { if (event.key === KEY) apply(read()); });
  window.addEventListener('pageshow', (event) => { if (event.persisted) apply(read()); });
})();

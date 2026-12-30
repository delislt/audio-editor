'use strict';

// Lets the editor open without a connection, once it has been opened with one.
// Pages: the network first, so a new version is seen at once; the saved copy
// when there is no connection. Files with a version in their address never
// change, so the saved copy comes first. Everything else (demo songs, AI models,
// which have their own storage) is left to the browser.
const CACHE = 'audio-editor-app-1';
// Libraries of an exact version. AI models have other endings.
const PINNED = /^https:\/\/(?:(?:cdn\.jsdelivr\.net\/npm|unpkg\.com)\/(?:@[^/]+\/)?[^/@]+@\d|cdnjs\.cloudflare\.com\/ajax\/libs\/[^/]+\/\d)[^?]*\.(?:js|mjs|wasm)$/;
const scope = self.registration ? new URL(self.registration.scope) : null;

// Readable copies: opaque ones count for megabytes of storage each.
const load = (request, url) => (PINNED.test(url.href) ? fetch(url.href, { mode: 'cors', credentials: 'omit' }).catch(() => fetch(request)) : fetch(request));

const isPage = (request) => request.mode === 'navigate';
function isFixed(url) {
  if (PINNED.test(url.href)) return true;
  if (!scope || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) || url.pathname.includes('/demo/')) return false;
  return url.searchParams.has('v') || url.pathname.includes('/vendor/') || url.pathname.includes('/flags/');
}
// One saved copy for each page, whatever its hash or query.
const pageKey = (url) => url.origin + url.pathname;

async function keep(request, response) {
  if (!response || !(response.ok || response.type === 'opaque')) return;
  try {
    const cache = await caches.open(CACHE);
    const url = new URL(request.url || request);
    await cache.put(request, response);
    // A new version replaces the old one.
    if (url.searchParams.has('v')) for (const old of await cache.keys()) { const other = new URL(old.url); if (other.origin + other.pathname === url.origin + url.pathname && other.search !== url.search) await cache.delete(old); }
  } catch (error) { /* no space: the site still works with a connection */ }
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('audio-editor-app-') && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (isPage(request)) {
    if (!scope || url.origin !== scope.origin) return;
    event.respondWith((async () => {
      try { const response = await fetch(request); event.waitUntil(keep(pageKey(url), response.clone())); return response; } catch (error) { const saved = await caches.match(pageKey(url)); if (saved) return saved; throw error; }
    })());
    return;
  }
  if (!isFixed(url)) return;
  event.respondWith((async () => {
    const saved = await caches.match(request);
    if (saved) return saved;
    const response = await load(request, url);
    event.waitUntil(keep(request, response.clone()));
    return response;
  })());
});

// The first visit loads its files before this worker exists. The page sends
// their addresses, and they come from the browser's own cache.
self.addEventListener('message', ({ data }) => {
  if (!data || !Array.isArray(data.keep)) return;
  data.keep.forEach(async (address) => {
    const url = new URL(address);
    const page = scope && url.origin === scope.origin && url.pathname.endsWith('/');
    if (!page && !isFixed(url)) return;
    const key = page ? pageKey(url) : url.href;
    if (!page && await caches.match(key)) return;
    try { await keep(key, await fetch(key, { mode: 'cors', credentials: 'omit' })); } catch (error) {}
  });
});

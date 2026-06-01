const CACHE_NAME = 'polyglot-cache-v1';
const ASSETS = [
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './data.json',
  './italian.json',
  './spanish.json',
  './german.json',
  './french.json',
  './russian.json',
  './chinese.json',
  './kanji.json',
  './persian.json'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(ASSETS);
    })
  );
});

self.addEventListener('fetch', event => {
  event.respondWith(
    fetch(event.request).catch(() => {
      return caches.match(event.request);
    })
  );
});
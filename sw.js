/* Ledger（iPhone PWA版）Service Worker。
   build-pwa.mjs が 7ca19617ec と ["./","./index.html","./app.b8ce723e1c.js","./app.4a3e1ad539.css","./manifest.webmanifest","./icons/icon-192.png","./icons/icon-512.png","./icons/apple-touch-icon.png","./icons/favicon-64.png","./icons/icon-maskable-512.png"] を差し込んで
   sw.js として出力する。

   - アプリ本体: ビルドごとにファイル名へハッシュが入るため、
     新版公開後の次回起動で新しい index.html（ネットワーク優先）が
     新しい JS/CSS を読み、古い版が残り続けない。オフライン時は
     キャッシュ済みのアプリが開く。
   - machines.json（機種リスト）: Network First。オンライン時は必ず
     GitHub の最新を取り、オフライン時のみキャッシュを使う。 */

const CACHE_VERSION = "7ca19617ec";
const APP_CACHE = `ledger-app-${CACHE_VERSION}`;
const MACHINES_CACHE = "ledger-machines-v1";
const PRECACHE_URLS = ["./","./index.html","./app.b8ce723e1c.js","./app.4a3e1ad539.css","./manifest.webmanifest","./icons/icon-192.png","./icons/icon-512.png","./icons/apple-touch-icon.png","./icons/favicon-64.png","./icons/icon-maskable-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP_CACHE);
      /* HTTPキャッシュの古いファイルを取り込まないよう reload で取得する */
      await cache.addAll(
        PRECACHE_URLS.map((url) => new Request(url, { cache: "reload" })),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== APP_CACHE && key !== MACHINES_CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

async function networkFirst(url, cacheName, cacheKey) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(url, { cache: "no-store", credentials: "omit" });
    if (response.ok) {
      /* cache.put は no-store のリクエストを受け付けないため、キーは別に作る */
      await cache.put(cacheKey, response.clone());
    }
    return response;
  } catch (e) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    throw e;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(APP_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && new URL(request.url).origin === self.location.origin) {
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  /* 機種リストは Network First（オンライン時は必ず最新） */
  if (url.pathname.endsWith("/machines.json")) {
    event.respondWith(networkFirst(url.href, MACHINES_CACHE, url.href));
    return;
  }

  if (url.origin !== self.location.origin) return;

  /* 画面遷移はネットワーク優先（新版を次回起動で反映）、
     オフライン時はキャッシュ済み index.html を返す */
  if (request.mode === "navigate") {
    event.respondWith(
      networkFirst(request.url, APP_CACHE, new URL("./index.html", self.registration.scope).href)
        .catch(async () => {
          const cache = await caches.open(APP_CACHE);
          const cached = await cache.match("./index.html");
          if (cached) return cached;
          throw new Error("offline and no cached index");
        }),
    );
    return;
  }

  event.respondWith(cacheFirst(request));
});

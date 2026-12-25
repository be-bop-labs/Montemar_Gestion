// Montemar_Gestion — Service Worker PWA (Solo Shell Público + Fallback Offline)
// Seguridad RN-01 / ASVS 5.0 L2:
//   - NUNCA cachea rutas internas (/admin, /pdv, /login) ni llamadas a Firebase/Firestore/Auth.
//   - Solo precachea /offline.html, manifiesto y activos estáticos públicos inmutables.

const SHELL_CACHE = "montemar-shell-v2";
const OFFLINE_CACHE_KEY = "/offline.html";
const PRECACHE_STATIC_URLS = [
  "/manifest.webmanifest",
  "/brand/logotipo.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

const BLOCKED_PATH_PREFIXES = ["/admin", "/pdv", "/login"];
const STATIC_ASSET_PREFIXES = ["/_next/static/", "/brand/", "/icons/"];

/**
 * Firebase Hosting con `cleanUrls: true` redirige `/offline.html` -> `/offline` (301).
 * Al precachear reconstruimos un Response 200 no redirigido para evitar errores de
 * navegación offline en Chrome/Safari ("redirected response used for redirect: manual").
 */
async function precacheOfflineFallback(cache) {
  try {
    const response = await fetch(OFFLINE_CACHE_KEY, {
      cache: "no-store",
      redirect: "follow",
    });
    if (!response || !response.ok) {
      return;
    }
    const body = await response.arrayBuffer();
    const cleanResponse = new Response(body, {
      status: 200,
      statusText: "OK",
      headers: {
        "Content-Type":
          response.headers.get("Content-Type") || "text/html; charset=utf-8",
      },
    });
    await cache.put(OFFLINE_CACHE_KEY, cleanResponse);
  } catch {
    // Si falla el precache durante install, el catch de navigate devolverá 503 seguro.
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled([
          precacheOfflineFallback(cache),
          ...PRECACHE_STATIC_URLS.map((url) => cache.add(url)),
        ]),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isPrivateOrApiRequest(url) {
  if (url.origin !== self.location.origin) {
    return true;
  }
  return BLOCKED_PATH_PREFIXES.some(
    (prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`),
  );
}

function isCacheableStaticAsset(url) {
  if (url.origin !== self.location.origin) {
    return false;
  }
  return (
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/offline.html" ||
    STATIC_ASSET_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  // Navegación HTML: siempre Network-First; solo cae a /offline.html si no hay red.
  // Jamás guarda respuestas HTML de rutas privadas (/admin, /pdv, /login).
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const fallback = await caches.match("/offline.html");
        if (fallback) {
          return fallback;
        }
        return new Response("Sin conexión a internet.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }),
    );
    return;
  }

  // Nunca interceptar Firebase, Cloudinary ni rutas privadas
  if (isPrivateOrApiRequest(url) || !isCacheableStaticAsset(url)) {
    return;
  }

  // Activos estáticos públicos: Cache-First con actualización en segundo plano segura
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            void caches
              .open(SHELL_CACHE)
              .then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    }),
  );
});

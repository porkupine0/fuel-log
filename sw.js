// Offline support for Fuel Log: keeps the app, its icons and the Claude library on the phone, so the log opens without internet.
// Your log itself lives in the page's own storage on the phone, not here. Reads go straight to Claude and never pass through this file.
const PREFIX = "fuellog-", SHELL = PREFIX + "shell-v5";
const FILES = ["./", "./index.html", "./manifest.webmanifest", "./icons/apple-touch-icon-v1.png", "./icons/icon-192-v1.png", "./icons/favicon-32-v1.png",
  "./vendor/anthropic-sdk-0.131.0.js", "./vendor/anthropic-sdk-LICENSE.txt",
  "./fonts/archivo-latin.woff2", "./fonts/archivo-latin-ext.woff2", "./fonts/libre-franklin-latin.woff2", "./fonts/libre-franklin-latin-ext.woff2"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(u => new Request(u, { cache:"reload" })))).then(() => self.skipWaiting()));
});
// only Fuel Log's old caches: the other apps on this site keep theirs
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// the page: the newest copy when online, the saved copy when offline or when the network is too slow (3.5 s)
function page(req){
  return new Promise(resolve => {
    let done = false;
    const saved = () => caches.match("./index.html", { cacheName:SHELL });
    const finish = r => { if (!done && r){ done = true; resolve(r); } };
    const timer = setTimeout(() => saved().then(finish), 3500);
    const fallback = res => { clearTimeout(timer); saved().then(r => finish(r || res || Response.error())); }; // the saved copy, else whatever the network gave
    fetch(req).then(res => {
      if (!res.ok){ fallback(res); return; } // a 404 or 5xx from the host must not replace a working saved copy
      const copy = res.clone(); caches.open(SHELL).then(c => c.put("./index.html", copy));
      clearTimeout(timer); finish(res);
    }).catch(() => fallback(null));
  });
}
// saved copy first, refreshed in the background
function fresh(req, name){
  return caches.open(name).then(c => c.match(req).then(hit => {
    const net = fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
}

self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (req.cache === "no-store") return; // the page's own look for a newer index.html: straight to the network, never the saved copy
  if (req.mode === "navigate"){ e.respondWith(page(req)); return; }
  if (url.origin === location.origin){ if (url.pathname.startsWith(new URL("./", location).pathname)) e.respondWith(fresh(req, SHELL)); return; }
});

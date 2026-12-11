// Mneme — 앱 껍데기만 저장해 두고(오프라인에서도 열림), AI 회사로 가는 요청은 건드리지 않는다
const CACHE = "mneme-v15";
const SHELL = [
  "./", "./index.html", "./manifest.webmanifest", "./favicon-64.png", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./apple-touch-icon.png",
  "./js/app.js", "./js/calc.js", "./js/dates.js", "./js/words.js", "./js/ai.js", "./js/store.js", "./js/smart.js", "./js/native.js", "./js/harness.js", "./js/share.js", "./js/brain.js", "./js/lookup.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => (k.startsWith("mneme-") || k.startsWith("quickmemo-")) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 같은 주소의 GET만: 먼저 새로 받고(업데이트가 바로 보이게), 안 되면 저장해 둔 것
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("./index.html")))
  );
});

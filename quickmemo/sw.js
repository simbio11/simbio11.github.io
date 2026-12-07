// 퀵메모 → Mneme: 예전 주소의 서비스 워커를 스스로 지우고, 열려 있던 화면을 새 주소로 보낸다
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("quickmemo-")).map((k) => caches.delete(k))))
    .then(() => self.registration.unregister())
    .then(() => self.clients.matchAll({ type: "window" }))
    .then((cs) => cs.forEach((c) => { const u = new URL(c.url); c.navigate(new URL("../mneme/" + u.search + u.hash, self.registration.scope).href); })));
});

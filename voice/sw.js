// 예전 음성 정리 앱의 서비스 워커를 스스로 지우고 Mneme(예전 이름 퀵메모)로 보낸다
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("voice-note")).map((k) => caches.delete(k))))
    .then(() => self.registration.unregister())
    .then(() => self.clients.matchAll()).then((cs) => cs.forEach((c) => c.navigate("../mneme/"))));
});

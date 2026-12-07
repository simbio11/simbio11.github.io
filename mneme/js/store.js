// Mneme 저장 — 이 휴대폰 브라우저의 IndexedDB. 메모, 녹음(30일), 그 밖의 값(연결한 폴더 등)

const DB_NAME = "quickmemo"; // 예전 이름(퀵메모) 그대로: 바꾸면 저장해 둔 메모를 못 찾는다
let dbP = null;

function open() {
  if (!dbP) {
    dbP = new Promise((ok, bad) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains("memos")) d.createObjectStore("memos", { keyPath: "id" });
        if (!d.objectStoreNames.contains("audio")) d.createObjectStore("audio", { keyPath: "id" });
        if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv");
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => bad(r.error);
    });
  }
  return dbP;
}

const reqP = (r) => new Promise((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });

async function run(store, mode, fn) {
  const d = await open();
  return new Promise((ok, bad) => {
    const t = d.transaction(store, mode);
    let out;
    Promise.resolve(fn(t.objectStore(store))).then((v) => { out = v; }, bad);
    t.oncomplete = () => ok(out);
    t.onerror = () => bad(t.error);
    t.onabort = () => bad(t.error);
  });
}

export const memos = {
  all: () => run("memos", "readonly", (s) => reqP(s.getAll())),
  get: (id) => run("memos", "readonly", (s) => reqP(s.get(id))),
  put: (m) => run("memos", "readwrite", (s) => { s.put(m); }),
  del: (id) => run("memos", "readwrite", (s) => { s.delete(id); }),
};
export const audio = {
  get: (id) => run("audio", "readonly", (s) => reqP(s.get(id))),
  put: (a) => run("audio", "readwrite", (s) => { s.put(a); }),
  prune: (days = 30) => run("audio", "readwrite", (s) => {
    const limit = Date.now() - days * 864e5;
    const r = s.openCursor();
    r.onsuccess = () => { const c = r.result; if (!c) return; if ((c.value.createdAt || 0) < limit) c.delete(); c.continue(); };
  }),
};
export const kv = {
  get: (k) => run("kv", "readonly", (s) => reqP(s.get(k))),
  set: (k, v) => run("kv", "readwrite", (s) => { s.put(v, k); }),
  del: (k) => run("kv", "readwrite", (s) => { s.delete(k); }),
};

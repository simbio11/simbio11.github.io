// 웹 화면(js/native.js)에 컴퓨터 앱 기능을 window.quickmemoDesktop 으로 건네준다 (예전 이름 그대로인 내부 이름)
const { contextBridge, ipcRenderer } = require("electron");

const info = ipcRenderer.sendSync("qm-info") || {};

contextBridge.exposeInMainWorld("quickmemoDesktop", {
  platform: info.platform || "",
  version: info.version || "",
  hotkey: info.hotkey || "", // 어디서든 새 메모 단축키 (못 잡았으면 빈 글)
  // 단축키·트레이·알림을 눌렀을 때 할 일: { type: "new" } | { type: "open", id }
  onAction(cb) {
    ipcRenderer.removeAllListeners("qm-action");
    ipcRenderer.on("qm-action", (_e, a) => cb(a));
    ipcRenderer.send("qm-ready");
  },
  takeAction: () => ipcRenderer.invoke("qm-take-action"),
  openExternal: (url) => ipcRenderer.invoke("qm-open", String(url)),
  remind: (r) => ipcRenderer.invoke("qm-remind", { title: String((r && r.title) || ""), at: Number(r && r.at), memoId: String((r && r.memoId) || "") }),
  fetchPage: (url) => ipcRenderer.invoke("qm-fetch", String(url)), // 공유·붙여 넣은 링크의 웹 페이지 → { url, html } | { error }
  // 검색 키로 찾기 (Tavily·Brave 주소만): { method, url, headers, body } → { status, json } | { error }
  searchApi: (r) => ipcRenderer.invoke("qm-search", { method: String((r && r.method) || "GET"), url: String((r && r.url) || ""), headers: (r && r.headers) || {}, body: r && r.body ? String(r.body) : "" }),
  readClipboard: () => ipcRenderer.invoke("qm-clip-read"),
  // 고른 폴더에 자동 저장: pickFolder() → { name, ok } | null, folderWrite({ name, text }) → { ok } | { error }
  pickFolder: () => ipcRenderer.invoke("qm-folder-pick"),
  folderInfo: () => ipcRenderer.invoke("qm-folder-info"),
  folderWrite: (r) => ipcRenderer.invoke("qm-folder-write", { name: String((r && r.name) || ""), text: String((r && r.text) || "") }),
  folderRemove: (r) => ipcRenderer.invoke("qm-folder-remove", { name: String((r && r.name) || "") }),
  folderClear: () => ipcRenderer.invoke("qm-folder-clear"),
  saveFile: (r) => ipcRenderer.invoke("qm-save", { name: String((r && r.name) || ""), text: String((r && r.text) || "") }),
});

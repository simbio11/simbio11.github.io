// Mneme 컴퓨터 앱 (Electron) — 예전 이름은 퀵메모
// - 웹 화면(www = ../mneme 복사본)을 app://quickmemo/ 주소로 연다 (메모는 이 컴퓨터에 저장)
//   주소와 데이터 폴더는 예전 이름 그대로: 바꾸면 저장해 둔 메모를 못 찾는다
// - 창을 닫아도 알림 영역(트레이)에서 계속 실행: 어디서든 Ctrl+Alt+M 으로 새 메모, 정한 시각에 알림
// - 링크·전화·메일은 컴퓨터 기본 앱으로, 파일 저장은 저장 창으로
const {
  app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, shell, Notification,
  protocol, net, dialog, nativeImage, nativeTheme, screen, powerMonitor, clipboard,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const folderFs = require("./folder.js");

const HOST = "quickmemo"; // 예전 이름 그대로 (메모가 이 주소에 묶여 있다)
const ORIGIN = `app://${HOST}`;
const WEB = path.join(__dirname, "www");
const IS_MAC = process.platform === "darwin";
const HOTKEY = "Control+Alt+M";
const HOTKEY_LABEL = IS_MAC ? "⌃ + ⌥ + M" : "Ctrl + Alt + M";
const DOWNLOAD = "https://simbio11.github.io/mneme-app/download/";
const RELEASE_API = "https://api.github.com/repos/simbio11/simbio11.github.io/releases/tags/mneme-desktop";
const NAME = "Mneme";

// 이름이 퀵메모였을 때 쓰던 데이터 폴더(메모·설정·알림)가 있으면 그것을 그대로 쓴다
const OLD_DATA = path.join(app.getPath("appData"), "퀵메모");
if (!app.commandLine.hasSwitch("user-data-dir") && fs.existsSync(OLD_DATA)) app.setPath("userData", OLD_DATA);

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

let win = null, tray = null, quitting = false, hotkeyOk = false;
let rendererReady = false, pendingAction = null;
const alive = new Set(); // 알림이 눌리기 전에 사라지지 않게 잡아 둔다

// ---- 작은 저장소 (userData 폴더의 JSON)
const file = (name) => path.join(app.getPath("userData"), name);
function readJson(name, dflt) { try { return JSON.parse(fs.readFileSync(file(name), "utf8")); } catch { return dflt; } }
function writeJson(name, v) { try { fs.writeFileSync(file(name), JSON.stringify(v)); } catch { /* 저장 못 해도 앱은 계속 */ } }
const prefs = () => readJson("prefs.json", {});
const setPref = (k, v) => writeJson("prefs.json", { ...prefs(), [k]: v });

// ---- 웹 화면 파일 내주기 (www 밖은 못 나가게)
function serve() {
  protocol.handle("app", (req) => {
    const u = new URL(req.url);
    if (u.host !== HOST) return new Response("not found", { status: 404 });
    let p = decodeURIComponent(u.pathname);
    if (p === "/" || p === "") p = "/index.html";
    const target = path.normalize(path.join(WEB, p));
    if (!target.startsWith(WEB + path.sep)) return new Response("forbidden", { status: 403 });
    return net.fetch(pathToFileURL(target).toString());
  });
}

// ---- 창
function onScreen(b) {
  return screen.getAllDisplays().some(({ workArea: a }) => b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 80);
}
function createWindow() {
  const st = readJson("window.json", {});
  const opts = {
    width: st.width || 1120, height: st.height || 780, minWidth: 380, minHeight: 480,
    show: false, title: NAME, autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#11100d" : "#f4f0e6",
    icon: path.join(WEB, "icon-512.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  };
  if (Number.isFinite(st.x) && Number.isFinite(st.y) && onScreen({ x: st.x, y: st.y, width: opts.width, height: opts.height })) { opts.x = st.x; opts.y = st.y; }
  win = new BrowserWindow(opts);
  if (st.maximized) win.maximize();
  win.loadURL(`${ORIGIN}/index.html`);
  win.once("ready-to-show", () => { if (!process.argv.includes("--hidden")) win.show(); });
  win.webContents.on("did-start-loading", () => { rendererReady = false; });

  const saveBounds = () => {
    if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    writeJson("window.json", { ...(win.isMaximized() ? readJson("window.json", {}) : win.getBounds()), maximized: win.isMaximized() });
  };
  win.on("resize", debounce(saveBounds, 500));
  win.on("move", debounce(saveBounds, 500));
  win.on("close", (e) => {
    saveBounds();
    if (quitting) return;
    e.preventDefault(); // 닫아도 알림 영역에서 계속 (알림·단축키가 살아 있게)
    win.hide();
    if (!prefs().trayHintShown) {
      setPref("trayHintShown", true);
      notify(`${NAME}는 계속 켜져 있어요`, `${IS_MAC ? "메뉴 막대" : "알림 영역"}의 ${NAME} 아이콘에서 열거나 끝낼 수 있어요.${hotkeyOk ? ` 어디서든 ${HOTKEY_LABEL}로 새 메모.` : ""}`);
    }
  });

  // 링크는 컴퓨터 기본 브라우저·앱으로, 화면은 Mneme 안에서만
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(`${ORIGIN}/`)) { e.preventDefault(); openExternal(url); } });
  win.webContents.session.setPermissionRequestHandler((_wc, perm, cb) => cb(["media", "clipboard-read", "clipboard-sanitized-write", "notifications"].includes(perm)));
}
function showWindow() {
  if (!win || win.isDestroyed()) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (IS_MAC) app.focus({ steal: true });
}
// 웹 화면에 할 일 보내기 (화면이 아직 준비 전이면 준비되면 보낸다)
function send(action) {
  if (win && !win.isDestroyed() && rendererReady) win.webContents.send("qm-action", action);
  else pendingAction = action;
}
function newMemo() { showWindow(); send({ type: "new" }); }

function openExternal(url) {
  let u;
  try { u = new URL(String(url)); } catch { return { error: "열 수 없는 주소예요" }; }
  if (!["http:", "https:", "mailto:", "tel:", "sms:"].includes(u.protocol)) return { error: "열 수 없는 주소예요" };
  shell.openExternal(u.toString()).catch(() => {});
  return {};
}
function notify(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: path.join(WEB, "icon-192.png") });
  alive.add(n);
  const done = () => alive.delete(n);
  n.on("click", () => { done(); (onClick || showWindow)(); });
  n.on("close", done);
  n.show();
}

// ---- 알림 예약 (앱이 켜져 있는 동안. 꺼져 있던 사이 지난 것은 다음에 켤 때 늦게라도 알린다)
let reminders = [];
const timers = new Map();
const MAX_DELAY = 2 ** 31 - 1;
function hm(ts) { const d = new Date(ts); return `${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }
function arm(r) {
  clearTimeout(timers.get(r.id));
  const ms = r.at - Date.now();
  if (ms <= 0) { fire(r, ms < -60_000); return; }
  timers.set(r.id, setTimeout(() => (r.at - Date.now() > 1000 ? arm(r) : fire(r, false)), Math.min(ms, MAX_DELAY)));
}
function fire(r, late) {
  clearTimeout(timers.get(r.id));
  timers.delete(r.id);
  reminders = reminders.filter((x) => x.id !== r.id);
  writeJson("reminders.json", reminders);
  if (Date.now() - r.at > 7 * 864e5) return; // 일주일 넘게 지난 것은 조용히 버린다
  notify(r.title || `${NAME} 알림`, late ? `${NAME} 알림 · ${hm(r.at)} 예정이었어요` : `${NAME} 알림`, () => { showWindow(); if (r.memoId) send({ type: "open", id: r.memoId }); });
}
function loadReminders() {
  reminders = readJson("reminders.json", []).filter((r) => r && typeof r.id === "string" && Number.isFinite(r.at));
  for (const r of [...reminders]) arm(r);
}

// ---- 웹 화면이 부르는 기능 (Mneme 화면에서 온 것만 받는다)
// (preload가 막 돌 때는 주소가 아직 비어 있을 수 있다 → 우리 창이면서 주소가 있으면 Mneme 주소여야 한다)
const fromApp = (e) => {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return false;
  const url = (e.senderFrame && e.senderFrame.url) || "";
  return !url || url === "about:blank" || url.startsWith(`${ORIGIN}/`); // (Node의 URL은 app: 주소의 origin을 "null"로 읽는다)
};
// 공유·붙여 넣기로 받은 웹 페이지 읽기 (AI 요약·정리용): http·https만, 이 컴퓨터·집 안 네트워크 주소는 읽지 않는다
const FETCH_MAX = 3 * 1024 * 1024;
const LOCAL_HOST = /^(localhost|.*\.local|.*\.localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[?::1?\]?|\[?f[cd][0-9a-f]*:.*)$/i;
async function fetchPage(raw) {
  let url;
  try { url = new URL(String(raw || "")); } catch { return { error: "주소를 읽지 못했어요" }; }
  if (!/^https?:$/.test(url.protocol)) return { error: "http·https 주소만 읽을 수 있어요" };
  if (LOCAL_HOST.test(url.hostname)) return { error: "이 컴퓨터나 집 안 네트워크 주소는 읽지 않아요" };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await net.fetch(url.toString(), {
      signal: ctl.signal,
      headers: { Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5", "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.7" },
    });
    if (!res.ok) return { error: `페이지를 열지 못했어요 (${res.status})` };
    const ctype = res.headers.get("content-type") || "";
    if (ctype && !/^text\/|html|xml/i.test(ctype)) return { error: `글로 된 페이지가 아니에요 (${ctype.split(";")[0]})` };
    const buf = Buffer.from(await res.arrayBuffer()).subarray(0, FETCH_MAX);
    let cs = (/charset=([\w-]+)/i.exec(ctype) || [])[1];
    if (!cs) cs = (/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString("latin1")) || [])[1];
    let html;
    try { html = new TextDecoder(cs || "utf-8").decode(buf); } catch { html = new TextDecoder("utf-8").decode(buf); }
    return { url: res.url || url.toString(), html };
  } catch (e) {
    return { error: ctl.signal.aborted ? "페이지가 너무 늦게 와서 멈췄어요" : "페이지를 받아 오지 못했어요" };
  } finally {
    clearTimeout(timer);
  }
}
// 검색 키 서비스에 대신 보내기 (브라우저 CORS 없이). 정해 둔 두 곳에만 보낸다.
const SEARCH_HOSTS = new Set(["api.tavily.com", "api.search.brave.com"]);
async function searchApi(r) {
  let url;
  try { url = new URL(String((r && r.url) || "")); } catch { return { error: "주소를 읽지 못했어요" }; }
  if (url.protocol !== "https:" || !SEARCH_HOSTS.has(url.hostname)) return { error: "검색 서비스 주소가 아니에요" };
  const method = r.method === "POST" ? "POST" : "GET";
  const headers = {};
  for (const [k, v] of Object.entries((r && r.headers) || {})) if (/^(accept|content-type|authorization|x-subscription-token)$/i.test(k)) headers[k] = String(v);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await net.fetch(url.toString(), { method, headers, body: method === "POST" ? String(r.body || "") : undefined, signal: ctl.signal });
    let json = null;
    try { json = await res.json(); } catch { /* 글이 아님 */ }
    return { status: res.status, json };
  } catch {
    return { error: ctl.signal.aborted ? "검색이 너무 늦어서 멈췄어요" : "검색 서비스에 연결하지 못했어요" };
  } finally {
    clearTimeout(timer);
  }
}
function ipc() {
  ipcMain.on("qm-info", (e) => {
    e.returnValue = fromApp(e) ? { platform: process.platform, version: app.getVersion(), hotkey: hotkeyOk ? HOTKEY_LABEL : "" } : {};
  });
  ipcMain.on("qm-ready", (e) => {
    if (!fromApp(e)) return;
    rendererReady = true;
    if (pendingAction) { const a = pendingAction; pendingAction = null; e.sender.send("qm-action", a); }
  });
  ipcMain.handle("qm-take-action", (e) => {
    if (!fromApp(e)) return null;
    const a = pendingAction;
    pendingAction = null;
    return a;
  });
  ipcMain.handle("qm-open", (e, url) => (fromApp(e) ? openExternal(url) : { error: "막힌 요청" }));
  ipcMain.handle("qm-remind", (e, r) => {
    if (!fromApp(e) || !r || !Number.isFinite(r.at)) return { error: "알림을 맞추지 못했어요" };
    if (r.at < Date.now()) return { error: "이미 지난 시각이에요" };
    const item = { id: `${r.at}-${Math.random().toString(36).slice(2, 8)}`, at: r.at, title: String(r.title || "").slice(0, 200), memoId: String(r.memoId || "").slice(0, 80) };
    reminders.push(item);
    writeJson("reminders.json", reminders);
    arm(item);
    return {};
  });
  ipcMain.handle("qm-fetch", (e, url) => (fromApp(e) ? fetchPage(url) : { error: "막힌 요청" }));
  ipcMain.handle("qm-search", (e, r) => (fromApp(e) ? searchApi(r) : { error: "막힌 요청" }));
  ipcMain.handle("qm-clip-read", (e) => (fromApp(e) ? { text: clipboard.readText() } : { text: "" }));
  // 고른 폴더에 메모를 .md로 자동 저장 (폴더 경로는 이 컴퓨터의 prefs.json에만 둔다)
  ipcMain.handle("qm-folder-pick", async (e) => {
    if (!fromApp(e)) return null;
    const cur = prefs().folder;
    const res = await dialog.showOpenDialog(win, {
      title: "메모를 저장할 폴더",
      defaultPath: cur || app.getPath("documents"),
      properties: ["openDirectory", "createDirectory", "promptToCreate"],
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return null;
    setPref("folder", res.filePaths[0]);
    return folderFs.folderInfo(res.filePaths[0]);
  });
  ipcMain.handle("qm-folder-info", (e) => (fromApp(e) ? folderFs.folderInfo(prefs().folder) : null));
  ipcMain.handle("qm-folder-write", (e, r) => (fromApp(e) && r ? folderFs.writeIn(prefs().folder, r.name, r.text) : { error: "막힌 요청" }));
  ipcMain.handle("qm-folder-remove", (e, r) => (fromApp(e) && r ? folderFs.removeIn(prefs().folder, r.name) : { error: "막힌 요청" }));
  ipcMain.handle("qm-folder-clear", (e) => { if (fromApp(e)) setPref("folder", ""); return {}; });
  ipcMain.handle("qm-save", async (e, r) => {
    if (!fromApp(e) || !r) return { saved: false };
    const name = String(r.name || "Mneme.txt").replace(/[\\/:*?"<>|]+/g, " ").slice(0, 120);
    const ext = path.extname(name).slice(1);
    const res = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath("documents"), name),
      filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }, { name: "모든 파일", extensions: ["*"] }] : [],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    await fs.promises.writeFile(res.filePath, String(r.text || ""), "utf8");
    return { saved: true };
  });
}

// ---- 메뉴·트레이·단축키
function menu() {
  const quit = () => { quitting = true; app.quit(); };
  const template = [
    ...(IS_MAC ? [{ label: NAME, submenu: [{ role: "about", label: `${NAME} 정보` }, { type: "separator" }, { role: "hide", label: `${NAME} 가리기` }, { role: "hideOthers", label: "다른 앱 가리기" }, { type: "separator" }, { label: `${NAME} 끝내기`, accelerator: "Cmd+Q", click: quit }] }] : []),
    { label: "파일", submenu: [
      { label: "새 메모", accelerator: "CmdOrCtrl+N", click: newMemo },
      { type: "separator" },
      { label: "창 닫기", accelerator: "CmdOrCtrl+W", click: () => win && win.close() },
      ...(IS_MAC ? [] : [{ label: "끝내기", accelerator: "Ctrl+Q", click: quit }]),
    ] },
    { label: "편집", submenu: [
      { role: "undo", label: "실행 취소" }, { role: "redo", label: "다시 실행" }, { type: "separator" },
      { role: "cut", label: "잘라내기" }, { role: "copy", label: "복사" }, { role: "paste", label: "붙여넣기" }, { role: "selectAll", label: "모두 선택" },
    ] },
    { label: "보기", submenu: [
      { role: "zoomIn", label: "글자 크게", accelerator: "CmdOrCtrl+=" }, { role: "zoomOut", label: "글자 작게" }, { role: "resetZoom", label: "원래 크기" },
      { type: "separator" }, { role: "togglefullscreen", label: "전체 화면" }, { role: "reload", label: "새로 고침" }, { role: "toggleDevTools", label: "개발자 도구" },
    ] },
    { label: "도움말", submenu: [
      { label: "새 버전 받기", click: () => openExternal(DOWNLOAD) },
      { label: "웹에서 쓰기", click: () => openExternal("https://simbio11.github.io/mneme/") },
      { type: "separator" },
      { label: `버전 ${app.getVersion()}`, enabled: false },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
function loginArgs() {
  // 휴대용(portable) exe는 매번 임시 폴더에서 풀리므로 원래 exe 위치로 등록한다
  const exe = process.env.PORTABLE_EXECUTABLE_FILE;
  return exe ? { path: exe, args: ["--hidden"] } : { args: ["--hidden"] };
}
function trayMenu() {
  if (!tray) return;
  const items = [
    { label: `새 메모${hotkeyOk ? `   (${HOTKEY_LABEL})` : ""}`, click: newMemo },
    { label: `${NAME} 열기`, click: showWindow },
  ];
  if (!IS_MAC && process.platform !== "linux") {
    const on = app.getLoginItemSettings(loginArgs()).openAtLogin;
    items.push({ type: "separator" }, { label: "컴퓨터 켤 때 같이 시작", type: "checkbox", checked: on, click: (it) => { app.setLoginItemSettings({ openAtLogin: it.checked, ...loginArgs() }); trayMenu(); } });
  } else if (IS_MAC) {
    const on = app.getLoginItemSettings().openAtLogin;
    items.push({ type: "separator" }, { label: "로그인할 때 같이 시작", type: "checkbox", checked: on, click: (it) => { app.setLoginItemSettings({ openAtLogin: it.checked }); trayMenu(); } });
  }
  items.push({ type: "separator" }, { label: "끝내기", click: () => { quitting = true; app.quit(); } });
  tray.setContextMenu(Menu.buildFromTemplate(items));
}
function createTray() {
  let img;
  if (IS_MAC) {
    // 메뉴 막대: 옆얼굴 실루엣(검정+투명)을 템플릿으로 → 밝은/어두운 막대에 맞춰 색이 바뀐다
    img = nativeImage.createFromPath(path.join(__dirname, "assets", "trayTemplate.png"));
    img.setTemplateImage(true);
  } else {
    img = nativeImage.createFromPath(path.join(WEB, "icon-192.png"));
    if (!img.isEmpty()) img = img.resize({ width: 16, height: 16 });
  }
  tray = new Tray(img);
  tray.setToolTip(NAME);
  trayMenu();
  if (!IS_MAC) tray.on("click", () => (win && win.isVisible() && win.isFocused() ? win.hide() : showWindow()));
}
// 예전 이름(QuickMemo.exe)으로 "켤 때 같이 시작"을 켜 두었으면 새 실행 파일로 옮겨 단다
function migrateLoginItem() {
  if (process.platform !== "win32" || !app.isPackaged) return;
  try {
    const s = app.getLoginItemSettings(loginArgs());
    if (s.openAtLogin) return;
    const old = (s.launchItems || []).some((it) => it.enabled !== false && /quickmemo[^\\/]*\.exe$/i.test(it.path || ""));
    if (old) app.setLoginItemSettings({ openAtLogin: true, ...loginArgs() });
  } catch { /* 못 옮기면 트레이 메뉴에서 다시 켜면 된다 */ }
}
function registerHotkey() {
  try { hotkeyOk = globalShortcut.register(HOTKEY, newMemo); } catch { hotkeyOk = false; }
}

// ---- 새 버전 알림 (하루에 한 번만 확인)
function newer(a, b) {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}
async function checkUpdate() {
  if (!app.isPackaged) return;
  const p = prefs();
  if (p.updateCheckedAt && Date.now() - p.updateCheckedAt < 864e5) return;
  setPref("updateCheckedAt", Date.now());
  try {
    const res = await net.fetch(RELEASE_API, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) return;
    const rel = await res.json();
    const m = /(\d+\.\d+\.\d+)/.exec(`${rel.name || ""} ${rel.body || ""}`);
    if (m && newer(m[1], app.getVersion())) notify(`${NAME} 새 버전이 나왔어요`, `${m[1]} (지금 ${app.getVersion()}) · 눌러서 받기`, () => openExternal(DOWNLOAD));
  } catch { /* 인터넷이 없으면 다음에 */ }
}

function debounce(fn, ms) { let t = null; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ---- 시작
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow); // 이미 켜져 있으면 그 창을 연다
  if (process.platform === "win32") app.setAppUserModelId("io.github.simbio11.quickmemo.desktop");
  app.whenReady().then(() => {
    serve();
    ipc();
    migrateLoginItem();
    registerHotkey();
    menu();
    createWindow();
    createTray();
    loadReminders();
    powerMonitor.on("resume", () => { for (const r of [...reminders]) arm(r); }); // 잠자기에서 깨면 다시 맞춘다
    setTimeout(checkUpdate, 15_000);
  });
  app.on("activate", showWindow); // Mac: 독 아이콘을 누르면
  app.on("before-quit", () => { quitting = true; });
  app.on("will-quit", () => globalShortcut.unregisterAll());
  app.on("window-all-closed", () => { /* 트레이에서 계속 */ });
}

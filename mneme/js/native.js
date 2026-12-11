// Mneme 앱 연결 — 안드로이드 앱(Capacitor)과 컴퓨터 앱(Electron) 안에서만 일하고, 웹(PWA)에서는 아무것도 하지 않는다.
// 안드로이드 앱 쪽에는 QuickMemo(직접 만든 것: 위젯·공유·캘린더·링크·받아쓰기·복사·웹 페이지 받기·뒤로 가기)와 LocalNotifications(알림)가 있다.
// 컴퓨터 앱은 preload가 window.quickmemoDesktop을 넣어 준다 (링크 열기·알림·파일 저장·폴더 자동 저장·단축키로 새 메모).
//
// 앱이 화면에 넣어 주는 연결 코드는 플러그인을 window.Capacitor.Plugins 아래에 둔다.
// (registerPlugin은 웹용 @capacitor/core 라이브러리에만 있어서, 그것 없이 쓰는 Mneme에서는 Plugins를 직접 쓴다)

const Cap = window.Capacitor;
const isNative = Boolean(Cap && typeof Cap.isNativePlatform === "function" && Cap.isNativePlatform());
const D = (!isNative && window.quickmemoDesktop) || null; // 컴퓨터 앱

function plug(name) {
  if (!isNative) return null;
  const fromBridge = Cap.Plugins && Cap.Plugins[name];
  if (fromBridge) return fromBridge;
  if (typeof Cap.registerPlugin === "function") {
    try { return Cap.registerPlugin(name); } catch { /* 없음 */ }
  }
  return null;
}
// 꼭 있어야 하는 플러그인: 없으면 알아들을 수 있는 말로 실패한다 (async 함수 안에서 부르면 거부된 약속이 된다)
function need(name) {
  const p = plug(name);
  if (!p) throw new Error("이 기능은 Mneme 앱을 업데이트해야 쓸 수 있어요.");
  return p;
}
const hasMethod = (name, method) => {
  const p = plug(name);
  return Boolean(p && typeof p[method] === "function");
};

const FEATURES = {
  open: () => (D ? typeof D.openExternal === "function" : hasMethod("QuickMemo", "openUrl")),
  calendar: () => hasMethod("QuickMemo", "addCalendarEvent"),
  widget: () => hasMethod("QuickMemo", "setWidgetData"),
  remind: () => (D ? typeof D.remind === "function" : hasMethod("LocalNotifications", "schedule")),
  speech: () => hasMethod("QuickMemo", "speechStart"),
  files: () => (D ? typeof D.saveFile === "function" : hasMethod("QuickMemo", "saveFile")),
  folder: () => (D ? typeof D.pickFolder === "function" : hasMethod("QuickMemo", "pickFolder")),
  share: () => hasMethod("QuickMemo", "shareText"),
  copy: () => hasMethod("QuickMemo", "copyText"),
  fetch: () => (D ? typeof D.fetchPage === "function" : hasMethod("QuickMemo", "fetchUrl")),
  clipboard: () => (D ? typeof D.readClipboard === "function" : hasMethod("QuickMemo", "readClipboard")),
  keyboard: () => hasMethod("QuickMemo", "showKeyboard"),
  back: () => hasMethod("QuickMemo", "exitApp"),
};

let speechState = null;

export const native = {
  is: isNative,
  desktop: Boolean(D),
  platform: D ? D.platform : isNative ? "android" : "web", // 컴퓨터 앱이면 win32 | darwin | linux
  hotkey: D ? D.hotkey || "" : "",
  has(feature) { return Boolean((isNative || D) && FEATURES[feature] && FEATURES[feature]()); },

  // 위젯 버튼·공유·알림을 눌러 앱이 열렸을 때 할 일을 onAction으로, 뒤로 가기 버튼은 onBack으로 넘긴다.
  // 앱이 처음 뜰 때 이미 할 일이 있었으면 true
  async init({ onAction, onBack }) {
    if (D) {
      if (typeof D.onAction === "function") D.onAction((a) => onAction(a));
      try {
        const a = typeof D.takeAction === "function" ? await D.takeAction() : null;
        if (a) { onAction(a); return true; }
      } catch { /* 없음 */ }
      return false;
    }
    if (!isNative) return false;
    let started = false;
    const qm = plug("QuickMemo");
    if (qm) {
      try { await qm.addListener("action", (a) => onAction(a)); } catch { /* 없음 */ }
      if (onBack && this.has("back")) {
        try { await qm.addListener("back", () => onBack()); } catch { /* 없음 */ }
      }
      try {
        const r = await qm.takeAction();
        if (r && r.action) { started = true; onAction(r.action); }
      } catch { /* 없음 */ }
    }
    const ln = plug("LocalNotifications");
    if (ln) {
      try {
        await ln.addListener("localNotificationActionPerformed", (e) => {
          const extra = (e && e.notification && e.notification.extra) || {};
          if (extra.memoId) onAction({ type: "open", id: extra.memoId });
        });
      } catch { /* 없음 */ }
    }
    return started;
  },

  async open(url) {
    if (D) { const r = await D.openExternal(url); if (r && r.error) throw new Error(r.error); return; }
    await need("QuickMemo").openUrl({ url });
  },

  // 휴대폰 캘린더 앱의 '일정 추가' 화면을 채워서 연다
  async calendar(title, r) {
    const begin = r.date.getTime();
    let end;
    if (r.hasTime) end = (r.until || new Date(begin + 3600e3)).getTime();
    else { const last = r.end || r.date; end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime(); }
    await need("QuickMemo").addCalendarEvent({ title, begin, end, allDay: !r.hasTime });
  },

  // 정한 시각에 휴대폰 알림
  async remind(title, at, memoId) {
    if (D) { const r = await D.remind({ title, at: at.getTime(), memoId }); if (r && r.error) throw new Error(r.error); return; }
    const ln = need("LocalNotifications");
    let p = await ln.checkPermissions();
    if (p.display !== "granted") p = await ln.requestPermissions();
    if (p.display !== "granted") throw new Error("알림 권한이 꺼져 있어요. 휴대폰 설정 → 앱 → Mneme → 알림을 켜 주세요.");
    // 안드로이드 12+: 정확한 시각에 울리려면 '알람 및 리마인더' 허용이 따로 필요하다
    let exact = true;
    try {
      const ex = await ln.checkExactNotificationSetting();
      if (ex && ex.exact_alarm && ex.exact_alarm !== "granted") {
        exact = window.confirm("정확한 시각에 알리려면 '알람 및 리마인더' 허용이 필요해요.\n설정 화면을 열까요?\n(취소하면 알림이 몇 분 늦을 수 있어요)");
      }
    } catch { /* 예전 안드로이드: 그냥 정확하게 */ }
    const id = Math.floor(at.getTime() / 1000) % 2147483647;
    await ln.schedule({ notifications: [{ id, title, body: "Mneme 알림", schedule: { at, allowWhileIdle: true }, isExactNotification: exact, extra: { memoId } }] });
  },

  // 파일로 저장: 휴대폰 '파일' 화면에서 둘 곳을 고른다. { saved: true|false }
  async saveFile(name, text, mime) {
    if (D) return D.saveFile({ name, text });
    return need("QuickMemo").saveFile({ name, text, mime });
  },
  // 고른 폴더에 자동 저장. 폴더 상태는 { name, ok } (ok: 지금 쓸 수 있음) 또는 null(고른 폴더 없음)
  folder: {
    async pick() {
      const r = D ? await D.pickFolder() : await need("QuickMemo").pickFolder();
      return D ? r || null : (r && r.folder) || null;
    },
    async info() {
      const r = D ? await D.folderInfo() : await need("QuickMemo").folderInfo();
      return D ? r || null : (r && r.folder) || null;
    },
    async write(name, text) {
      const r = D ? await D.folderWrite({ name, text }) : await need("QuickMemo").folderWrite({ name, text });
      if (r && r.error) throw new Error(r.error);
    },
    async remove(name) {
      const r = D ? await D.folderRemove({ name }) : await need("QuickMemo").folderRemove({ name });
      if (r && r.error) throw new Error(r.error);
    },
    async clear() { if (D) await D.folderClear(); else await need("QuickMemo").folderClear(); },
  },
  // 다른 앱으로 보내기 (카카오톡, 메일 등)
  async share(title, text) { await need("QuickMemo").shareText({ title, text }); },
  // 클립보드에 복사 (앱 화면에서는 웹 복사가 막힐 때가 있다)
  async copy(text) { await need("QuickMemo").copyText({ text }); },
  // 클립보드의 글 (웹의 붙여 넣기 권한 창 없이)
  async readClipboard() {
    const r = D ? await D.readClipboard() : await need("QuickMemo").readClipboard();
    return (r && r.text) || "";
  },
  // 웹 페이지를 받아 온다 (앱은 브라우저의 CORS 제한이 없다) → { url, html }
  async fetchPage(url) {
    const r = D ? await D.fetchPage(url) : await need("QuickMemo").fetchUrl({ url });
    if (!r || r.error) throw new Error((r && r.error) || "페이지를 받아 오지 못했어요");
    return { url: r.url || url, html: r.html || "" };
  },
  // 검색 키로 찾기 (Tavily·Brave): 앱은 CORS 제한 없이 보낸다. req = { method, url, headers, body } → { status, json }
  // 웹(PWA)에서는 null을 돌려주고, 부르는 쪽이 브라우저 fetch로 보낸다.
  async searchApi(req) {
    if (D) {
      if (typeof D.searchApi !== "function") return null; // 예전 컴퓨터 앱
      const r = await D.searchApi(req);
      if (!r || r.error) throw new Error((r && r.error) || "검색 서비스에 연결하지 못했어요");
      return { status: r.status, json: r.json };
    }
    const http = plug("CapacitorHttp");
    if (!http || typeof http.request !== "function") return null;
    const r = await http.request({ url: req.url, method: req.method, headers: req.headers, data: req.body ? JSON.parse(req.body) : undefined, responseType: "json", connectTimeout: 15000, readTimeout: 20000 });
    let json = r && r.data;
    if (typeof json === "string") { try { json = JSON.parse(json); } catch { json = null; } }
    return { status: r ? r.status : 0, json };
  },
  // 메모 칸에 커서를 둔 뒤 키보드를 올린다
  async keyboard() { await need("QuickMemo").showKeyboard(); },
  // 맨 처음 화면에서 뒤로 가기: 앱을 뒤로 보낸다
  async exit() { await need("QuickMemo").exitApp(); },

  // 위젯에 보여 줄 메모 (고정 먼저, 최근 순)
  async widget(items) {
    if (!this.has("widget")) return;
    try { await plug("QuickMemo").setWidgetData({ json: JSON.stringify(items) }); } catch { /* 위젯은 되면 좋은 것 */ }
  },

  // 받아쓰기: 휴대폰 음성 인식. 앱이 조용해져도 멈추기 전까지 계속 듣는다
  speech: {
    async prepare() {
      const qm = need("QuickMemo");
      const a = await qm.speechAvailable();
      if (!a || !a.available) throw new Error("이 휴대폰에서 음성 인식을 쓸 수 없어요. Google 앱이 켜져 있는지 확인해 주세요.");
      let p = await qm.checkPermissions();
      if (!p || p.microphone !== "granted") p = await qm.requestPermissions({ permissions: ["microphone"] });
      if (!p || p.microphone !== "granted") throw new Error("마이크 권한을 허용해 주세요. 휴대폰 설정 → 앱 → Mneme → 권한");
    },
    // h: onPartial(글), onFinal(글), onError(알림말), onEnd()
    async run(h) {
      const qm = need("QuickMemo");
      const state = { on: true, handle: null };
      speechState = state;
      const finish = () => {
        if (!state.on) return;
        state.on = false;
        if (state.handle) { try { Promise.resolve(state.handle.remove()).catch(() => {}); } catch { /* 이미 없음 */ } }
        if (speechState === state) speechState = null;
        h.onEnd();
      };
      state.handle = await qm.addListener("speech", (d) => {
        if (!state.on || !d) return;
        if (d.type === "partial") h.onPartial(d.text || "");
        else if (d.type === "final") h.onFinal(d.text || "");
        else if (d.type === "error") h.onError(d.text || "음성 인식이 멈췄어요.");
        else if (d.type === "end") finish();
      });
      try { await qm.speechStart({ language: "ko-KR" }); } catch (e) { finish(); throw e; }
    },
    stop() {
      const qm = plug("QuickMemo");
      if (qm) Promise.resolve(qm.speechStop()).catch(() => {});
    },
    get running() { return Boolean(speechState && speechState.on); },
  },
};

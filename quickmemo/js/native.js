// 퀵메모 안드로이드 앱 연결 — 앱(Capacitor) 안에서만 일하고, 웹(PWA)에서는 아무것도 하지 않는다.
// 앱 쪽에는 QuickMemo(직접 만든 것: 위젯·공유·캘린더·링크 열기), LocalNotifications(알림), SpeechRecognition(받아쓰기)이 있다.

const Cap = window.Capacitor;
const isNative = Boolean(Cap && typeof Cap.isNativePlatform === "function" && Cap.isNativePlatform());
const plugins = {};
function plug(name) {
  if (!isNative) return null;
  if (!plugins[name]) {
    try { plugins[name] = Cap.registerPlugin(name); } catch { plugins[name] = null; }
  }
  return plugins[name];
}
const available = (name) => isNative && typeof Cap.isPluginAvailable === "function" && Cap.isPluginAvailable(name);

const FEATURES = {
  open: () => available("QuickMemo"),
  calendar: () => available("QuickMemo"),
  widget: () => available("QuickMemo"),
  remind: () => available("LocalNotifications"),
  speech: () => available("SpeechRecognition"),
};

let speechState = null;

export const native = {
  is: isNative,
  has(feature) { return Boolean(isNative && FEATURES[feature] && FEATURES[feature]()); },

  // 위젯 버튼·공유·알림을 눌러 앱이 열렸을 때 할 일을 onAction으로 넘긴다
  async init({ onAction }) {
    if (!isNative) return;
    const qm = plug("QuickMemo");
    if (qm && this.has("widget")) {
      try { await qm.addListener("action", (a) => onAction(a)); } catch { /* 없음 */ }
      try { const r = await qm.takeAction(); if (r && r.action) onAction(r.action); } catch { /* 없음 */ }
    }
    const ln = plug("LocalNotifications");
    if (ln && this.has("remind")) {
      try {
        await ln.addListener("localNotificationActionPerformed", (e) => {
          const extra = (e && e.notification && e.notification.extra) || {};
          if (extra.memoId) onAction({ type: "open", id: extra.memoId });
        });
      } catch { /* 없음 */ }
    }
  },

  open(url) { return plug("QuickMemo").openUrl({ url }); },

  // 휴대폰 캘린더 앱의 '일정 추가' 화면을 채워서 연다
  calendar(title, r) {
    const begin = r.date.getTime();
    let end;
    if (r.hasTime) end = (r.until || new Date(begin + 3600e3)).getTime();
    else { const last = r.end || r.date; end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime(); }
    return plug("QuickMemo").addCalendarEvent({ title, begin, end, allDay: !r.hasTime });
  },

  // 정한 시각에 휴대폰 알림
  async remind(title, at, memoId) {
    const ln = plug("LocalNotifications");
    let p = await ln.checkPermissions();
    if (p.display !== "granted") p = await ln.requestPermissions();
    if (p.display !== "granted") throw new Error("알림 권한이 꺼져 있어요. 휴대폰 설정 → 앱 → 퀵메모 → 알림을 켜 주세요.");
    const id = Math.floor(at.getTime() / 1000) % 2147483647;
    await ln.schedule({ notifications: [{ id, title, body: "퀵메모 알림", schedule: { at, allowWhileIdle: true }, extra: { memoId } }] });
  },

  // 위젯에 보여 줄 메모 (고정 먼저, 최근 순)
  widget(items) {
    const qm = plug("QuickMemo");
    if (!qm || !this.has("widget")) return Promise.resolve();
    return qm.setWidgetData({ json: JSON.stringify(items) }).catch(() => {});
  },

  // 받아쓰기: 휴대폰 음성 인식. 조용해지면 멈추므로, 멈추기 전까지 다시 켠다
  speech: {
    async prepare() {
      const sr = plug("SpeechRecognition");
      const a = await sr.available();
      if (!a || !a.available) throw new Error("이 휴대폰에서 음성 인식을 쓸 수 없어요. Google 앱이 켜져 있는지 확인해 주세요.");
      let p = await sr.checkPermissions();
      if (p.speechRecognition !== "granted") p = await sr.requestPermissions();
      if (p.speechRecognition !== "granted") throw new Error("마이크 권한을 허용해 주세요. 휴대폰 설정 → 앱 → 퀵메모 → 권한");
    },
    async run(h) {
      const sr = plug("SpeechRecognition");
      const opts = { language: "ko-KR", maxResults: 1, partialResults: true, popup: false };
      let last = "";
      const state = { on: true, handles: [] };
      speechState = state;
      const finish = () => {
        if (!state.on) return;
        state.on = false;
        for (const x of state.handles) { try { x.remove(); } catch { /* 이미 없음 */ } }
        if (speechState === state) speechState = null;
        h.onEnd();
      };
      state.handles.push(await sr.addListener("partialResults", (d) => {
        last = ((d && d.matches) || [])[0] || "";
        h.onPartial(last);
      }));
      state.handles.push(await sr.addListener("listeningState", async (d) => {
        if (!d || d.status !== "stopped" || !state.on) return;
        if (last) { h.onFinal(last); last = ""; }
        if (h.shouldContinue()) { try { await sr.start(opts); return; } catch { /* 끝 */ } }
        finish();
      }));
      try { await sr.start(opts); } catch (e) { finish(); throw e; }
    },
    async stop() {
      try { await plug("SpeechRecognition").stop(); } catch { /* 이미 멈춤 */ }
    },
    get running() { return Boolean(speechState && speechState.on); },
  },
};

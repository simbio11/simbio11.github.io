// 퀵메모 안드로이드 앱 연결 — 앱(Capacitor) 안에서만 일하고, 웹(PWA)에서는 아무것도 하지 않는다.
// 앱 쪽에는 QuickMemo(직접 만든 것: 위젯·공유·캘린더·링크 열기·받아쓰기)와 LocalNotifications(알림)가 있다.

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
  speech: () => available("QuickMemo"),
  files: () => available("QuickMemo"),
  share: () => available("QuickMemo"),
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
    // 안드로이드 12+: 정확한 시각에 울리려면 '알람 및 리마인더' 허용이 따로 필요하다
    let exact = true;
    try {
      const ex = await ln.checkExactNotificationSetting();
      if (ex && ex.exact_alarm && ex.exact_alarm !== "granted") {
        exact = window.confirm("정확한 시각에 알리려면 '알람 및 리마인더' 허용이 필요해요.\n설정 화면을 열까요?\n(취소하면 알림이 몇 분 늦을 수 있어요)");
      }
    } catch { /* 예전 안드로이드: 그냥 정확하게 */ }
    const id = Math.floor(at.getTime() / 1000) % 2147483647;
    await ln.schedule({ notifications: [{ id, title, body: "퀵메모 알림", schedule: { at, allowWhileIdle: true }, isExactNotification: exact, extra: { memoId } }] });
  },

  // 파일로 저장: 휴대폰 '파일' 화면에서 둘 곳을 고른다. { saved: true|false }
  saveFile(name, text, mime) { return plug("QuickMemo").saveFile({ name, text, mime }); },
  // 다른 앱으로 보내기 (카카오톡, 메일 등)
  share(title, text) { return plug("QuickMemo").shareText({ title, text }); },

  // 위젯에 보여 줄 메모 (고정 먼저, 최근 순)
  widget(items) {
    const qm = plug("QuickMemo");
    if (!qm || !this.has("widget")) return Promise.resolve();
    return qm.setWidgetData({ json: JSON.stringify(items) }).catch(() => {});
  },

  // 받아쓰기: 휴대폰 음성 인식. 앱이 조용해져도 멈추기 전까지 계속 듣는다
  speech: {
    async prepare() {
      const qm = plug("QuickMemo");
      const a = await qm.speechAvailable();
      if (!a || !a.available) throw new Error("이 휴대폰에서 음성 인식을 쓸 수 없어요. Google 앱이 켜져 있는지 확인해 주세요.");
      let p = await qm.checkPermissions();
      if (p.microphone !== "granted") p = await qm.requestPermissions({ permissions: ["microphone"] });
      if (p.microphone !== "granted") throw new Error("마이크 권한을 허용해 주세요. 휴대폰 설정 → 앱 → 퀵메모 → 권한");
    },
    // h: onPartial(글), onFinal(글), onError(알림말), onEnd()
    async run(h) {
      const qm = plug("QuickMemo");
      const state = { on: true, handle: null };
      speechState = state;
      const finish = () => {
        if (!state.on) return;
        state.on = false;
        if (state.handle) { try { state.handle.remove(); } catch { /* 이미 없음 */ } }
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
    stop() { plug("QuickMemo").speechStop().catch(() => {}); },
    get running() { return Boolean(speechState && speechState.on); },
  },
};

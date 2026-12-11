// Mneme 화면 — 메모장, 목록, 설정. 엔진(계산·날짜·단어·AI·저장)을 화면에 잇는다.
import { analyzeMemo, applyToLine, selectionStats } from "./calc.js";
import { findDates, dateLabel, dateTag, dateGhost, eventTitle, googleCalendarUrl } from "./dates.js";
import { detectLine, parseAiLine, aiCompletion, aiHelpText, AI_PRESETS, slashMatches, tagsOf, todoCount, continueList } from "./smart.js";
import { buildVocab, suggest, currentWord } from "./words.js";
import {
  PROVIDERS, PIDS, shortLabel, fetchModels, complete, parseJsonLoose, transcribe,
  TEMPLATES, stamp, toFrontmatter, safeTitle, coerce, organizedNote, buildPrompt, buildAskPrompt, readAnswer, readPartial, fastModelOf, completeWeb, webCapable,
} from "./ai.js";
import { memos, audio, kv } from "./store.js";
import { native } from "./native.js";
import { gatherFacts, questionNeeds, sourcesFor, searchRequest, readSearch, SearchError, SEARCH_SERVICES } from "./lookup.js";
import {
  searchMemos, relatedMemos, makeIndex, needsTidy, tidyHash, buildTidyPrompt, readTidy, eventDate, buildRecallPrompt, readRecall,
  periodOf, memosIn, openTodos, upcomingEvents, buildReviewPrompt, reviewMemoBody, reviewNudge,
  pendingQuestions, needsAnswer, buildAnswerPrompt, readAnswers, answerBlock, insertAnswers,
} from "./brain.js";
import { readShared, plainBody, readablePage, actionOf, actionsFor, defaultAction, buildSharePrompt, tidyShare, shareMemoBody } from "./share.js";

const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, "0");
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function say(node, text, kind) { node.textContent = text || ""; node.classList.toggle("err", kind === "err"); node.classList.toggle("ok", kind === "ok"); }
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 없어도 됨 */ } };

// ======================= 설정 (이 브라우저에만)
const LS = "quickmemo.settings.v1"; // 저장 이름은 예전 이름(퀵메모) 그대로 둔다 (설정·키가 이어지게)
const blank = () => ({
  keys: {}, bases: {}, models: {},
  organize: { provider: "", model: "" }, perTemplate: {},
  stt: { mode: "browser", model: "" },
  weekStart: 1, pmGuess: true, hidden: [],
  askSpeed: "fast", // @명령: fast = 가벼운 모델·생각 줄이기, smart = 고른 모델 그대로
  // 똑똑한 AI: 자동 정리, 비슷한 메모, 돌아보기 권하기. since = 자동 정리를 켠 때(그 전에 고친 메모는 따로 눌러야 정리)
  // answer: ?로 끝나는 줄에 답 달기(answerSince 뒤에 고친 메모만), web: 메모 밖 정보는 웹 검색, keyHint: 키가 없을 때 메모 아래에 알리기
  smart: { tidy: true, related: true, review: true, since: 0, answer: true, web: true, answerSince: 0, keyHint: true },
  // 검색 키: 웹 검색을 못 하는 AI(딥시크 등)도 앱이 먼저 찾아서 답하게. service = tavily | brave
  search: { service: "tavily", key: "" },
});
function loadSettings() {
  try {
    const s = JSON.parse(lsGet(LS) || "null");
    const out = s ? { ...blank(), ...s } : blank();
    out.smart = { ...blank().smart, ...(s && s.smart) };
    out.search = { ...blank().search, ...(s && s.search) };
    return out;
  } catch { return blank(); }
}
let S = loadSettings();
if (!S.smart.since || !S.smart.answerSince) {
  if (!S.smart.since) S.smart.since = Date.now();
  if (!S.smart.answerSince) S.smart.answerSince = Date.now();
  try { localStorage.setItem(LS, JSON.stringify(S)); } catch { /* 다음에 */ }
}
function saveSettings() { try { localStorage.setItem(LS, JSON.stringify(S)); } catch { toast("설정을 저장하지 못했어요 (브라우저 저장 공간이 막힘)"); } }
const keyOf = (pid) => (S.keys[pid] || "").trim();
const baseOf = (pid) => (PROVIDERS[pid].custom ? (S.bases[pid] || "").trim().replace(/\/+$/, "") : PROVIDERS[pid].base);
const ready = (pid) => Boolean(keyOf(pid) && baseOf(pid));
const cfg = (pid) => ({ key: keyOf(pid), base: baseOf(pid) });
const modelList = (pid) => { const got = (S.models[pid] && S.models[pid].chat) || []; return got.length ? got : PROVIDERS[pid].suggest; };
// 처음 고를 모델: 추천 모델이 받은 목록에 있으면 그것, 없으면 목록 맨 위(최신)
const defaultModel = (pid) => { const ids = modelList(pid); return PROVIDERS[pid].suggest.find((m) => ids.includes(m)) || ids[0] || ""; };
function pickFor(tplName) {
  const o = S.perTemplate[tplName];
  if (o && o.provider && o.model && ready(o.provider)) return o;
  const d = S.organize;
  if (d.provider && d.model && ready(d.provider)) return d;
  const first = PIDS.find(ready);
  return first ? { provider: first, model: defaultModel(first) } : null;
}

// ======================= 알림
let toastTimer;
function toast(text, action) {
  const t = $("#toast"), b = $("#toast-act");
  $("#toast-text").textContent = text;
  if (action) { b.textContent = action.label; b.hidden = false; b.onclick = () => { t.hidden = true; action.run(); }; }
  else { b.hidden = true; b.onclick = null; }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 6000 : 2600);
}

// ======================= 메모
const ta = $("#memo"), mirror = $("#mirror");
let all = []; // 저장된 메모들
let cur = null; // 지금 연 메모
let baseVocab = new Map(); // 지금 메모를 뺀 나머지 메모의 단어
let lines = [], calcRes = [], dateRes = [], tagRes = [], smartRes = [], fmEnd = 0;
const NO_SMART = { marks: [], ghost: null, chips: [], claims: [], ai: null };
const overlaps = (a, b, claims) => claims.some(([x, y]) => a < y && b > x);

const newId = () => `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
function blankMemo() { const now = Date.now(); return { id: newId(), body: "", createdAt: now, updatedAt: now, pinned: false, audioIds: [] }; }
const isSaved = (m) => all.some((x) => x.id === m.id);

const FM = /^---\n([\s\S]*?)\n---(?:\n|$)/;
function titleOf(body) {
  const b = String(body || "");
  const fm = FM.exec(b);
  if (fm) { const t = /^title:\s*(.+)$/m.exec(fm[1]); if (t) return t[1].trim().replace(/^"(.*)"$/, "$1"); }
  const rest = fm ? b.slice(fm[0].length) : b;
  const line = rest.split("\n").map((l) => l.replace(/^\s*(#{1,6}\s+|[-*•]\s+(\[[ xX]\]\s+)?|>\s*)/, "").trim()).find(Boolean);
  return (line || "").slice(0, 60) || "제목 없음";
}
// 목록·위젯에 쓸 제목: 직접 단 제목(머리말)이 없으면 자동 정리가 단 제목
const autoTitle = (m) => (m.auto && m.auto.title && !FM.test(m.body) ? m.auto.title : "");
const cardTitle = (m) => autoTitle(m) || titleOf(m.body);
const autoTags = (m) => (m.auto && m.auto.tags) || [];
const allTags = (m) => [...new Set([...tagsOf(m.body), ...autoTags(m)])];
function cardPreview(m) {
  if (!autoTitle(m)) return previewOf(m.body);
  return m.body.split("\n").map((l) => l.trim()).filter(Boolean).join(" · ").slice(0, 120);
}
function previewOf(body) {
  const b = String(body || "");
  const fm = FM.exec(b);
  const rest = (fm ? b.slice(fm[0].length) : b).split("\n").map((l) => l.trim()).filter(Boolean);
  return rest.slice(1).join(" · ").replace(/^#+\s*/, "").slice(0, 120);
}
function whenText(ts) {
  const d = new Date(ts), now = new Date();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return `오늘 ${hm}`;
  if (d.getFullYear() === now.getFullYear()) return `${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${hm}`;
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

// ---- 분석: 줄마다 계산 결과와 날짜를 찾는다
const TAG_RE = /\((\d{1,2})\.(\d{1,2})\)/g;
function analyze() {
  const text = ta.value;
  lines = text.split("\n");
  checkPend();
  // 맨 위 --- 머리말(AI 정리 결과 등)은 계산·날짜를 보지 않는다
  fmEnd = 0;
  if (lines[0] === "---") { const k = lines.indexOf("---", 1); if (k > 0) fmEnd = k + 1; }
  const now = new Date();
  const opts = { weekStart: Number(S.weekStart), pmGuess: Boolean(S.pmGuess) };
  // 단위·환율·시간 계산·연락처·@AI 등 → 그 자리는 날짜·계산이 건드리지 않는다
  const ctx = { now, rates: fx && fx.rates, ratesDate: fx && fx.date, mapApp: S.mapApp || "naver", pick, aiReady: aiReady() };
  smartRes = lines.map((l, i) => (i < fmEnd ? NO_SMART : detectLine(l, ctx)));
  dateRes = lines.map((l, i) => (i < fmEnd || smartRes[i].ai ? [] : findDates(l, now, opts).filter((r) => !overlaps(r.index, r.index + r.length, smartRes[i].claims))));
  tagRes = lines.map((l, i) => (i < fmEnd || smartRes[i].ai ? [] : [...l.matchAll(TAG_RE)].map((m) => ({ index: m.index, length: m[0].length, m: +m[1], d: +m[2] }))));
  const ranges = lines.map((l, i) => (i < fmEnd ? [[0, l.length]] : [
    ...dateRes[i].map((r) => [r.index, r.index + r.length]),
    ...tagRes[i].map((t) => [t.index, t.index + t.length]),
    ...smartRes[i].claims,
  ]));
  calcRes = analyzeMemo(text, ranges);
  if (smartRes.some((r) => r.needRates || (r.usedFx && fxStale()))) refreshRates();
  renderMirror();
  renderSuggest();
}
// 날짜 표현 바로 뒤에 붙은 (12.02) 표시
function tagAfter(i, r) {
  const line = lines[i] || "", after = r.index + r.length;
  return tagRes[i].find((t) => t.index >= after && /^\s*$/.test(line.slice(after, t.index))) || null;
}
// (12.02)가 붙은 날짜는 그 날로 고정: 연도는 메모를 쓴 날에 가장 가까운 해
function effective(i, r) {
  const t = tagAfter(i, r);
  if (!t) return r;
  const base = new Date(cur.createdAt || Date.now());
  let best = null;
  for (const y of [base.getFullYear() - 1, base.getFullYear(), base.getFullYear() + 1]) {
    const d = new Date(y, t.m - 1, t.d, r.hasTime ? r.date.getHours() : 0, r.hasTime ? r.date.getMinutes() : 0);
    if (d.getMonth() !== t.m - 1) continue;
    if (!best || Math.abs(d - base) < Math.abs(best - base)) best = d;
  }
  if (!best) return r;
  const out = { ...r, date: best, past: best < new Date() };
  if (r.until) out.until = new Date(best.getTime() + (r.until - r.date));
  if (r.end) out.end = new Date(best.getFullYear(), best.getMonth(), best.getDate() + Math.round((r.end - r.date) / 864e5));
  return out;
}
function ghostFor(i) {
  if (asking && asking.memo === cur) {
    const lr = liveRange();
    if (lr ? i === lineAt(lr[1]) && asking.live.mode === "add" : askLine(asking) === i) return lr ? { text: "▍", cls: "busy caret" } : { text: "✦ AI가 쓰는 중…", cls: "busy" };
  }
  const parts = [];
  let warn = false;
  const c = calcRes[i] || { kind: "none" };
  if (c.kind === "calc") parts.push(`= ${c.text}${c.note ? ` (${c.note})` : ""}`);
  if (c.kind === "info") parts.push(`= ${c.text}`);
  if (c.kind === "stale") { parts.push(`→ = ${c.text}`); warn = true; }
  const sm = smartRes[i];
  if (sm && sm.ghost) { parts.push(sm.ghost); if (sm.warn) warn = true; }
  for (const r of dateRes[i]) if (!tagAfter(i, r)) parts.push(`→ ${dateGhost(r)}`);
  return parts.length ? { text: parts.join("   "), warn } : null;
}
// 거울: 글자는 투명, 날짜 밑줄과 줄 끝 회색 결과만 보인다
function renderMirror() {
  const frag = document.createDocumentFragment();
  const live = liveRange(), pr = live || pendRange();
  const seen = live ? asking.live.seen : pend && pend.seen;
  const age = !live && pr ? Date.now() - pend.at : 1e9;
  let off = 0;
  lines.forEach((line, i) => {
    if (i) frag.append("\n");
    const ls = off;
    off += line.length + 1;
    // AI 수정본 줄(고친 경우는 바뀐 줄만)은 바탕색으로 보여 준다
    let box = frag;
    if (pr && ls >= pr[0] && ls + line.length <= pr[1] && line.trim() && !(seen && seen.has(line))) {
      box = el("span", "aip" + (age < 700 ? " fresh" : ""));
      if (age < 700) box.style.animationDelay = `-${age}ms`;
      frag.append(box);
    }
    const marks = dateRes[i].map((r) => [r.index, r.index + r.length, "dt"]);
    const c = calcRes[i];
    if (c && c.kind === "stale") marks.push([c.replaceFrom, c.replaceTo, "stale"]);
    const busy = asking && asking.memo === cur && askLine(asking) === i;
    for (const m of (smartRes[i] || NO_SMART).marks) if (m[1] > m[0]) marks.push(busy && m[2] === "ai" ? [m[0], m[1], "ai busy"] : m);
    marks.sort((a, b) => a[0] - b[0]);
    let pos = 0;
    for (const [a, b, cls] of marks) {
      if (a < pos) continue;
      if (a > pos) box.append(line.slice(pos, a));
      box.append(el("span", cls, line.slice(a, b)));
      pos = b;
    }
    if (pos < line.length) box.append(line.slice(pos));
    const g = ghostFor(i);
    if (g) {
      const anchor = el("span", "anchor");
      anchor.append(el("span", "ghost" + (g.warn ? " warn" : "") + (g.cls ? " " + g.cls : ""), g.text));
      frag.append(anchor);
    }
  });
  frag.append("\u200b"); // 마지막 빈 줄도 높이를 갖게
  mirror.replaceChildren(frag);
  ta.scrollTop = 0;
  fitGhosts();
}
// 줄 끝에 자리가 모자라면 회색 결과를 줄임표로 자르고, 너무 좁으면 숨긴다(그 줄에 커서를 두면 제안 줄에 다 나온다)
function fitGhosts() {
  const box = mirror.getBoundingClientRect();
  if (!box.width) return;
  const right = box.right - 16;
  for (const g of mirror.querySelectorAll(".ghost")) {
    const r = g.getBoundingClientRect();
    if (r.right <= right + 0.5) continue;
    const room = Math.floor(right - r.left);
    if (room < 56) { g.hidden = true; continue; }
    g.classList.add("cut");
    g.style.maxWidth = `${room}px`;
  }
}
window.addEventListener("resize", () => { if (!$("#view-memo").hidden) renderMirror(); });

// ---- 키보드 위 제안 줄
const lineStart = (i) => { let p = 0; for (let k = 0; k < i; k++) p += lines[k].length + 1; return p; };
function lineAt(pos) { let p = 0; for (let i = 0; i < lines.length; i++) { if (pos <= p + lines[i].length) return i; p += lines[i].length + 1; } return lines.length - 1; }
function vocabFor(text, w) {
  // 지금 메모의 단어도 쓰되, 쓰고 있는 낱말(아직 덜 친 것)은 빼고 센다
  const own = buildVocab([{ body: text.slice(0, w.start) + " " + text.slice(w.end), updatedAt: Date.now() }]);
  const v = new Map(baseVocab);
  for (const [k, x] of own) { const y = v.get(k); v.set(k, y ? { count: y.count + x.count, last: Math.max(y.last, x.last) } : x); }
  return v;
}
let chipActions = [];
function chip(label, cls, run, tab = true) {
  const b = el("button", "chip" + (cls ? " " + cls : ""), label);
  b.type = "button";
  b.addEventListener("click", () => { run(); });
  if (tab) chipActions.push(run);
  return b;
}
function renderSuggest() {
  const bar = $("#suggest");
  chipActions = [];
  if (isListening() || sheetOpen || $("#view-memo").hidden) { bar.hidden = true; return; }
  // AI 수정본이 떠 있으면 고를 때까지 그것만 (메모 칸 밖을 눌러도 남는다)
  const ai = aiBar();
  if (pendRange() || (asking && asking.memo === cur) || (ai.length && document.activeElement !== ta)) { bar.replaceChildren(...ai); bar.hidden = !ai.length; return; }
  if (document.activeElement !== ta) { bar.hidden = true; return; }
  const text = ta.value, caret = ta.selectionStart, collapsed = ta.selectionStart === ta.selectionEnd;
  const i = lineAt(caret), ls = lineStart(i), line = lines[i] || "";
  const before = text.slice(ls, caret);
  const sm = smartRes[i] || NO_SMART;
  const chips = [...ai];
  let completing = false, m;
  // 0) 쓰는 중인 특수 입력: @명령, /빠른 입력, #태그, [[메모 링크
  if (collapsed && (m = /^\s*@([가-힣A-Za-z]*)$/.exec(before)) && caret === ls + line.length) {
    completing = true;
    // 고르면 '@요약 '까지만 넣고 이어서 쓰게 둔다 (보내기는 엔터나 [AI에게 보내기])
    // '@할'처럼 덜 쓴 명령이면 명령 칩이 먼저, 다 쓴 명령이나 자유 질문이면 보내기가 먼저
    const pre = AI_PRESETS.filter((x) => x.key.startsWith(m[1])).map((p) => chip(`@${p.key} · ${p.desc}`, "", () => replaceRange(ls, ls + line.length, `@${p.key} `)));
    const send = m[1] && sm.ai && sm.ai.text ? [sendChip(i)] : [];
    chips.push(...(aiCompletion(line) ? [...pre, ...send] : [...send, ...pre]));
  } else if (collapsed && (m = /(?:^|\s)\/([가-힣A-Za-z]*)$/.exec(before))) {
    completing = true;
    const start = caret - m[1].length - 1;
    for (const c of slashMatches(m[1])) chips.push(chip(`/${c.key} · ${c.desc}`, "", () => replaceRange(start, caret, c.make(new Date()))));
  } else if (collapsed && (m = /(?:^|\s)#([가-힣ㄱ-ㅣA-Za-z0-9_]*)$/.exec(before))) {
    completing = true;
    const start = caret - m[1].length;
    for (const t of tagSuggest(m[1])) chips.push(chip(`#${t}`, "word", () => replaceRange(start, caret, `${t} `)));
  } else if (collapsed && (m = /\[\[([^\]\n]*)$/.exec(before))) {
    completing = true;
    const start = caret - m[1].length - 2;
    const close = text.slice(caret).startsWith("]]") ? 2 : 0;
    for (const t of linkSuggest(m[1])) chips.push(chip(t, "word", () => replaceRange(start, caret + close, `[[${t}]]`)));
  }
  // 1) 쓰던 단어의 후보
  if (!completing) {
    const w = collapsed ? currentWord(text, caret) : null;
    if (w) for (const x of suggest(w.word, vocabFor(text, w), { hidden: new Set(S.hidden) })) chips.push(chip(x, "word", () => replaceRange(w.start, w.end, x)));
  }
  // 2) @AI 줄
  if (!completing && sm.ai && sm.ai.text && !(asking && asking.memo === cur && askLine(asking) === i)) chips.unshift(sendChip(i));
  // 3) 여러 줄을 고르면 엑셀 아래 상태 줄처럼: 합계·평균·최대·최소·개수
  const sel = collapsed ? null : selStats();
  if (sel) {
    chips.push(chip(`합계 ${sel.text.sum}`, "primary", () => copyText(sel.text.sum, "합계를 복사했어요")));
    chips.push(chip(`평균 ${sel.text.avg}`, "", () => copyText(sel.text.avg, "평균을 복사했어요")));
    chips.push(chip(`최대 ${sel.text.max}`, "", () => copyText(sel.text.max, "최댓값을 복사했어요")));
    chips.push(chip(`최소 ${sel.text.min}`, "", () => copyText(sel.text.min, "최솟값을 복사했어요")));
    chips.push(chip(`${sel.count}개`, "", () => copyText(String(sel.count), "개수를 복사했어요")));
  }
  // 4) 이 줄의 계산
  const c = calcRes[i];
  if (c && c.kind === "calc") chips.push(chip(`= ${c.text} 적용${c.note ? ` (${c.note})` : ""}`, "primary", () => applyCalc(i)));
  if (c && c.kind === "info") chips.push(chip(`${c.text} 복사`, "primary", () => copyText(c.text)));
  if (c && c.kind === "stale") chips.push(chip(`다시 계산 → ${c.text}`, "primary", () => applyCalc(i)));
  const pending = calcRes.filter((r) => r.kind === "calc" || r.kind === "stale").length;
  if (pending > 1) chips.push(chip(`계산 모두 적용 (${pending})`, "", applyAllCalc));
  // 5) 단위·환율·시간·할 일·연락처·뽑기·링크
  for (const x of sm.chips) chips.push(chip(x.label, x.primary ? "primary" : "", () => runAct(i, x.act)));
  // 6) 이 줄의 날짜
  for (const r of dateRes[i] || []) {
    if (!tagAfter(i, r)) chips.push(chip(`${dateTag(r)} 붙이기`, "", () => addTag(i, r)));
    chips.push(chip(`캘린더 · ${dateLabel(effective(i, r))}`, "", () => openCal(i, r)));
    if (native.has("remind")) chips.push(chip("⏰ 알림", "", () => remindAt(i, r)));
  }
  bar.replaceChildren(...chips);
  bar.hidden = !chips.length;
}
function sendChip(i) { warmAi(); return chip(`AI에게 보내기 · ${askWho()}`, "primary", () => sendAsk(i)); }
// 태그 후보: 모든 메모의 #태그를 많이 쓴 순서로
function tagSuggest(prefix) {
  const v = new Map();
  for (const m of [...all.filter((x) => x.id !== cur.id), { body: ta.value, updatedAt: Date.now() }]) {
    for (const t of tagsOf(m.body)) { const y = v.get(t) || { count: 0, last: 0 }; y.count++; y.last = Math.max(y.last, m.updatedAt || 0); v.set(t, y); }
  }
  if (!prefix) return [...v].sort((a, b) => b[1].count - a[1].count).slice(0, 6).map(([t]) => t);
  return suggest(prefix, v, { limit: 6 });
}
function linkSuggest(q) {
  const k = q.trim().toLowerCase();
  return all.filter((m) => m.id !== cur.id && m.body.trim()).sort((a, b) => b.updatedAt - a.updatedAt)
    .map((m) => titleOf(m.body)).filter((t, idx, arr) => arr.indexOf(t) === idx && (!k || t.toLowerCase().includes(k))).slice(0, 6);
}
// 제안 칩이 하는 일
function runAct(i, act) {
  const ls = lineStart(i), line = lines[i] || "";
  if (act.type === "append") { const end = ls + line.replace(/\s+$/, "").length; replaceRange(end, ls + line.length, act.text); }
  else if (act.type === "insert") replaceRange(ls + act.at, ls + act.at, act.text);
  else if (act.type === "replace") replaceRange(ls + act.from, ls + act.to, act.text);
  else if (act.type === "open") openUrl(act.url);
  else if (act.type === "import") openShare({ url: act.url }, { from: "link" });
  else if (act.type === "copy") copyText(act.text);
  else if (act.type === "memo") openLinked(act.title);
  else if (act.type === "reroll") { for (const k of [...rolls.keys()]) if (k.startsWith(act.key + "#")) rolls.delete(k); analyze(); }
}
function openUrl(url) {
  if (native.has("open")) { native.open(url).catch((e) => toast((e && e.message) || "열지 못했어요")); return; }
  if (/^(tel|sms|mailto):/.test(url)) { location.href = url; return; }
  window.open(url, "_blank", "noopener");
}
// 복사: 앱에서는 휴대폰 클립보드로, 웹에서는 브라우저 복사(안 되면 옛 방식)로
async function copyText(text, done = "복사했어요", fail = "복사하지 못했어요") {
  try {
    if (native.has("copy")) await native.copy(text);
    else if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
    else throw new Error("no clipboard");
    toast(done);
  } catch {
    const t = el("textarea");
    t.value = text; t.setAttribute("readonly", ""); t.style.cssText = "position:fixed;top:-1000px;opacity:0";
    document.body.append(t); t.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    t.remove();
    toast(ok ? done : fail);
  }
}
function openLinked(title) {
  const t = title.toLowerCase();
  const m = all.find((x) => titleOf(x.body) === title) || all.find((x) => titleOf(x.body).toLowerCase() === t);
  if (m) { openMemo(m); return; }
  toast(`'${title}' 메모가 없어요`, { label: "새로 만들기", run: () => { flushSave(); showMemo(blankMemo()); setText(`${title}\n`); } });
}
// 뽑기 결과는 같은 줄이면 그대로 둔다([다시 뽑기]로만 바뀜)
const rolls = new Map();
function pick(key, n, count) {
  const k = `${key}#${n}#${count}`;
  if (!rolls.has(k)) rolls.set(k, Array.from({ length: count }, () => Math.floor(Math.random() * n)));
  return rolls.get(k);
}

// ---- 환율: 하루에 한두 번 받아 이 브라우저에 둔다 (출처: ExchangeRate-API, 안 되면 Frankfurter)
const FX_KEY = "quickmemo.fx";
let fx = (() => { try { return JSON.parse(lsGet(FX_KEY) || "null"); } catch { return null; } })();
let fxBusy = false, fxFailAt = 0;
const fxStale = () => !fx || Date.now() - fx.at > 12 * 3600e3;
const FX_SOURCES = [
  { url: "https://open.er-api.com/v6/latest/USD", read: (j) => j && j.result === "success" && j.rates },
  { url: "https://api.frankfurter.dev/v1/latest?base=USD", read: (j) => j && j.rates && { USD: 1, ...j.rates } },
];
async function refreshRates() {
  if (fxBusy || !fxStale() || Date.now() - fxFailAt < 5 * 60e3 || !navigator.onLine) return;
  fxBusy = true;
  try {
    for (const src of FX_SOURCES) {
      try {
        const res = await fetch(src.url);
        if (!res.ok) continue;
        const rates = src.read(await res.json());
        if (!rates || !rates.KRW) continue;
        const d = new Date();
        fx = { rates, at: Date.now(), date: `${pad(d.getMonth() + 1)}.${pad(d.getDate())}` };
        lsSet(FX_KEY, JSON.stringify(fx));
        analyze();
        return;
      } catch { /* 다음 출처 */ }
    }
    fxFailAt = Date.now();
  } finally { fxBusy = false; }
}
let suggestQueued = false;
function queueSuggest() { if (suggestQueued) return; suggestQueued = true; requestAnimationFrame(() => { suggestQueued = false; renderSuggest(); }); }

// ---- 글 고치기: 되돌리기(Ctrl+Z)가 되도록 브라우저의 입력으로 넣는다
function replaceRange(start, end, text, { focus = true } = {}) {
  if (focus) {
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(start, end);
    let ok = false;
    try { ok = text ? document.execCommand("insertText", false, text) : document.execCommand("delete"); } catch { ok = false; }
    if (ok) return; // input 이벤트가 onInput을 부른다
  }
  ta.setRangeText(text, start, end, "end");
  onInput();
}
// 바뀐 부분만 갈아 끼운다
function setText(next) {
  const old = ta.value;
  if (old === next) return;
  let a = 0;
  while (a < old.length && a < next.length && old[a] === next[a]) a++;
  let b = 0;
  while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
  replaceRange(a, old.length - b, next.slice(a, next.length - b));
}
// 고른 줄들(줄 일부만 걸쳐도 그 줄 전체)의 계산 값
function selStats() {
  const a = lineAt(ta.selectionStart), b = lineAt(Math.max(ta.selectionStart, ta.selectionEnd - 1));
  if (b <= a) return null;
  return selectionStats(calcRes.slice(a, b + 1));
}
function applyCalc(i) {
  const r = calcRes[i];
  if (!r || (r.kind !== "calc" && r.kind !== "stale")) return;
  const start = lineStart(i), old = lines[i], next = applyToLine(old, r);
  let p = 0;
  while (p < old.length && p < next.length && old[p] === next[p]) p++;
  replaceRange(start + p, start + old.length, next.slice(p));
}
function applyAllCalc() {
  const caretLine = lineAt(ta.selectionStart);
  const next = lines.map((l, i) => applyToLine(l, calcRes[i])).join("\n");
  setText(next);
  const s = lineStart(caretLine);
  ta.setSelectionRange(s + lines[caretLine].length, s + lines[caretLine].length);
  queueSuggest();
}
function addTag(i, r) {
  const at = lineStart(i) + r.index + r.length;
  replaceRange(at, at, ` ${dateTag(r)}`);
}

// ---- 입력
let lastEdit = 0;
function onInput() {
  cur.body = ta.value;
  cur.updatedAt = lastEdit = Date.now();
  queueRelated();
  analyze();
  scheduleSave();
  renderMeta();
  if (cur.body.trim()) $("#try").hidden = true;
}
ta.addEventListener("input", onInput);
ta.addEventListener("focus", renderSuggest);
ta.addEventListener("blur", () => setTimeout(renderSuggest, 0));
document.addEventListener("selectionchange", () => { if (document.activeElement === ta) queueSuggest(); });
ta.addEventListener("click", queueSuggest);
ta.addEventListener("keyup", (e) => { if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End") queueSuggest(); });
// @줄 끝에서 엔터 = AI에게 보내기 (Shift + 엔터는 그냥 줄바꿈). 휴대폰 키보드도 되게 입력 이벤트로 본다
let plainEnter = false;
ta.addEventListener("keydown", (e) => { if (e.key === "Enter") plainEnter = e.shiftKey || e.altKey; });
ta.addEventListener("input", (e) => {
  if (e.inputType !== "insertLineBreak" && e.inputType !== "insertParagraph" && !(e.inputType === "insertText" && e.data === "\n")) return;
  const shift = plainEnter;
  plainEnter = false;
  const v = ta.value, c = ta.selectionStart;
  if (shift || c !== ta.selectionEnd || v[c - 1] !== "\n" || (c < v.length && v[c] !== "\n")) return;
  const ps = v.lastIndexOf("\n", c - 2) + 1;
  const line = v.slice(ps, c - 1), ai = parseAiLine(line), done = aiCompletion(line);
  if (done) { e.stopImmediatePropagation(); replaceRange(ps, c, `@${done.key} `); return; }
  if (!ai || !ai.text || (!aiReady() && !(ai.preset && ai.preset.mode === "local"))) return;
  e.stopImmediatePropagation();
  replaceRange(c - 1, c, "");
  sendAsk(lineAt(ps));
});
// 엔터: 할 일·글머리표·번호 목록을 다음 줄에 이어 준다(빈 항목에서 엔터면 목록 끝)
// 목록·할 일 줄 끝에서 엔터: 줄바꿈이 들어간 바로 뒤에 다음 칸 기호를 붙인다 (빈 칸에서 엔터면 목록을 끝낸다)
ta.addEventListener("input", (e) => {
  if (e.inputType !== "insertLineBreak" && e.inputType !== "insertParagraph") return;
  const v = ta.value, c = ta.selectionStart;
  if (c !== ta.selectionEnd || v[c - 1] !== "\n") return;
  if (c < v.length && v[c] !== "\n") return; // 줄 가운데서 나눈 경우는 그대로
  const ps = v.lastIndexOf("\n", c - 2) + 1;
  const cont = continueList(v.slice(ps, c - 1));
  if (cont == null) return;
  if (cont) replaceRange(c, c, cont);
  else replaceRange(ps, c, "");
});
// 컴퓨터에서: Tab으로 첫 제안을 받는다
ta.addEventListener("keydown", (e) => {
  if (e.key === "Tab" && !e.shiftKey && !e.isComposing && chipActions.length && !$("#suggest").hidden) { e.preventDefault(); chipActions[0](); }
});
// 제안을 눌러도 메모 칸에서 포커스(키보드)가 빠지지 않게
for (const ev of ["mousedown", "pointerdown"]) $("#suggest").addEventListener(ev, (e) => { if (e.target.closest(".chip")) e.preventDefault(); });

// ======================= 저장
let saveTimer = null, dirty = false;
function renderMeta() {
  const m = $("#memo-meta");
  m.replaceChildren();
  if (!cur) return;
  const parts = [];
  if (dirty) parts.push("저장 중…");
  else if (isSaved(cur)) parts.push(`저장됨 · ${whenText(cur.updatedAt)}`);
  else parts.push("새 메모");
  if (cur.pinned) parts.push("고정");
  if (cur.body) parts.push(`${cur.body.length.toLocaleString("en-US")}자`);
  const [td, ta2] = todoCount(cur.body);
  if (ta2) parts.push(`할 일 ${td}/${ta2}`);
  if (cur.audioIds && cur.audioIds.length) parts.push(`녹음 ${cur.audioIds.length}`);
  m.textContent = parts.join(" · ");
}
function scheduleSave() {
  dirty = true;
  renderMeta();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 700);
}
// 지금 메모를 저장한다. 목록(all)은 바로 바뀌고, 브라우저 저장소에 쓰는 것만 뒤따른다
// → 기다리지 않고 바로 다른 메모로 넘어가도 된다(넘어간 뒤 친 글자가 지워지지 않게)
function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!dirty || !cur) return Promise.resolve();
  dirty = false;
  return saveMemo(cur)
    .catch(() => say($("#memo-msg"), "저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.", "err"))
    .then(() => { renderMeta(); refreshSide(); queueAnswer(); queueTidy(); renderAuto(); });
}
// 넓은 화면에서 옆에 늘 보이는 목록을 새로 그린다
function refreshSide() { if (wide && !$("#view-list").hidden) renderList(); }
async function saveMemo(m) {
  const idx = all.findIndex((x) => x.id === m.id);
  if (!m.body.trim() && !(m.audioIds && m.audioIds.length)) {
    // 비운 메모는 지운다
    if (idx >= 0) { all.splice(idx, 1); pushWidget(); await memos.del(m.id); queueFile(() => removeFile(m)); }
    return;
  }
  if (idx >= 0) all[idx] = m; else all.push(m);
  pushWidget();
  await memos.put(m);
  queueFile(() => writeFile(m));
}
function rebuildVocab() { baseVocab = buildVocab(all.filter((m) => !cur || m.id !== cur.id)); }

// ---- 고른 폴더에 .md로 함께 저장
// 안드로이드 앱·컴퓨터 앱: 앱이 폴더 권한을 계속 쥐고 저장한다 (native.folder)
// 웹: 폴더를 고를 수 있는 브라우저(크롬·엣지 컴퓨터판)에서만. 브라우저를 다시 열면 권한을 한 번 더 허용해야 할 수 있다
const nativeFolder = native.has("folder");
const canFolder = nativeFolder || typeof window.showDirectoryPicker === "function";
let folder = null, fileQueue = Promise.resolve(), folderErr = "";
const queueFile = (fn) => {
  if (!folder) return;
  fileQueue = fileQueue.then(fn).then(() => { if (folderErr) { folderErr = ""; renderFolder(); } }).catch((e) => {
    const msg = (e && e.message) || "폴더에 저장하지 못했어요";
    if (msg !== folderErr) { folderErr = msg; toast(msg); renderFolder(); }
  });
};
async function folderOk(ask) {
  if (!folder) return false;
  if (nativeFolder) return folder.ok !== false;
  try {
    const opts = { mode: "readwrite" };
    if ((await folder.queryPermission(opts)) === "granted") return true;
    return ask ? (await folder.requestPermission(opts)) === "granted" : false;
  } catch { return false; }
}
async function putFile(name, text) {
  if (nativeFolder) return native.folder.write(name, text);
  const fh = await folder.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(new Blob([text], { type: "text/markdown" }));
  await w.close();
}
async function dropFile(name) {
  try { if (nativeFolder) await native.folder.remove(name); else await folder.removeEntry(name); } catch { /* 이미 없음 */ }
}
function mdOf(m) {
  const body = m.body.endsWith("\n") ? m.body : m.body + "\n";
  if (body.startsWith("---\n")) return body;
  const p = stamp(new Date(m.createdAt));
  return `${toFrontmatter({ title: cardTitle(m), created: `${p.y}-${p.m}-${p.d} ${p.hh}:${p.mm}`, tags: ["Mneme", ...autoTags(m)] })}\n${body}`;
}
function fileNameOf(m) { const p = stamp(new Date(m.createdAt)); return `${p.y}-${p.m}-${p.d} ${p.hh}${p.mm} ${safeTitle(titleOf(m.body))}.md`; }
async function writeFile(m) {
  if (!(await folderOk(false))) return;
  const name = fileNameOf(m);
  await putFile(name, mdOf(m));
  if (m.file && m.file !== name) await dropFile(m.file);
  if (m.file !== name) { m.file = name; await memos.put(m); }
}
async function removeFile(m) {
  if (!m.file || !(await folderOk(false))) return;
  await dropFile(m.file);
}
function download(name, text, type) {
  if (native.has("files")) {
    native.saveFile(name, text, type.split(";")[0])
      .then((r) => { if (r && r.saved) toast("파일로 저장했어요"); })
      .catch((e) => toast((e && e.message) || "파일로 저장하지 못했어요"));
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el("a");
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ======================= 메모 열기·새로 만들기
function showMemo(m, { caretEnd = true } = {}) {
  if (asking && asking.memo !== m) { const old = asking; asking = null; old.ctl.abort(); old.live = null; ta.readOnly = false; }
  if (pend && pend.memo !== m) pend = null;
  cur = m;
  if (!cur.audioIds) cur.audioIds = [];
  ta.value = m.body;
  if (caretEnd) ta.setSelectionRange(ta.value.length, ta.value.length);
  dirty = false;
  rebuildVocab();
  analyze();
  renderMeta();
  say($("#memo-msg"), "");
  $("#try").hidden = all.some((x) => x.body.trim()) || Boolean(m.body.trim());
  refreshSide();
  renderAuto();
  renderRelated();
  queueAnswer(3000);
  queueTidy(3000);
}
function openMemo(m) {
  flushSave();
  showMemo(m);
  selectTab("memo");
}
function newMemo() {
  flushSave();
  if (cur.body.trim() || cur.audioIds.length) showMemo(blankMemo());
  selectTab("memo");
  ta.focus();
}
$("#btn-new").addEventListener("click", newMemo);
$("#btn-prev").addEventListener("click", () => {
  flushSave();
  const prev = all.filter((m) => m.id !== cur.id).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (!prev) { toast("직전 메모가 없어요"); return; }
  showMemo(prev);
});
const EXAMPLE = "12월 예산\n월급 320만\n월세 65만\n통신비 5.5만\n남는돈 = 월급 - 월세 - 통신비\n이번주 수요일 3시 치과";
$("#try-example").addEventListener("click", () => {
  $("#try").hidden = true;
  ta.focus();
  setText(EXAMPLE);
  const end = EXAMPLE.indexOf("\n이번주");
  ta.setSelectionRange(end, end);
  queueSuggest();
});

const FEATURES = [
  "Mneme 기능 둘러보기 #예시",
  "회식 12만원 4명이서",
  "39000원 20% 할인",
  "견적 100만 부가세 포함",
  "",
  "삼겹살, 밥 등 5만",
  "숙박 2박 × 6만",
  "술 7만 (현금)",
  "합계",
  "평균",
  "합계 4명이서 천원 단위 올림",
  "",
  "5만에서 7만으로 몇 %",
  "대출 1억 4% 30년",
  "반올림(12345, -3)",
  "30평은 몇 ㎡",
  "호텔 120달러 얼마",
  "1시간 30분 + 45분",
  "크리스마스까지 며칠?",
  "내일 9시부터 6시까지 워크숍",
  "1990년생",
  "점심: 김밥, 라면, 돈까스 중 하나",
  "- [ ] 여권 챙기기",
  "- [x] 항공권 예약",
  "고객센터 1588-1234",
  "@할일",
].join("\n");
function tryFeatures() {
  flushSave();
  showMemo(blankMemo());
  selectTab("memo");
  ta.focus();
  setText(FEATURES);
  const at = FEATURES.indexOf("\n");
  ta.setSelectionRange(at, at);
  toast("줄마다 커서를 두면 키보드 위에 제안이 떠요");
}
$("#try-features").addEventListener("click", tryFeatures);
$("#try-features2").addEventListener("click", tryFeatures);

// ======================= 탭
const TABS = ["memo", "list", "set"];
function selectTab(which) {
  if (wide && which === "list") which = "memo"; // 넓은 화면은 목록이 늘 옆에 있다
  for (const t of TABS) {
    $(`#tab-${t}`).setAttribute("aria-selected", String(t === which));
    $(`#view-${t}`).hidden = t !== which && !(wide && t === "list" && which === "memo");
  }
  if (wide && which === "memo") renderList();
  if (which !== "memo") flushSave();
  else renderMirror();
  if (which === "list") renderList();
  if (which === "set") { refreshSettings(); renderWords(); renderFolder(); }
  renderSuggest();
  window.scrollTo(0, 0);
}
for (const t of TABS) $(`#tab-${t}`).addEventListener("click", () => selectTab(t));

// ======================= 넓은 화면(컴퓨터): 왼쪽에 목록, 오른쪽에 메모
const wideMq = matchMedia("(min-width: 900px)");
let wide = wideMq.matches;
function applyLayout() {
  wide = wideMq.matches;
  document.body.classList.toggle("wide", wide);
  $("#tab-list").hidden = wide;
  const now = TABS.find((t) => $(`#tab-${t}`).getAttribute("aria-selected") === "true") || "memo";
  selectTab(now);
}
wideMq.addEventListener("change", applyLayout);
document.body.classList.toggle("wide", wide);
$("#tab-list").hidden = wide;

// 목록에서 위·아래 메모로 (Alt + ↑/↓)
let listOrder = [];
function stepMemo(d) {
  if (!listOrder.length) return;
  flushSave();
  const k = listOrder.findIndex((m) => m.id === cur.id);
  const next = listOrder[k < 0 ? (d > 0 ? 0 : listOrder.length - 1) : Math.min(listOrder.length - 1, Math.max(0, k + d))];
  if (next && next.id !== cur.id) openMemo(next);
}

// ======================= 단축키 (컴퓨터)
const KEYS_HELP = [
  ["Ctrl + N", "새 메모 (웹에서는 Alt + N)"],
  ["Ctrl + S", "지금 저장"],
  ["Ctrl + F", "메모 찾기 (넓은 화면)"],
  ["Tab", "첫 번째 제안 받기"],
  ["Enter (@줄 끝)", "AI에게 보내기 (Shift + Enter는 줄바꿈)"],
  ["Ctrl + Enter", "이 줄 계산 적용 · @줄 보내기 · AI 수정본 적용"],
  ["Ctrl + Shift + Enter", "계산 모두 적용"],
  ["Alt + ↑ / ↓", "위·아래 메모로"],
  ["Esc", "창 닫기 · AI 수정본 되돌리기 · 찾기에서 메모로"],
];
$("#keys").replaceChildren(...KEYS_HELP.flatMap(([k, d]) => [el("dt", "", native.platform === "darwin" ? k.replace(/Ctrl/g, "⌘").replace(/Alt/g, "⌥") : k), el("dd", "", d)]));
if (native.hotkey) $("#keys").prepend(el("dt", "", native.hotkey), el("dd", "", "어디서든 새 메모 (Mneme가 켜져 있을 때)"));
$("#keys-panel").hidden = native.is;
document.addEventListener("keydown", (e) => {
  if (e.isComposing || e.defaultPrevented) return;
  const mod = e.ctrlKey || e.metaKey;
  const code = e.code;
  if (mod && !e.altKey && !e.shiftKey && code === "KeyS") { e.preventDefault(); dirty = true; flushSave().then(() => toast("저장했어요")); return; }
  if ((mod && native.desktop && !e.shiftKey && code === "KeyN") || (e.altKey && !mod && code === "KeyN")) { e.preventDefault(); newMemo(); return; }
  if (mod && !e.altKey && !e.shiftKey && code === "KeyF" && wide && !sheetOpen) { e.preventDefault(); $("#search").focus(); $("#search").select(); return; }
  const typingElsewhere = document.activeElement !== ta && /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "");
  if (pendRange() && !sheetOpen && !typingElsewhere && !$("#view-memo").hidden) {
    if (mod && e.key === "Enter") { e.preventDefault(); acceptPend(); return; }
    if (e.key === "Escape") { e.preventDefault(); revertPend(); return; }
  }
  if (e.key === "Escape" && asking && asking.memo === cur && !sheetOpen && !typingElsewhere) { e.preventDefault(); stopAsk(); return; }
  if (mod && e.key === "Enter" && document.activeElement === ta) {
    e.preventDefault();
    const k = lineAt(ta.selectionStart), ak = parseAiLine(lines[k] || "");
    if (!e.shiftKey && ak && ak.text) { sendAsk(k); return; }
    if (e.shiftKey) { if (calcRes.some((r) => r.kind === "calc" || r.kind === "stale")) applyAllCalc(); return; }
    const i = lineAt(ta.selectionStart);
    if (calcRes[i] && (calcRes[i].kind === "calc" || calcRes[i].kind === "stale")) applyCalc(i);
    return;
  }
  if (e.altKey && !mod && (e.key === "ArrowUp" || e.key === "ArrowDown") && wide && !sheetOpen) { e.preventDefault(); stepMemo(e.key === "ArrowUp" ? -1 : 1); return; }
  if (e.key === "Escape" && document.activeElement === $("#search") && !sheetOpen) { e.preventDefault(); ta.focus(); }
});

// ======================= 목록·검색
function deleteWithUndo(m) {
  const copy = { ...m };
  all = all.filter((x) => x.id !== m.id);
  pushWidget();
  memos.del(m.id).catch(() => {});
  queueFile(() => removeFile(m));
  if (cur && cur.id === m.id) { dirty = false; clearTimeout(saveTimer); showMemo(blankMemo()); }
  rebuildVocab();
  if (!$("#view-list").hidden) renderList();
  toast("메모를 지웠어요", { label: "되돌리기", run: async () => {
    delete copy.file;
    all.push(copy);
    await memos.put(copy);
    queueFile(() => writeFile(copy));
    rebuildVocab();
    if (!$("#view-list").hidden) renderList();
    toast("되살렸어요");
  } });
}
async function togglePin(m) {
  m.pinned = !m.pinned;
  pushWidget();
  if (isSaved(m)) await memos.put(m);
  renderMeta();
}
let listTag = null;
function renderTagFilter(have) {
  const counts = new Map();
  for (const m of have) for (const t of allTags(m)) counts.set(t, (counts.get(t) || 0) + 1);
  if (listTag && !counts.has(listTag)) listTag = null;
  const box = $("#tags");
  box.replaceChildren(...[...counts].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([t, n]) => {
    const b = el("button", "chip", `#${t} ${n}`);
    b.type = "button";
    b.setAttribute("aria-pressed", String(t === listTag));
    b.addEventListener("click", () => { listTag = listTag === t ? null : t; renderList(); });
    return b;
  }));
  box.hidden = !counts.size;
}
function renderList() {
  const q = $("#search").value.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  const have = all.filter((m) => m.body.trim() || (m.audioIds && m.audioIds.length));
  renderTagFilter(have);
  $("#btn-recall").classList.toggle("primary", looksLikeQuestion(q));
  const hay = (m) => `${m.body}\n${autoTitle(m)}\n${autoTags(m).join(" ")}`.toLowerCase();
  const items = have.filter((m) => terms.every((t) => hay(m).includes(t)) && (!listTag || allTags(m).includes(listTag)))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt);
  listOrder = items;
  const box = $("#list");
  box.replaceChildren();
  for (const m of items) {
    const card = el("div", "card");
    if (cur && m.id === cur.id) card.setAttribute("aria-current", "true");
    const open = el("button", "open");
    open.type = "button";
    open.append(el("span", "t", cardTitle(m)));
    const pv = cardPreview(m);
    if (pv) open.append(el("span", "p", pv));
    const [d1, a1] = todoCount(m.body);
    const meta = el("span", "m", [whenText(m.updatedAt), `${m.body.length}자`, a1 ? `할 일 ${d1}/${a1}` : "", m.pinned ? "고정" : "", m.audioIds && m.audioIds.length ? "녹음" : ""].filter(Boolean).join(" · "));
    const extraTags = autoTags(m).filter((t) => !tagsOf(m.body).includes(t));
    if (extraTags.length) meta.append(" · ", el("span", "tg", extraTags.map((t) => `#${t}`).join(" ")));
    open.append(meta);
    open.addEventListener("click", () => openMemo(m));
    const acts = el("div", "acts");
    const pin = el("button", "btn small" + (m.pinned ? " pin-on" : ""), m.pinned ? "고정됨" : "고정");
    pin.type = "button";
    pin.setAttribute("aria-pressed", String(Boolean(m.pinned)));
    pin.addEventListener("click", async () => { await togglePin(m); renderList(); });
    const del = el("button", "btn small", "삭제");
    del.type = "button";
    del.addEventListener("click", () => deleteWithUndo(m));
    acts.append(pin, del);
    card.append(open, acts);
    box.append(card);
  }
  const empty = $("#list-empty");
  empty.hidden = items.length > 0;
  empty.textContent = have.length ? "찾는 메모가 없어요." : "아직 메모가 없어요.";
}
$("#search").addEventListener("input", renderList);
// 물음처럼 쓰고 엔터 → 내 메모에 묻기
$("#search").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing) return;
  const q = e.currentTarget.value.trim();
  if (looksLikeQuestion(q)) { e.preventDefault(); openRecall(q); }
});

// ======================= 아래 시트
let sheetOpen = null;
function openSheet(id) {
  closeSheet();
  $("#toast").hidden = true;
  ta.blur();
  $("#sheet-back").hidden = false;
  $(`#${id}`).hidden = false;
  sheetOpen = id;
  renderSuggest();
}
function closeSheet() {
  if (!sheetOpen) return;
  const was = sheetOpen;
  $(`#${was}`).hidden = true;
  $("#sheet-back").hidden = true;
  sheetOpen = null;
  if (was === "ai-sheet" && aiCtl) aiCtl.abort();
  if (was === "share-sheet" && shareCtl) shareCtl.abort();
  if (was === "more-sheet") cleanupAudio();
  if (was === "recall-sheet" && recallCtl) recallCtl.abort();
  if (was === "review-sheet" && reviewCtl) reviewCtl.abort();
}
$("#sheet-back").addEventListener("click", closeSheet);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sheetOpen) closeSheet(); });

// ---- 캘린더
let calCtx = null;
function openCal(i, r) {
  const e = effective(i, r);
  calCtx = { i, r, line: lines[i], days: e.end ? Math.round((e.end - e.date) / 864e5) : 0 };
  const d = e.date;
  $("#cal-title").value = eventTitle(lines[i], r);
  $("#cal-date").value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  $("#cal-time").value = e.hasTime ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "";
  $("#cal-end").value = e.until ? `${pad(e.until.getHours())}:${pad(e.until.getMinutes())}` : "";
  openSheet("cal-sheet");
}
function calPicked() {
  const [y, m, d] = $("#cal-date").value.split("-").map(Number);
  if (!y) return null;
  const tm = $("#cal-time").value;
  const [hh, mi] = tm ? tm.split(":").map(Number) : [0, 0];
  const out = { date: new Date(y, m - 1, d, hh, mi), hasTime: Boolean(tm) };
  if (calCtx.days) out.end = new Date(y, m - 1, d + calCtx.days);
  const en = $("#cal-end").value;
  if (tm && en) {
    const [eh, emi] = en.split(":").map(Number);
    let u = new Date(y, m - 1, d, eh, emi);
    if (u <= out.date) u = new Date(u.getTime() + 864e5);
    out.until = u;
  }
  return out;
}
// 그 날짜 뒤에 (12.02)를 붙인다(이미 있으면 바꾼다). 메모가 그새 바뀌었으면 건드리지 않는다
function tagLine(picked) {
  const { i, r, line } = calCtx;
  if (lines[i] !== line) return;
  const want = dateTag(picked);
  const t = tagAfter(i, r);
  const s = lineStart(i);
  if (t) { if (line.slice(t.index, t.index + t.length) !== want) replaceRange(s + t.index, s + t.index + t.length, want, { focus: false }); }
  else replaceRange(s + r.index + r.length, s + r.index + r.length, ` ${want}`, { focus: false });
}
$("#cal-close").addEventListener("click", closeSheet);
$("#cal-tag").addEventListener("click", () => {
  const p = calPicked();
  if (!p) return;
  tagLine(p);
  closeSheet();
  toast(`${dateTag(p)}를 붙였어요`);
});
$("#cal-go").addEventListener("click", () => {
  const p = calPicked();
  if (!p) { $("#cal-date").focus(); return; }
  const title = $("#cal-title").value.trim() || "일정";
  if (native.has("calendar")) native.calendar(title, p).catch(() => openUrl(googleCalendarUrl(title, p)));
  else openUrl(googleCalendarUrl(title, p));
  tagLine(p);
  closeSheet();
  toast(native.has("calendar") ? "캘린더에서 [저장]을 누르면 끝나요" : "구글 캘린더에서 [저장]을 누르면 끝나요");
});

// ---- 알림 (앱에서만)
async function remindAt(i, r) {
  const e = effective(i, r);
  const at = e.hasTime ? e.date : new Date(e.date.getFullYear(), e.date.getMonth(), e.date.getDate(), 9, 0);
  if (at <= new Date()) { toast("이미 지난 시각이에요"); return; }
  try {
    await native.remind(eventTitle(lines[i], r), at, cur.id);
    flushSave();
    toast(`${dateLabel({ date: at, hasTime: true })}에 알려 드릴게요${native.desktop ? " (Mneme가 켜져 있으면 창을 닫아도 알려요)" : ""}`);
  } catch (err) { toast((err && err.message) || "알림을 맞추지 못했어요"); }
}
// 위젯·공유·알림으로 앱이 열렸을 때
function nativeAction(a) {
  if (!a || !a.type) return;
  if (sheetOpen) closeSheet();
  if (a.type === "open") {
    const m = all.find((x) => x.id === a.id);
    if (m) openMemo(m); else toast("그 메모를 찾지 못했어요. 지워졌을 수 있어요.");
    return;
  }
  if (a.type === "share") { takeShared({ text: a.text }, a.from === "select" ? "select" : "share"); return; }
  flushSave();
  if (cur.body.trim() || cur.audioIds.length) showMemo(blankMemo());
  selectTab("memo");
  if (a.type === "voice") { if (!isListening()) { voiceQuick = cur; startListening(); } return; }
  focusEditor();
}
// 다른 앱에서 받은 글·링크: AI 키가 있으면 [가져와서 AI로] 창을, 없으면 예전처럼 바로 새 메모를
function takeShared(got, from) {
  const body = plainBody(readShared(got));
  if (!body) return;
  if (aiReady()) { selectTab("memo"); openShare(got, { from }); return; }
  flushSave();
  if (cur.body.trim() || cur.audioIds.length) showMemo(blankMemo());
  selectTab("memo");
  setText(`${body}\n`);
  toast("공유받은 내용으로 새 메모를 만들었어요. AI 키를 넣으면 요약·정리도 돼요.", { label: "설정", run: goSettings });
  focusEditor();
}
// 메모 칸에 커서를 두고, 앱에서는 키보드까지 올린다
function focusEditor() {
  ta.focus({ preventScroll: true });
  const end = ta.value.length;
  ta.setSelectionRange(end, end);
  if (native.has("keyboard")) native.keyboard().catch(() => {});
}
// 안드로이드 뒤로 가기: 열린 창 닫기 → 받아쓰기 멈추기 → 메모 화면으로 → 앱 나가기
function nativeBack() {
  if (sheetOpen) { closeSheet(); return; }
  if (isListening()) { stopListening(); return; }
  if ($("#view-memo").hidden) { selectTab("memo"); return; }
  flushSave();
  native.exit().catch(() => {});
}
// 위젯에 보낼 메모 목록 (고정 먼저, 최근 순으로 4개)
let widgetTimer = null;
function pushWidget() {
  if (!native.has("widget")) return;
  clearTimeout(widgetTimer);
  widgetTimer = setTimeout(() => {
    const items = all.filter((m) => m.body.trim()).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updatedAt - a.updatedAt)
      .slice(0, 4).map((m) => ({ id: m.id, title: cardTitle(m), preview: cardPreview(m).slice(0, 80), at: m.updatedAt, pinned: Boolean(m.pinned) }));
    native.widget(items);
  }, 400);
}

// ======================= 말로 입력 (Chrome 받아쓰기, 또는 녹음 → Gemini·OpenAI)
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let listening = false, recog = null, recorder = null, chunks = [], sttCtl = null;
let since = 0, tick = null, wakeLock = null;
const isListening = () => listening || Boolean(recorder) || Boolean(sttCtl);
const fmtTime = (ms) => { const s = Math.floor(ms / 1000); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); }
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* 되면 좋은 것 */ }
}
function setListen(state, text) {
  $("#listen").hidden = state === "idle";
  const mic = $("#btn-mic");
  mic.classList.toggle("mic-on", state !== "idle");
  mic.setAttribute("aria-label", state === "idle" ? "말로 입력" : "멈추기");
  $("#listen-text").textContent = text || "";
  $("#listen-stop").textContent = state === "busy" ? "취소" : "멈추기";
  clearInterval(tick);
  if (state === "on") {
    if (!since) since = Date.now();
    const show = () => { $("#listen-time").textContent = fmtTime(Date.now() - since); };
    show(); tick = setInterval(show, 500);
    keepAwake(true);
  }
  if (state === "idle") { since = 0; $("#listen-time").textContent = "00:00"; keepAwake(false); }
  renderSuggest();
  // 위젯·바로가기에서 말로 시작한 메모: 다 말하면 바로 저장하고 정리까지
  if (state === "idle" && voiceQuick) { const m = voiceQuick; voiceQuick = null; setTimeout(() => finishVoice(m), 400); }
}
function insertSpoken(piece) {
  const t = String(piece || "").trim();
  if (!t) return;
  const v = ta.value;
  const at = typeof ta.selectionEnd === "number" ? ta.selectionEnd : v.length;
  const before = v.slice(0, at);
  const sep = before && !/\s$/.test(before) ? " " : "";
  ta.setRangeText(sep + t, at, at, "end");
  onInput();
}
function micError(text) { say($("#memo-msg"), text, "err"); }
async function startNativeSpeech() {
  try { await native.speech.prepare(); } catch (e) { micError((e && e.message) || "음성 인식을 시작하지 못했어요."); return; }
  listening = true;
  setListen("on", "듣는 중");
  try {
    await native.speech.run({
      onPartial: (t) => { $("#listen-text").textContent = t || "듣는 중"; },
      onFinal: (t) => { insertSpoken(t); $("#listen-text").textContent = "듣는 중"; },
      onError: (msg) => micError(msg),
      onEnd: () => { listening = false; setListen("idle"); },
    });
  } catch (e) { listening = false; setListen("idle"); micError((e && e.message) || "음성 인식을 시작하지 못했어요."); }
}
function startBrowser() {
  if (native.has("speech")) { startNativeSpeech(); return; }
  if (native.desktop) {
    // 컴퓨터 앱 화면은 브라우저 음성 인식이 없다 → 운영체제 받아쓰기를 안내
    ta.focus();
    micError(native.platform === "darwin"
      ? "Mac 받아쓰기를 쓰세요: 메모 칸에서 Fn(🌐) 키를 두 번 누르면 말한 대로 들어가요. 또는 설정 → 말로 입력에서 녹음 방식(OpenAI·Gemini 키)을 고르세요."
      : "Windows 받아쓰기를 쓰세요: 메모 칸에서 Win + H 를 누르면 말한 대로 들어가요. 또는 설정 → 말로 입력에서 녹음 방식(OpenAI·Gemini 키)을 고르세요.");
    return;
  }
  if (!SR) { micError("이 브라우저는 받아쓰기를 지원하지 않아요. 휴대폰 Chrome에서 열거나, 설정 → 말로 입력에서 녹음 방식으로 바꿔 주세요. 키보드의 마이크 버튼으로 말해도 돼요."); return; }
  recog = new SR();
  recog.lang = "ko-KR"; recog.continuous = true; recog.interimResults = true;
  recog.onresult = (e) => {
    let interim = "";
    for (let k = e.resultIndex; k < e.results.length; k++) {
      const r = e.results[k];
      if (r.isFinal) insertSpoken(r[0].transcript); else interim += r[0].transcript;
    }
    $("#listen-text").textContent = interim || "듣는 중";
  };
  recog.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") { listening = false; micError("마이크 권한이 꺼져 있어요. 주소창 왼쪽 자물쇠 → 권한에서 마이크를 허용해 주세요."); }
    else if (e.error === "network") { listening = false; micError("받아쓰기는 인터넷이 필요해요. 연결을 확인해 주세요."); }
  };
  // 휴대폰 Chrome은 잠깐 조용하면 저절로 멈춘다 → 멈추기 전까지 다시 켠다
  recog.onend = () => {
    if (listening) { try { recog.start(); return; } catch { listening = false; } }
    recog = null;
    setListen("idle");
  };
  listening = true;
  try { recog.start(); setListen("on", "듣는 중"); }
  catch { listening = false; recog = null; micError("받아쓰기를 시작하지 못했어요. 다시 눌러 주세요."); }
}
async function startRecorder() {
  const who = S.stt.mode === "gemini" ? "gemini" : "openai";
  if (!ready(who)) { micError(`설정 → AI 연결에서 ${PROVIDERS[who].label} 키를 먼저 넣어 주세요.`); return; }
  if (!window.MediaRecorder || !navigator.mediaDevices) { micError("이 브라우저는 녹음을 지원하지 않아요."); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { micError("마이크를 쓸 수 없어요. 주소창 왼쪽 자물쇠 → 권한에서 마이크를 허용해 주세요."); return; }
  const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t)) || "";
  chunks = [];
  const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 });
  recorder = rec;
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    const blob = new Blob(chunks, { type: rec.mimeType || type || "audio/webm" });
    recorder = null;
    if (!blob.size) { setListen("idle"); return; }
    const memo = cur;
    const audioId = `a-${Date.now()}`;
    try { await audio.put({ id: audioId, blob, createdAt: Date.now(), memoId: memo.id }); memo.audioIds.push(audioId); }
    catch { /* 녹음 보관 실패는 받아쓰기를 막지 않는다 */ }
    sttCtl = new AbortController();
    setListen("busy", "받아쓰는 중…");
    try {
      const text = await transcribe(S.stt.mode, cfg(who), S.stt.model, blob, sttCtl.signal);
      if (memo === cur) insertSpoken(text);
      else { memo.body = (memo.body ? memo.body.replace(/\s*$/, "\n") : "") + text; memo.updatedAt = Date.now(); await saveMemo(memo); }
      say($("#memo-msg"), text ? "" : "받아 적을 말이 없었어요.");
    } catch (e) {
      micError(e && e.code === "cancelled" ? "받아쓰기를 취소했어요. 녹음은 [더 보기]에 남아 있어요." : `${(e && e.message) || "받아쓰지 못했어요."} 녹음은 [더 보기]에 남아 있어요.`);
      if (memo === cur) scheduleSave();
    } finally { sttCtl = null; setListen("idle"); renderMeta(); }
  };
  rec.start(10000);
  setListen("on", "녹음 중 · 멈추면 받아써요");
}
function stopListening() {
  if (sttCtl) { sttCtl.abort(); return; }
  if (listening && native.speech.running) { listening = false; native.speech.stop(); return; }
  if (listening) { listening = false; try { recog && recog.stop(); } catch { /* 이미 멈춤 */ } setListen("idle"); return; }
  if (recorder && recorder.state !== "inactive") recorder.stop();
}
function startListening() {
  say($("#memo-msg"), "");
  if (S.stt.mode === "browser") startBrowser(); else startRecorder();
}
$("#btn-mic").addEventListener("click", () => { if (isListening()) stopListening(); else startListening(); });
$("#listen-stop").addEventListener("click", stopListening);

// ======================= @AI: 메모 안에서 시키면, 창 없이 그 자리에 'AI 수정본'이 뜬다 → 적용 / 되돌리기
// asking: 답을 기다리는 중 { memo, i, line, ctl }
// pend: 아직 고르지 않은 수정본. 메모 = before + (수정본) + after. 앞뒤가 그대로인 동안만 살아 있다
let asking = null, pend = null;
const aiReady = () => Boolean(pickFor("@"));
// 빠르게(기본): 그 회사의 가벼운 모델로, 생각을 줄여서. @ 모델을 따로 골라 두었으면 그 모델로 (생각만 줄인다)
function pickAsk() {
  const p = pickFor("@");
  if (!p) return null;
  const fast = S.askSpeed !== "smart";
  const own = S.perTemplate["@"] && S.perTemplate["@"].provider === p.provider;
  const model = fast && !own ? fastModelOf(p.provider, modelList(p.provider)) || p.model : p.model;
  return { provider: p.provider, model, fast };
}
function askWho() { const p = pickAsk(); return p ? shortLabel(p.provider) : "키 필요"; }
// @줄을 쓰는 동안 AI 회사 서버와 미리 연결해 둔다 (보낸 뒤 첫 글자가 조금 더 빨리 온다)
const warmed = new Set();
function warmAi() {
  const p = pickFor("@");
  if (!p) return;
  let origin;
  try { origin = new URL(baseOf(p.provider)).origin; } catch { return; }
  if (warmed.has(origin)) return;
  warmed.add(origin);
  const l = el("link");
  l.rel = "preconnect"; l.href = origin; l.crossOrigin = "anonymous";
  document.head.append(l);
}
const askLine = (a) => (lines[a.i] === a.line ? a.i : lines.indexOf(a.line));
function pendRange() { return pend && pend.memo === cur ? [pend.before.length, ta.value.length - pend.after.length] : null; }
function checkPend() {
  if (!pend) return;
  const v = ta.value;
  if (pend.memo !== cur || v.length < pend.before.length + pend.after.length || !v.startsWith(pend.before) || !v.endsWith(pend.after)) pend = null;
}
function paintAi() { renderMirror(); renderSuggest(); }
// 포커스가 메모 칸에 있으면 되돌리기(Ctrl+Z)가 되는 입력으로, 아니면 키보드를 띄우지 않고 바로 바꾼다
const putText = (start, end, text) => replaceRange(start, end, text, { focus: document.activeElement === ta });
function sendAsk(i) {
  const line = lines[i] || "";
  const ai = parseAiLine(line);
  if (!ai || !ai.text) return;
  // '@도움'처럼 AI 없이 되는 명령: 그 자리에 바로 적는다
  if (ai.preset && ai.preset.mode === "local") { const ls = lineStart(i); replaceRange(ls, ls + line.length, aiHelpText()); return; }
  const pick = pickAsk();
  if (!pick) { toast("AI 회사 키를 넣으면 @로 시킬 수 있어요", { label: "설정", run: goSettings }); return; }
  if (pend) acceptPend();
  if (asking) { const old = asking; asking = null; old.ctl.abort(); endLive(old); }
  $("#toast").hidden = true; // 앞의 오류 알림은 치운다
  const memoText = lines.filter((l, k) => k >= fmEnd && k !== i && !/^\s*@/.test(l)).join("\n");
  const a = asking = { memo: cur, i, line, ai, ctl: new AbortController(), live: null, partial: "", raf: 0 };
  // 답이 오는 동안 메모 칸은 잠깐 읽기만 (쓰는 자리가 흔들리지 않게)
  ta.readOnly = true;
  paintAi();
  const onText = (t) => { a.partial = t; if (!a.raf) a.raf = requestAnimationFrame(() => { a.raf = 0; showPartial(a); }); };
  complete(pick.provider, cfg(pick.provider), pick.model, buildAskPrompt(ai, memoText, new Date()), a.ctl.signal, { json: false, onText, fast: pick.fast })
    .then((out) => {
      if (asking !== a) return;
      asking = null;
      const streamed = Boolean(endLive(a));
      const ans = readAnswer(out, ai);
      if (!ans.text) throw new Error("AI 답이 비어 있어요. 다시 보내 보세요.");
      placeAnswer(a, ans, { streamed });
    })
    .catch((e) => {
      if (asking === a) { asking = null; endLive(a); }
      if (a.ctl.signal.aborted || (e && e.code === "cancelled")) { paintAi(); return; }
      paintAi();
      toast((e && e.message) || "AI 답을 받지 못했어요", { label: "다시", run: () => { const k = askLine(a); if (a.memo === cur && k >= 0) sendAsk(k); } });
    });
}
// 흘려 받는 중인 답의 자리 [시작, 끝)
function liveRange() { const L = asking && asking.memo === cur && asking.live; return L ? [L.start, L.start + L.len] : null; }
function showPartial(a) {
  if (asking !== a || a.memo !== cur) return;
  const r = readPartial(a.partial, a.ai);
  if (!r) return;
  if (!a.live) {
    const i = askLine(a);
    if (i < 0) return;
    if (r.mode === "edit") {
      // 메모 전체를 고치는 중: 고친 줄이 위에서부터 원래 줄을 하나씩 바꿔 간다
      const start = lineStart(fmEnd), orig = ta.value.slice(start);
      a.live = { mode: "edit", start, len: orig.length, orig, body: lines.slice(fmEnd).filter((l) => !/^\s*@/.test(l)), seen: new Set(orig.split("\n")) };
    } else {
      a.live = { mode: "add", start: lineStart(i), len: lines[i].length, orig: lines[i], seen: null };
    }
  }
  const L = a.live;
  if (L.mode !== r.mode) return;
  let text = r.text;
  if (L.mode === "edit") {
    const got = text.split("\n");
    if (got.length > 1 && !got[got.length - 1]) got.pop(); // 다음 줄이 아직 안 왔으면 원래 줄을 그대로 보여 준다
    text = [...got, ...L.body.slice(got.length)].join("\n");
  }
  ta.setRangeText(text, L.start, L.start + L.len, "end"); // 커서는 쓰는 글의 끝에
  L.len = text.length;
  analyze();
  const last = [...mirror.querySelectorAll(".aip")].pop();
  if (last) last.scrollIntoView({ block: "nearest" });
}
// 흘려 받기를 끝낸다: 메모를 보내기 전 그대로 돌려 놓고, 그동안 보인 글을 돌려준다(없으면 null)
function endLive(a) {
  if (a.raf) { cancelAnimationFrame(a.raf); a.raf = 0; }
  if (!asking) ta.readOnly = false;
  const L = a.live;
  a.live = null;
  if (!L || a.memo !== cur) return null;
  const shown = ta.value.slice(L.start, L.start + L.len);
  ta.setRangeText(L.orig, L.start, L.start + L.len, "preserve");
  analyze();
  return { mode: L.mode, text: shown };
}
function placeAnswer(a, ans, { streamed = false } = {}) {
  if (a.memo !== cur) return;
  const i = askLine(a);
  if (i < 0) { paintAi(); toast("@줄이 없어져서 답을 넣지 못했어요", { label: "복사", run: () => copyText(ans.text) }); return; }
  const orig = ta.value, ls = lineStart(i), end = ls + lines[i].length;
  if (ans.mode === "edit") {
    // 메모 전체를 고친 글로 (맨 위 --- 머리말은 그대로 둔다)
    const head = orig.slice(0, lineStart(fmEnd));
    pend = { memo: cur, orig, caret: end, before: head, after: "", seen: new Set(orig.split("\n")), at: streamed ? 0 : Date.now() };
    putText(head.length, orig.length, ans.text);
  } else {
    // @줄 자리에 답을 넣는다
    pend = { memo: cur, orig, caret: end, before: orig.slice(0, ls), after: orig.slice(end), seen: null, at: streamed ? 0 : Date.now() };
    putText(ls, end, ans.text);
  }
  checkPend();
  const r = pendRange();
  if (r && document.activeElement === ta) ta.setSelectionRange(r[1], r[1]);
  paintAi();
  const first = streamed ? null : mirror.querySelector(".aip");
  if (first) first.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function acceptPend() {
  if (!pend) return;
  pend = null;
  paintAi();
}
function revertPend() {
  if (!pendRange()) { pend = null; return; }
  const p = pend;
  pend = null;
  const v = ta.value;
  let x = 0;
  while (x < v.length && x < p.orig.length && v[x] === p.orig[x]) x++;
  let y = 0;
  while (y < v.length - x && y < p.orig.length - x && v[v.length - 1 - y] === p.orig[p.orig.length - 1 - y]) y++;
  putText(x, v.length - y, p.orig.slice(x, p.orig.length - y));
  if (document.activeElement === ta) ta.setSelectionRange(p.caret, p.caret);
  paintAi();
}
function retryPend() {
  if (!pend) return;
  const caret = pend.caret;
  revertPend();
  const i = lineAt(caret);
  if (parseAiLine(lines[i] || "")) sendAsk(i);
}
function stopAsk() {
  const a = asking;
  if (!a) return;
  asking = null;
  a.ctl.abort();
  const got = endLive(a);
  if (got && got.text.trim()) placeAnswer(a, got, { streamed: true }); // 멈출 때까지 쓴 만큼은 [적용]/[되돌리기]로 고를 수 있게
  else paintAi();
}
// 제안 줄 맨 앞: 기다리는 중이면 [멈추기], 수정본이 있으면 [적용] [되돌리기] [다시]
function aiBar() {
  if (asking && asking.memo === cur) {
    return [el("span", "chip-note busy", "✦ AI가 쓰는 중…"), chip("멈추기", "", stopAsk, false)];
  }
  if (!pendRange()) return [];
  const r = pendRange(), block = ta.value.slice(r[0], r[1]).split("\n");
  const changed = pend.seen ? block.filter((l) => l.trim() && !pend.seen.has(l)).length : 0;
  const note = pend.seen ? (changed ? `✦ AI 수정본 · ${changed}줄 바뀜` : "✦ AI 수정본 · 바뀐 곳 없음") : "✦ AI 수정본";
  return [
    el("span", "chip-note", note),
    chip("적용", "primary", acceptPend),
    chip("되돌리기", "", revertPend),
    chip("다시", "", retryPend),
  ];
}

// ======================= AI 정리
let aiTpl = lsGet("quickmemo.template") || TEMPLATES[0].name;
if (!TEMPLATES.some((t) => t.name === aiTpl)) aiTpl = TEMPLATES[0].name;
let aiCtl = null, aiOut = null, aiSrc = "", aiFrom = null;
const tplOf = (name) => TEMPLATES.find((t) => t.name === name) || TEMPLATES[0];
function renderAiChips() {
  const box = $("#ai-chips");
  box.replaceChildren();
  for (const t of TEMPLATES) {
    const b = el("button", "chip", t.name);
    b.type = "button";
    b.setAttribute("aria-pressed", String(t.name === aiTpl));
    b.addEventListener("click", () => { aiTpl = t.name; lsSet("quickmemo.template", aiTpl); renderAiChips(); renderAiUsing(); });
    box.append(b);
  }
}
function goSettings() { closeSheet(); selectTab("set"); }
function renderAiUsing() {
  const box = $("#ai-using");
  box.replaceChildren();
  const pick = pickFor(aiTpl);
  const change = el("button", "link", pick ? "바꾸기" : "설정에서 키 넣기");
  change.type = "button";
  change.addEventListener("click", goSettings);
  if (!pick || !pick.model) box.append("AI 회사 키가 아직 없어요. ", change);
  else box.append(`정리 모델: ${shortLabel(pick.provider)} · ${pick.model} `, change);
  $("#ai-run").disabled = !pick || !aiSrc || Boolean(aiCtl);
}
function setAiResult(md) {
  aiOut = md;
  $("#ai-result").hidden = !md;
  $("#ai-result").textContent = md || "";
  $("#ai-done").hidden = !md;
  $("#ai-run").textContent = md ? "다시 정리" : "정리하기";
  $("#ai-run").classList.toggle("primary", !md);
}
$("#btn-ai").addEventListener("click", () => {
  const sel = ta.selectionStart !== ta.selectionEnd ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : "";
  aiSrc = (sel || ta.value).trim();
  aiFrom = cur;
  setAiResult(null);
  renderAiChips();
  renderAiUsing();
  if (!aiSrc) say($("#ai-msg"), "정리할 내용이 없어요. 먼저 메모를 쓰거나 말로 입력해 주세요.", "err");
  else say($("#ai-msg"), sel ? `고른 부분 ${aiSrc.length}자를 정리해요.` : `이 메모 ${aiSrc.length}자를 정리해요.`);
  openSheet("ai-sheet");
});
$("#ai-run").addEventListener("click", async () => {
  const pick = pickFor(aiTpl);
  if (!pick || !aiSrc) return;
  const tpl = tplOf(aiTpl);
  aiCtl = new AbortController();
  $("#ai-run").disabled = true;
  $("#ai-stop").hidden = false;
  say($("#ai-msg"), `${shortLabel(pick.provider)} · ${pick.model}로 정리하는 중…`);
  try {
    const raw = await complete(pick.provider, cfg(pick.provider), pick.model, buildPrompt(tpl, aiSrc), aiCtl.signal);
    const data = coerce(tpl, parseJsonLoose(raw));
    setAiResult(organizedNote(tpl, data, aiSrc, new Date(), pick.model));
    say($("#ai-msg"), "정리했어요. 새 메모로 저장하거나 복사하세요.", "ok");
  } catch (e) {
    say($("#ai-msg"), (e && e.message) || "정리하지 못했어요.", e && e.code === "cancelled" ? "" : "err");
  } finally {
    aiCtl = null;
    $("#ai-stop").hidden = true;
    renderAiUsing();
  }
});
$("#ai-stop").addEventListener("click", () => { if (aiCtl) aiCtl.abort(); });
$("#ai-close").addEventListener("click", closeSheet);
$("#ai-copy").addEventListener("click", async () => {
  copyText(aiOut, "복사했어요", "복사하지 못했어요. 글을 길게 눌러 복사해 주세요.");
});
$("#ai-file").addEventListener("click", () => {
  const m = { body: aiOut, createdAt: Date.now() };
  download(fileNameOf(m), mdOf(m), "text/markdown;charset=utf-8");
});
$("#ai-new").addEventListener("click", () => {
  flushSave();
  const from = aiFrom;
  const m = blankMemo();
  m.body = aiOut;
  m.from = from && from.id;
  saveMemo(m).catch(() => toast("저장하지 못했어요"));
  closeSheet();
  showMemo(m, { caretEnd: false });
  toast("정리한 글을 새 메모로 저장했어요", from && isSaved(from) ? { label: "원래 메모", run: () => showMemo(from) } : null);
});

// ======================= 가져와서 AI로 (다른 앱의 공유·글자 선택 메뉴, 붙여 넣기)
// 받은 글·링크 → (웹 페이지면 본문을 읽어 와서) 요약·정리·번역 등 → 메모로 저장하거나 복사해 다른 곳에 쓴다
let shareCtl = null, shareAct = null, shareSrc = readShared({}), shareFrom = null, shareTimer = 0;
const pages = new Map(); // 주소 → Promise<{ title, description, text } | null>
async function readClip() {
  if (native.has("clipboard")) return native.readClipboard();
  if (navigator.clipboard && navigator.clipboard.readText) return navigator.clipboard.readText();
  throw new Error("no clipboard");
}
// 웹 페이지 본문 받아 오기: 앱은 직접, 웹은 사이트가 허락할 때만(CORS) 된다
function loadPage(url) {
  if (!pages.has(url)) {
    const job = (async () => {
      let html;
      if (native.has("fetch")) html = (await native.fetchPage(url)).html;
      else {
        let r;
        try { r = await fetch(url, { mode: "cors", credentials: "omit", signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined }); }
        catch { throw new Error("웹에서는 이 사이트 본문을 못 읽어요. Mneme 앱에서는 돼요"); }
        if (!r.ok) throw new Error(`페이지를 열지 못했어요 (${r.status})`);
        html = await r.text();
      }
      const pg = readablePage(html);
      return pg.text.length >= 80 || pg.title ? pg : null;
    })();
    pages.set(url, job);
  }
  return pages.get(url);
}
function renderShareSrc() {
  const s = shareSrc, box = $("#share-src");
  const n = $("#share-text").value.trim().length;
  $("#share-count").textContent = n ? `${n.toLocaleString()}자` : "";
  if (s.kind === "empty") { box.textContent = shareFrom === "select" ? "고른 글이 없어요." : "글이나 링크를 넣으면 할 일을 고를 수 있어요."; return; }
  if (s.url) {
    let host = s.url;
    try { host = new URL(s.url).hostname.replace(/^www\./, ""); } catch { /* 그대로 */ }
    box.textContent = `링크 · ${s.title || host}`;
    const job = pages.get(s.url);
    const tag = el("span", "", "");
    box.append(" ", tag);
    if (!job) return;
    tag.textContent = "(페이지 읽는 중…)";
    job.then((pg) => { if (shareSrc.url === s.url) tag.textContent = pg ? `(본문 ${pg.text.length.toLocaleString()}자 읽음)` : "(본문을 못 찾았어요. 제목과 주소로만 해요)"; })
      .catch((e) => { if (shareSrc.url === s.url) tag.textContent = `(${(e && e.message) || "페이지를 못 읽었어요"}. 제목과 주소로만 해요)`; });
    return;
  }
  box.textContent = s.kind === "word" ? `낱말 · ${s.text || s.title}` : shareFrom === "select" ? "고른 글" : "받은 글";
}
function renderShareActs() {
  const box = $("#share-acts");
  box.replaceChildren();
  const list = shareSrc.kind === "empty" ? [] : actionsFor(shareSrc.kind);
  if (!list.some((a) => a.key === shareAct)) shareAct = list.length ? defaultAction(shareSrc.kind) : null;
  for (const a of list) {
    const b = el("button", "chip", a.label);
    b.type = "button";
    b.setAttribute("aria-pressed", String(a.key === shareAct));
    b.addEventListener("click", () => { shareAct = a.key; renderShareActs(); if (!$("#share-arg").hidden) $("#share-arg").focus(); });
    box.append(b);
  }
  const act = actionOf(shareAct);
  const arg = $("#share-arg");
  arg.hidden = !act || !act.hint;
  arg.placeholder = (act && act.hint) || "";
  renderShareUsing();
}
function renderShareUsing() {
  const act = actionOf(shareAct), pick = pickAsk(), box = $("#share-using");
  box.replaceChildren();
  const run = $("#share-run");
  run.textContent = act ? act.run : "하기";
  if (act && act.ai !== false) {
    const change = el("button", "link", pick ? "바꾸기" : "설정에서 키 넣기");
    change.type = "button";
    change.addEventListener("click", goSettings);
    if (!pick) box.append("AI 회사 키가 아직 없어요. [그대로 메모]는 키 없이 돼요. ", change);
    else box.append(`@ 질문과 같은 모델: ${shortLabel(pick.provider)} · ${pick.model} `, change);
  }
  run.disabled = !act || Boolean(shareCtl) || (act.ai !== false && !pick) || (act.needArg && !$("#share-arg").value.trim());
}
function setShareResult(text) {
  const out = $("#share-result");
  out.hidden = text == null;
  out.value = text || "";
  const act = actionOf(shareAct);
  const has = Boolean(text && text.trim());
  $("#share-done").hidden = !has;
  $("#share-keep-wrap").hidden = !has || !(shareSrc.text || shareSrc.title);
  $("#share-send").hidden = !has || (!navigator.share && !native.has("share"));
  // 복사해서 쓸 결과(번역·다듬기·답장)는 [복사]가, 나머지는 [메모로 저장]이 먼저
  const copyFirst = Boolean(act && act.out === "copy");
  $("#share-copy").classList.toggle("primary", copyFirst);
  $("#share-save").classList.toggle("primary", !copyFirst);
}
function readShareBox() {
  shareSrc = readShared({ text: $("#share-text").value });
  if (shareSrc.url) loadPage(shareSrc.url).catch(() => {});
  renderShareSrc();
  renderShareActs();
}
// 가져오기 창 열기. got: { title, text, url } (비어 있으면 클립보드에서 붙여 넣기를 해 본다)
async function openShare(got = {}, { from = "share" } = {}) {
  if (shareCtl) shareCtl.abort();
  shareFrom = from;
  shareAct = null;
  pages.clear(); // 못 읽었던 페이지는 다시 열 때 한 번 더 해 본다
  $("#share-arg").value = "";
  setShareResult(null);
  say($("#share-msg"), "");
  $("#share-text").value = plainBody(readShared(got));
  openSheet("share-sheet");
  readShareBox();
  warmAi();
  if (!$("#share-text").value.trim() && from === "paste") {
    try {
      const t = (await readClip()).trim();
      if (t && !$("#share-text").value.trim()) { $("#share-text").value = t; readShareBox(); }
    } catch { /* 권한이 없으면 칸에 직접 붙여 넣으면 된다 */ }
  }
  if (!$("#share-text").value.trim()) $("#share-text").focus();
}
$("#btn-import").addEventListener("click", () => openShare({}, { from: "paste" }));
$("#share-text").addEventListener("input", () => { clearTimeout(shareTimer); shareTimer = setTimeout(readShareBox, 250); });
$("#share-arg").addEventListener("input", renderShareUsing);
$("#share-arg").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && !$("#share-run").disabled) { e.preventDefault(); $("#share-run").click(); } });
$("#share-paste").addEventListener("click", async () => {
  try {
    const t = (await readClip()).trim();
    if (!t) { say($("#share-msg"), "클립보드가 비어 있어요."); return; }
    const box = $("#share-text");
    box.value = box.value.trim() ? `${box.value.trim()}\n${t}` : t;
    readShareBox();
  } catch { say($("#share-msg"), "클립보드를 읽지 못했어요. 칸을 길게 눌러 붙여 넣어 주세요.", "err"); $("#share-text").focus(); }
});
function saveShareMemo(body, toastText) {
  flushSave();
  const m = blankMemo();
  m.body = body;
  saveMemo(m).catch(() => toast("저장하지 못했어요"));
  closeSheet();
  showMemo(m, { caretEnd: false });
  selectTab("memo");
  toast(toastText);
}
$("#share-run").addEventListener("click", async () => {
  clearTimeout(shareTimer);
  readShareBox();
  const act = actionOf(shareAct), src = shareSrc;
  if (!act || src.kind === "empty") return;
  if (act.ai === false) { saveShareMemo(plainBody(src) + "\n", "가져온 내용을 새 메모로 저장했어요"); return; }
  const pick = pickAsk();
  if (!pick) return;
  const arg = $("#share-arg").value.trim();
  const ctl = shareCtl = new AbortController();
  $("#share-stop").hidden = false;
  renderShareUsing();
  setShareResult(null);
  let page = null;
  try {
    if (src.url) {
      say($("#share-msg"), "웹 페이지를 읽는 중…");
      try { page = await loadPage(src.url); } catch { page = null; }
      if (ctl.signal.aborted) throw Object.assign(new Error("멈췄어요"), { code: "cancelled" });
    }
    say($("#share-msg"), `${act.label} · ${shortLabel(pick.provider)} 답 받는 중…`);
    let raf = 0, latest = "";
    const onText = (t) => { latest = t; if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (shareCtl === ctl) setShareResult(tidyShare(latest)); }); };
    const out = await complete(pick.provider, cfg(pick.provider), pick.model, buildSharePrompt(act.key, src, page, arg, new Date()), ctl.signal, { json: false, onText, fast: pick.fast });
    if (raf) cancelAnimationFrame(raf);
    const text = tidyShare(out);
    if (!text) throw new Error("AI 답이 비어 있어요. 다시 해 보세요.");
    setShareResult(text);
    say($("#share-msg"), act.out === "copy" ? "됐어요. 고칠 데가 있으면 고친 뒤 복사하세요." : "됐어요. 고칠 데가 있으면 고친 뒤 메모로 저장하세요.", "ok");
  } catch (e) {
    const cancelled = ctl.signal.aborted || (e && e.code === "cancelled");
    say($("#share-msg"), cancelled ? "멈췄어요." : (e && e.message) || "AI 답을 받지 못했어요.", cancelled ? "" : "err");
    if (cancelled && $("#share-result").value.trim()) setShareResult($("#share-result").value);
  } finally {
    if (shareCtl === ctl) shareCtl = null;
    $("#share-stop").hidden = true;
    renderShareUsing();
  }
});
$("#share-stop").addEventListener("click", () => { if (shareCtl) shareCtl.abort(); });
$("#share-close").addEventListener("click", closeSheet);
$("#share-copy").addEventListener("click", () => copyText($("#share-result").value.trim(), "복사했어요. 다른 앱에 붙여 넣으면 돼요.", "복사하지 못했어요. 글을 길게 눌러 복사해 주세요."));
$("#share-send").addEventListener("click", async () => {
  const text = $("#share-result").value.trim();
  if (native.has("share")) { native.share("", text).catch((e) => toast((e && e.message) || "보내지 못했어요")); return; }
  try { await navigator.share({ text }); } catch { /* 취소 */ }
});
$("#share-save").addEventListener("click", () => {
  const body = shareMemoBody($("#share-result").value, shareSrc, { withSource: true, withOriginal: $("#share-keep").checked });
  saveShareMemo(body, "AI가 손본 글을 새 메모로 저장했어요");
});

// ======================= 더 보기 (이 메모)
let audioUrls = [];
function cleanupAudio() { for (const u of audioUrls) URL.revokeObjectURL(u); audioUrls = []; }
let delArmed = false, delTimer = null;
function resetDel() { delArmed = false; clearTimeout(delTimer); $("#m-del").textContent = "삭제"; }
$("#btn-more").addEventListener("click", async () => {
  flushSave();
  resetDel();
  const empty = !cur.body.trim();
  $("#m-pin").textContent = cur.pinned ? "고정 풀기" : "고정";
  $("#m-pin").disabled = empty;
  $("#m-file").disabled = empty;
  $("#m-copy").disabled = empty;
  $("#m-share").hidden = !navigator.share && !native.has("share");
  $("#m-share").disabled = empty;
  $("#m-del").disabled = !isSaved(cur);
  const wrap = $("#m-audio-wrap");
  wrap.hidden = true;
  openSheet("more-sheet");
  // 녹음은 시트를 연 뒤에 불러온다
  const memo = cur, players = [], urls = [];
  for (const id of [...(memo.audioIds || [])].reverse()) {
    try {
      const a = await audio.get(id);
      if (!a || !a.blob) continue;
      const url = URL.createObjectURL(a.blob);
      urls.push(url);
      const p = el("audio");
      p.controls = true; p.src = url; p.preload = "metadata";
      players.push(p);
    } catch { /* 지난 녹음 */ }
  }
  if (sheetOpen !== "more-sheet" || memo !== cur) { for (const u of urls) URL.revokeObjectURL(u); return; }
  cleanupAudio();
  audioUrls = urls;
  wrap.replaceChildren(el("span", "label", players.length > 1 ? `이 메모의 녹음 ${players.length}개 (최근 것부터, 30일 보관)` : "이 메모의 녹음 (30일 보관)"), ...players);
  wrap.hidden = !players.length;
});
$("#more-close").addEventListener("click", closeSheet);
$("#m-pin").addEventListener("click", async () => {
  await togglePin(cur);
  $("#m-pin").textContent = cur.pinned ? "고정 풀기" : "고정";
  toast(cur.pinned ? "목록 맨 위에 고정했어요" : "고정을 풀었어요");
});
$("#m-file").addEventListener("click", () => download(fileNameOf(cur), mdOf(cur), "text/markdown;charset=utf-8"));
$("#m-copy").addEventListener("click", async () => {
  copyText(cur.body);
});
$("#m-share").addEventListener("click", async () => {
  if (native.has("share")) { native.share(titleOf(cur.body), cur.body).catch((e) => toast((e && e.message) || "보내지 못했어요")); return; }
  try { await navigator.share({ title: titleOf(cur.body), text: cur.body }); } catch { /* 취소 */ }
});
$("#m-del").addEventListener("click", () => {
  if (!delArmed) { delArmed = true; $("#m-del").textContent = "한 번 더 누르면 삭제"; delTimer = setTimeout(resetDel, 3000); return; }
  resetDel();
  const m = cur;
  closeSheet();
  deleteWithUndo(m);
});

// ======================= 설정 화면
function fillDatalist(dl, ids) { dl.replaceChildren(...ids.slice(0, 400).map((id) => { const o = el("option"); o.value = id; return o; })); }
function providerOptions(select, withDefault) {
  select.replaceChildren();
  if (withDefault) { const o = el("option", null, "기본"); o.value = ""; select.append(o); }
  else { const o = el("option", null, "회사 고르기"); o.value = ""; select.append(o); }
  for (const pid of PIDS) {
    const o = el("option", null, shortLabel(pid) + (ready(pid) ? "" : " (키 없음)"));
    o.value = pid; o.disabled = !ready(pid);
    select.append(o);
  }
}
function modelsNote(pid) {
  const got = S.models[pid];
  if (got && got.chat && got.chat.length) return `${got.chat.length}개 · 최신: ${got.chat.slice(0, 3).join(", ")}`;
  const p = PROVIDERS[pid];
  return p.suggest.length ? `추천: ${p.suggest.join(", ")}` : "";
}
function renderProviders() {
  const box = $("#providers");
  box.replaceChildren();
  for (const pid of PIDS) {
    const p = PROVIDERS[pid];
    const d = el("details", "prov");
    d.dataset.pid = pid;
    const sum = el("summary");
    const stateEl = el("span", "pstate" + (ready(pid) ? " on" : ""), ready(pid) ? "연결됨" : "키 없음");
    sum.append(el("span", "pname", p.label), stateEl);
    const body = el("div", "pbody");
    if (p.custom) {
      const bl = el("label", "label", "주소 (…/v1 까지)"); bl.htmlFor = `base-${pid}`;
      const bi = el("input"); bi.type = "url"; bi.id = `base-${pid}`; bi.className = "mono"; bi.placeholder = "https://example.com/v1"; bi.value = S.bases[pid] || ""; bi.autocomplete = "off";
      bi.addEventListener("change", () => { S.bases[pid] = bi.value.trim(); saveSettings(); afterKeys(); });
      body.append(bl, bi);
    }
    const kl = el("label", "label", "API 키"); kl.htmlFor = `key-${pid}`;
    const kr = el("div", "row");
    const ki = el("input"); ki.type = "password"; ki.id = `key-${pid}`; ki.className = "mono grow"; ki.autocomplete = "off"; ki.spellcheck = false; ki.value = S.keys[pid] || ""; ki.placeholder = "키를 붙여 넣기";
    const show = el("button", "btn small", "보기"); show.type = "button";
    show.addEventListener("click", () => { ki.type = ki.type === "password" ? "text" : "password"; show.textContent = ki.type === "password" ? "보기" : "숨기기"; });
    kr.append(ki, show);
    const lr = el("div", "row");
    const load = el("button", "btn small", "모델 불러오기"); load.type = "button";
    const st = el("span", "msg grow");
    say(st, modelsNote(pid));
    async function loadModels() {
      if (!ready(pid)) { say(st, p.custom ? "주소와 키를 넣어 주세요." : "키를 먼저 넣어 주세요.", "err"); return; }
      load.disabled = true; say(st, "불러오는 중…");
      try {
        const got = await fetchModels(pid, cfg(pid));
        S.models[pid] = got;
        if (!S.organize.provider || !ready(S.organize.provider)) S.organize = { provider: pid, model: defaultModel(pid) };
        saveSettings();
        say(st, got.chat.length ? modelsNote(pid) : "받은 모델이 없어요. 모델 이름을 직접 써 주세요.", got.chat.length ? "ok" : "err");
        renderPicks(); renderStt();
      } catch (e) { say(st, e.message, "err"); }
      finally { load.disabled = false; }
    }
    load.addEventListener("click", loadModels);
    ki.addEventListener("change", () => {
      S.keys[pid] = ki.value.trim(); saveSettings();
      stateEl.textContent = ready(pid) ? "연결됨" : "키 없음"; stateEl.classList.toggle("on", ready(pid));
      afterKeys();
      if (ready(pid)) loadModels();
    });
    lr.append(load, st);
    body.append(kl, kr, lr);
    d.append(sum, body);
    box.append(d);
  }
}
function afterKeys() { renderPicks(); renderStt(); }
function bindPick(provSel, modelIn, dl, get, set, withDefault) {
  providerOptions(provSel, withDefault);
  const c = get();
  provSel.value = c.provider && ready(c.provider) ? c.provider : "";
  modelIn.value = provSel.value ? c.model || "" : "";
  modelIn.disabled = !provSel.value;
  fillDatalist(dl, provSel.value ? modelList(provSel.value) : []);
  provSel.onchange = () => {
    const pid = provSel.value;
    modelIn.disabled = !pid;
    fillDatalist(dl, pid ? modelList(pid) : []);
    modelIn.value = pid ? defaultModel(pid) : "";
    set({ provider: pid, model: modelIn.value });
  };
  modelIn.onchange = () => set({ provider: provSel.value, model: modelIn.value.trim() });
}
function renderPicks() {
  bindPick($("#def-prov"), $("#def-model"), $("#dl-def"), () => S.organize, (v) => { S.organize = v; saveSettings(); renderAskSpeed(); }, false);
  const box = $("#tpl-picks");
  box.replaceChildren();
  TEMPLATES.forEach((t, i) => {
    const wrap = el("div", "pick");
    wrap.append(el("span", "label", `양식: ${t.name}`));
    const row = el("div", "pick-row");
    const sel = el("select"); sel.setAttribute("aria-label", `${t.name} 회사`);
    const inp = el("input"); inp.type = "text"; inp.className = "mono"; inp.autocomplete = "off"; inp.spellcheck = false; inp.placeholder = "기본 모델";
    inp.setAttribute("list", `dl-tp-${i}`); inp.setAttribute("aria-label", `${t.name} 모델`);
    const dl = el("datalist"); dl.id = `dl-tp-${i}`;
    row.append(sel, inp, dl);
    wrap.append(row);
    box.append(wrap);
    bindPick(sel, inp, dl, () => S.perTemplate[t.name] || { provider: "", model: "" }, (v) => { if (v.provider) S.perTemplate[t.name] = v; else delete S.perTemplate[t.name]; saveSettings(); }, true);
  });
  // @명령·질문에 쓸 모델
  const wrap = el("div", "pick");
  wrap.append(el("span", "label", "@ 명령·질문"));
  const row = el("div", "pick-row");
  const sel = el("select"); sel.setAttribute("aria-label", "@ 명령 회사");
  const inp = el("input"); inp.type = "text"; inp.className = "mono"; inp.autocomplete = "off"; inp.spellcheck = false; inp.placeholder = "기본 모델";
  inp.setAttribute("list", "dl-tp-ask"); inp.setAttribute("aria-label", "@ 명령 모델");
  const dl = el("datalist"); dl.id = "dl-tp-ask";
  row.append(sel, inp, dl);
  wrap.append(row);
  box.append(wrap);
  bindPick(sel, inp, dl, () => S.perTemplate["@"] || { provider: "", model: "" }, (v) => { if (v.provider) S.perTemplate["@"] = v; else delete S.perTemplate["@"]; saveSettings(); renderAskSpeed(); }, true);
  const speed = el("div", "chips");
  speed.id = "ask-speed";
  speed.setAttribute("role", "group");
  speed.setAttribute("aria-label", "@ 명령 속도");
  wrap.append(speed, el("p", "hint"));
  renderAskSpeed();
}
function renderAskSpeed() {
  const box = $("#ask-speed");
  if (!box) return;
  const mode = S.askSpeed === "smart" ? "smart" : "fast";
  box.replaceChildren(...[["fast", "⚡ 빠르게"], ["smart", "꼼꼼하게"]].map(([v, t]) => {
    const b = el("button", "chip", t);
    b.type = "button";
    b.setAttribute("aria-pressed", String(mode === v));
    b.addEventListener("click", () => { S.askSpeed = v; saveSettings(); renderAskSpeed(); });
    return b;
  }));
  const p = pickAsk(), own = S.perTemplate["@"] && S.perTemplate["@"].provider;
  box.nextElementSibling.textContent = !p ? "AI 키를 넣으면 쓸 수 있어요."
    : (mode === "fast"
      ? `가벼운 모델로, 생각을 줄여 바로 답해요.${own ? " (위에서 고른 모델에 생각만 줄여요)" : ""} 긴 글 다듬기·어려운 질문은 꼼꼼하게가 나아요.`
      : "고른 모델 그대로, 충분히 생각하고 답해요. 조금 느려요.") + ` 지금: ${shortLabel(p.provider)} · ${p.model}`;
}
function renderStt() {
  for (const r of document.querySelectorAll('input[name="stt"]')) {
    r.checked = r.value === S.stt.mode;
    r.onchange = () => { S.stt = { mode: r.value, model: "" }; saveSettings(); renderStt(); };
  }
  const mode = S.stt.mode;
  $("#stt-model-wrap").hidden = mode === "browser";
  const inp = $("#stt-model"), dl = $("#dl-stt");
  if (mode === "gemini") { fillDatalist(dl, modelList("gemini")); inp.placeholder = "gemini-3.5-flash-lite"; }
  if (mode === "openai") { const got = (S.models.openai && S.models.openai.stt) || []; fillDatalist(dl, got.length ? got : ["gpt-4o-transcribe", "gpt-4o-mini-transcribe", "whisper-1"]); inp.placeholder = "whisper-1"; }
  inp.value = S.stt.model || "";
  inp.onchange = () => { S.stt.model = inp.value.trim(); saveSettings(); };
}
function refreshSettings() {
  renderProviders(); renderPicks(); renderStt();
  $("#map-app").value = S.mapApp || "naver";
  $("#fx-state").textContent = fx ? `환율: ${fx.date}에 받은 값 (ExchangeRate-API)` : "환율: 아직 안 받음 (환율이 들어간 줄을 쓰면 받아 와요)";
  $("#week-start").value = String(S.weekStart);
  $("#pm-guess").checked = Boolean(S.pmGuess);
  renderSmart();
}
$("#map-app").addEventListener("change", (e) => { S.mapApp = e.target.value; saveSettings(); analyze(); });
$("#week-start").addEventListener("change", (e) => { S.weekStart = Number(e.target.value); saveSettings(); analyze(); });
$("#pm-guess").addEventListener("change", (e) => { S.pmGuess = e.target.checked; saveSettings(); analyze(); });
let wipeArmed = false;
$("#wipe").addEventListener("click", (e) => {
  const b = e.currentTarget;
  if (!wipeArmed) { wipeArmed = true; b.textContent = "한 번 더 누르면 지움"; setTimeout(() => { wipeArmed = false; b.textContent = "모든 키 지우기"; }, 3000); return; }
  wipeArmed = false; b.textContent = "모든 키 지우기";
  S.keys = {}; saveSettings(); refreshSettings(); toast("키를 모두 지웠어요");
});

// ---- 단어 사전
function renderWords() {
  const v = buildVocab(all);
  const top = [...v].sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last).slice(0, 40);
  const box = $("#words");
  box.replaceChildren();
  if (!top.length) { box.append(el("span", "hint", "메모를 쓰면 여기에 단어가 모여요.")); return; }
  const hidden = new Set(S.hidden);
  for (const [w, x] of top) {
    const b = el("button", hidden.has(w) ? "off" : "", w);
    b.type = "button";
    b.setAttribute("aria-pressed", String(!hidden.has(w)));
    b.append(el("span", "n", String(x.count)));
    b.addEventListener("click", () => {
      const h = new Set(S.hidden);
      if (h.has(w)) h.delete(w); else h.add(w);
      S.hidden = [...h]; saveSettings(); renderWords();
    });
    box.append(b);
  }
}

// ---- 폴더·백업
async function renderFolder() {
  $("#folder-wrap").hidden = !canFolder;
  if (!canFolder) return;
  const st = $("#folder-state"), btn = $("#pick-folder"), off = $("#clear-folder");
  off.hidden = !folder;
  if (!folder) { st.textContent = "연결한 폴더 없음"; btn.textContent = "폴더 연결"; return; }
  const ok = await folderOk(false);
  st.textContent = !ok ? `연결됨: ${folder.name} (${nativeFolder ? "폴더를 다시 골라 주세요" : "권한 다시 허용 필요"})`
    : folderErr ? `연결됨: ${folder.name} (마지막 저장 실패: ${folderErr})` : `연결됨: ${folder.name} · 메모가 바뀌면 자동 저장`;
  btn.textContent = ok || nativeFolder ? "다른 폴더" : "권한 허용";
}
// 폴더를 새로 고르거나 다시 허용하면, 있는 메모를 모두 한 번 써 둔다
function writeAll(fresh) {
  for (const m of all) { if (fresh) delete m.file; queueFile(() => writeFile(m)); }
}
$("#pick-folder").addEventListener("click", async () => {
  if (!nativeFolder && folder && !(await folderOk(false))) {
    if (await folderOk(true)) { toast("폴더에 다시 저장할 수 있어요"); renderFolder(); writeAll(false); }
    return;
  }
  try {
    let h;
    if (nativeFolder) {
      await flushSave();
      h = await native.folder.pick();
      if (!h) return;
    } else {
      h = await window.showDirectoryPicker({ mode: "readwrite", id: "quickmemo" });
      await kv.set("folder", h);
    }
    folder = h;
    folderErr = "";
    writeAll(true);
    toast(`'${h.name}' 폴더를 연결했어요. 메모 ${all.length}개를 .md로 저장하고, 앞으로 바뀔 때마다 자동 저장해요`);
    renderFolder();
  } catch (e) {
    if (nativeFolder && e && e.message) toast(e.message); // 웹에서 고르기를 취소한 것은 알리지 않는다
  }
});
$("#clear-folder").addEventListener("click", async () => {
  if (!folder || !window.confirm(`'${folder.name}' 폴더 연결을 끊을까요?\n폴더에 있는 파일은 그대로 두고, 앞으로는 저장하지 않아요.`)) return;
  try { if (nativeFolder) await native.folder.clear(); else await kv.del("folder"); } catch { /* 이미 없음 */ }
  folder = null;
  folderErr = "";
  for (const m of all) if (m.file) { delete m.file; memos.put(m).catch(() => {}); }
  toast("폴더 연결을 끊었어요");
  renderFolder();
});
$("#backup").addEventListener("click", async () => {
  await flushSave();
  const p = stamp(new Date());
  const data = { app: "Mneme", version: 1, exportedAt: new Date().toISOString(), memos: all.map(({ file, ...m }) => m) };
  download(`Mneme 백업 ${p.y}-${p.m}-${p.d}.json`, JSON.stringify(data, null, 2), "application/json");
  toast(`메모 ${all.length}개를 백업했어요`);
});
$("#restore").addEventListener("click", () => $("#restore-file").click());
$("#restore-file").addEventListener("change", async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    const list = Array.isArray(j) ? j : j.memos;
    if (!Array.isArray(list)) throw new Error("형식");
    let n = 0;
    for (const raw of list) {
      if (!raw || typeof raw.id !== "string" || typeof raw.body !== "string") continue;
      const m = { pinned: false, audioIds: [], ...raw, createdAt: Number(raw.createdAt) || Date.now(), updatedAt: Number(raw.updatedAt) || Date.now() };
      const have = all.find((x) => x.id === m.id);
      if (have && have.updatedAt >= m.updatedAt) continue;
      if (have) Object.assign(have, m); else all.push(m);
      await memos.put(have || m);
      queueFile(() => writeFile(have || m));
      n++;
    }
    rebuildVocab();
    renderWords();
    pushWidget();
    toast(n ? `메모 ${n}개를 불러왔어요` : "새로 불러올 메모가 없었어요");
  } catch { toast("백업 파일을 읽지 못했어요. Mneme(예전 이름 퀵메모)에서 내보낸 .json 파일인지 확인해 주세요."); }
});

// ======================= 똑똑한 AI: 자동 정리 · 비슷한 메모 · 내 메모에 묻기 · 돌아보기 · 말하면 정리까지
// 토큰 아끼기: 자동 정리는 메모 하나에 짧은 요청 한 번(가벼운 모델), 묻기는 기기 안에서 고른 메모 몇 개만, 비슷한 메모는 AI 없이
const brainIdx = makeIndex();
const QUESTION = /[?？]|언제|어디|뭐|무엇|누구|얼마|몇|어땠|했지|였지|갔지|더라|했나|있나|알려/;
const looksLikeQuestion = (q) => QUESTION.test(String(q || "")) && String(q).trim().length >= 3;
// 자동 정리·묻기·돌아보기에 쓸 모델: @명령과 같은 회사, 빠르게(가벼운 모델·생각 줄이기)
function pickLight() {
  const p = pickFor("@");
  if (!p) return null;
  const own = S.perTemplate["@"] && S.perTemplate["@"].provider === p.provider;
  return { provider: p.provider, model: own ? p.model : fastModelOf(p.provider, modelList(p.provider)) || p.model, fast: true };
}

// ---- 자동 정리: 저장하고 잠시 뒤 뒤에서. 쓰는 중인 메모는 손대지 않는다
let tidyTimer = 0, tidying = null, tidyStop = "", voiceQuick = null;
function queueTidy(ms = 12000) {
  if (!S.smart.tidy || tidyStop) return;
  clearTimeout(tidyTimer);
  tidyTimer = setTimeout(runTidy, ms);
}
const busyEditing = (m) => m === cur && (dirty || Date.now() - lastEdit < 10000 || Boolean(asking) || isListening());
function tidyNext() {
  return all.filter((m) => needsTidy(m, S.smart.since) && !busyEditing(m)).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
}
async function runTidy() {
  if (tidying || !S.smart.tidy || tidyStop || (navigator.onLine === false)) return;
  const pick = pickLight();
  if (!pick) return; // 키가 없으면 조용히 건너뛴다
  const m = tidyNext();
  if (!m) { if (cur && needsTidy(cur, S.smart.since)) queueTidy(); return; } // 쓰는 중이면 조금 뒤에
  const ok = await tidyOne(m, pick);
  if (ok) queueTidy(1500); // 다음 것
}
async function tidyOne(m, pick) {
  const body = m.body;
  const ctl = new AbortController();
  tidying = { memo: m, ctl };
  if (m === cur) renderAuto();
  try {
    const raw = await complete(pick.provider, cfg(pick.provider), pick.model, buildTidyPrompt(body, new Date()), ctl.signal, { json: true, fast: true });
    m.auto = readTidy(parseJsonLoose(raw), body, new Date());
  } catch (e) {
    const code = e && e.code;
    if (code === "auth" || code === "rate" || code === "notfound") {
      // 키·한도 문제는 이번에 연 동안 멈춘다 (설정에 이유를 보여 준다)
      tidyStop = e.message || "자동 정리를 멈췄어요";
      renderSmart();
      return false;
    }
    if (code === "network" || code === "cancelled") return false;
    m.auto = { ...(m.auto || {}), h: tidyHash(body), at: Date.now() }; // 형식이 어긋난 답: 같은 글로 다시 묻지 않는다
  } finally {
    tidying = null;
    if (m === cur) renderAuto();
  }
  if (!all.includes(m)) return true; // 그새 지운 메모
  try { await memos.put(m); } catch { /* 다음 저장 때 */ }
  queueFile(() => writeFile(m));
  pushWidget();
  if (m === cur) renderAuto();
  refreshSide();
  if (!$("#view-list").hidden) renderList();
  return true;
}
// 이 메모를 바로 정리 (말하기가 끝났을 때, [다시 정리])
async function tidyNow(m, { quiet = false } = {}) {
  const pick = pickLight();
  if (!pick) { if (!quiet) toast("AI 회사 키를 넣으면 정리까지 해 줘요", { label: "설정", run: goSettings }); return false; }
  for (let k = 0; tidying && k < 60; k++) await new Promise((r) => setTimeout(r, 500));
  if (tidying) return false;
  return tidyOne(m, pick);
}
function autoNote(m) {
  const a = m.auto || {};
  const bits = [a.title, (a.todos || []).length ? `할 일 ${a.todos.length}` : "", (a.events || []).length ? `일정 ${a.events.length}` : ""].filter(Boolean);
  return bits.join(" · ");
}
// 위젯·바로가기 마이크: 다 말하면 저장 → 정리 → 알려 주기
async function finishVoice(m) {
  if (!m || !m.body.trim()) return;
  await flushSave();
  if (!S.smart.tidy || !needsTidy(m, 0)) { toast("받아 적어 저장했어요"); return; }
  toast("받아 적었어요. 정리하는 중…");
  const ok = await tidyNow(m);
  if (ok && m.auto && m.auto.title) toast(`정리했어요: ${autoNote(m)}`, m === cur ? { label: "보기", run: openAuto } : null);
}

// ---- ?로 끝나는 질문에 답 달기: 저장하고 잠시 뒤, 쓰는 중이 아닐 때 그 줄 아래에 '> 답'
// 토큰 아끼기: 메모 하나의 질문을 한 번에(세 개까지), 가벼운 모델로. 같은 질문은 한 번만(m.asked)
let ansTimer = 0, answering = null, ansStop = "";
const userTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } };
function queueAnswer(ms = 4000) {
  if (!S.smart.answer || ansStop) return;
  clearTimeout(ansTimer);
  ansTimer = setTimeout(runAnswer, ms);
}
const wantsAnswer = (m) => Boolean(S.smart.answer) && needsAnswer(m, S.smart.answerSince);
// 답은 쓰는 자리를 건드리지 않고 들어가서, 자동 정리보다 짧게(4초) 손을 떼면 단다
const holdAnswer = (m) => (m === cur && (dirty || Date.now() - lastEdit < 4000 || Boolean(asking) || isListening())) || Boolean(pend && pend.memo === m);
async function runAnswer() {
  if (answering || !S.smart.answer || ansStop || navigator.onLine === false) return;
  const pick = pickLight();
  if (!pick) { renderAuto(); return; } // 키가 없으면 메모 아래에 알린다
  const m = all.filter((x) => wantsAnswer(x) && !holdAnswer(x)).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (!m) { if (cur && wantsAnswer(cur)) queueAnswer(3000); return; } // 쓰는 중이면 조금 뒤에
  const ok = await answerOne(m, pick);
  if (ok) queueAnswer(1500); // 다음 것
}
// 키 없이 쓰는 공개 자료(날씨·환율)를 받는다. 못 받으면 null, 멈추면 AbortError
async function getJson(url, signal) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  const stop = () => ctl.abort();
  if (signal) signal.addEventListener("abort", stop);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) {
    if (signal && signal.aborted) throw e;
    return null;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", stop);
  }
}
// 검색 키로 웹 검색: 앱·컴퓨터 앱은 직접(브라우저 제한 없이), 웹은 브라우저 fetch로
let searchStop = "";
async function runSearch(service, key, query, signal) {
  const req = searchRequest(service, key, query);
  const label = (SEARCH_SERVICES[service] || SEARCH_SERVICES.tavily).label;
  let r = null;
  try { r = await native.searchApi(req); }
  catch (e) { throw new SearchError("network", (e && e.message) || `${label}에 연결하지 못했어요`); }
  if (!r) {
    try {
      const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, signal });
      let json = null;
      try { json = await res.json(); } catch { /* 글이 아님 */ }
      r = { status: res.status, json };
    } catch (e) {
      if (signal && signal.aborted) throw e;
      throw new SearchError("network", `${label}에 연결하지 못했어요. 웹 브라우저에서는 막힐 수 있어요(Mneme 앱에서는 돼요)`);
    }
  }
  return readSearch(service, r.status, r.json);
}
async function answerOne(m, pick) {
  const qs = pendingQuestions(m.body, m.asked).slice(0, 3);
  if (!qs.length) return false;
  const ctl = new AbortController(), now = new Date(), tz = userTz();
  answering = { memo: m, ctl };
  if (m === cur) renderAuto();
  const hits = searchMemos(all.filter((x) => x !== m), qs.map((q) => q.q).join(" "), now, { limit: 4, index: brainIdx });
  const needs = qs.map((q) => questionNeeds(q.q));
  const nativeWeb = Boolean(S.smart.web) && webCapable(pick.provider);
  const srch = S.search && S.search.key ? { service: S.search.service, key: S.search.key, run: runSearch } : null;
  // 1) 앱이 먼저 찾기: 날씨·미세먼지·환율·시각은 키 없이, 그 밖은 검색 키로(그 AI가 직접 검색을 못 할 때만)
  let found = { facts: [], searchError: null };
  if (needs.some((n) => n.data || n.search)) {
    try { found = await gatherFacts(qs, { tz, now, signal: ctl.signal, getJson, search: !nativeWeb && S.smart.web ? srch : null }); }
    catch (e) {
      if (ctl.signal.aborted || (e && e.name === "AbortError")) { answering = null; if (m === cur) renderAuto(); return false; }
    }
  }
  const facts = found.facts || [];
  if (found.searchError && (found.searchError.code === "auth" || found.searchError.code === "rate")) {
    searchStop = found.searchError.message;
    renderSmart();
    if (m === cur) toast(`${searchStop}. 검색 없이 답할게요.`, { label: "설정", run: goSettings });
  } else if (found.searched) searchStop = "";
  const searchNote = nativeWeb ? "" : !S.smart.web ? "off" : !srch ? "nokey" : "";
  // 2) 그 AI가 직접 검색할 수 있으면, 찾아 둔 자료로 모자란 질문이 있을 때만 검색을 켠다 (검색 요금 아끼기)
  const wantWeb = nativeWeb && needs.some((n, k) => n.search || (n.data && !facts.some((f) => f.qi === k)));
  const prompt = (web) => buildAnswerPrompt(qs, m.body, hits, now, { web, tz, facts, searchNote: web ? "" : nativeWeb ? "" : searchNote });
  const plain = async () => ({ text: await complete(pick.provider, cfg(pick.provider), pick.model, prompt(false), ctl.signal, { json: false, fast: true }), sources: [], searched: false });
  let res = null, failed = "";
  try {
    if (wantWeb) {
      try { res = await completeWeb(pick.provider, cfg(pick.provider), pick.model, prompt(true), ctl.signal, { fast: true, tz }); }
      catch (e) { if (e && e.code === "noweb") res = await plain(); else throw e; } // 이 모델·키가 웹 검색을 안 받으면 검색 없이
    } else res = await plain();
  } catch (e) {
    const code = e && e.code;
    answering = null;
    if (m === cur) renderAuto();
    if (code === "auth" || code === "rate" || code === "notfound") {
      ansStop = e.message || "질문 답하기를 멈췄어요";
      renderSmart();
      if (m === cur) toast(`질문에 답하지 못했어요. ${ansStop}`, { label: "설정", run: goSettings });
      return false;
    }
    if (code === "network" || code === "cancelled") return false; // 다음에 저장할 때 다시
    failed = (e && e.message) || "답을 받지 못했어요";
  }
  const blocks = res ? readAnswers(res.text, qs.length).map((t, k) => answerBlock(t, res.searched ? res.sources : sourcesFor(facts, k))) : [];
  // 답을 넣는 동안 쓰고 있으면 손을 뗄 때까지 기다린다 (1분까지)
  for (let k = 0; k < 40 && holdAnswer(m); k++) await new Promise((r) => setTimeout(r, 1500));
  answering = null;
  // 같은 질문은 한 번만: 답을 못 받았거나 지워도 다시 묻지 않는다 (네트워크 문제는 위에서 빠졌다)
  m.asked = [...(m.asked || []), ...qs.map((q) => q.key)].slice(-60);
  if (!all.includes(m)) return true; // 그새 지운 메모
  let put = 0;
  if (blocks.some(Boolean) && !holdAnswer(m)) {
    if (m === cur) {
      const old = ta.value, next = insertAnswers(old, qs, blocks);
      if (next !== old) {
        let a = 0;
        while (a < old.length && a < next.length && old[a] === next[a]) a++;
        let b = 0;
        while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
        ta.setRangeText(next.slice(a, next.length - b), a, old.length - b, "preserve"); // 커서는 그대로
        cur.body = ta.value;
        put = 1;
        analyze();
        renderMeta();
      }
    } else {
      const next = insertAnswers(m.body, qs, blocks);
      if (next !== m.body) { m.body = next; put = 1; }
    }
  }
  try { await memos.put(m); } catch { /* 다음 저장 때 */ }
  if (put) { queueFile(() => writeFile(m)); pushWidget(); refreshSide(); if (!$("#view-list").hidden) renderList(); }
  if (m === cur) renderAuto();
  if (failed && m === cur) toast(`질문에 답하지 못했어요. ${failed}`);
  else if (put && m !== cur) toast(`'${cardTitle(m)}' 메모의 질문에 답을 달았어요`, { label: "보기", run: () => openMemo(m) });
  return true;
}
// 키가 없어서 자동 기능을 못 할 때 메모 아래에 알릴 말 (없으면 "")
function noKeyNote(m) {
  if (!m || !S.smart.keyHint || pickLight() || !isSaved(m)) return "";
  if (wantsAnswer(m)) return "AI 키가 없어서 질문에 답하지 못했어요.";
  if (S.smart.tidy && needsTidy(m, S.smart.since)) return "AI 키가 없어서 자동 정리를 건너뛰었어요.";
  return "";
}

// 메모 아래 작은 줄: 자동 정리 결과
function renderAuto() {
  const row = $("#auto-row");
  row.replaceChildren();
  if (!cur) { row.hidden = true; return; }
  if (answering && answering.memo === cur) { row.append(el("span", "lead", "AI가 질문에 답하는 중…")); row.hidden = false; return; }
  if (tidying && tidying.memo === cur) { row.append(el("span", "lead", "AI가 정리하는 중…")); row.hidden = false; return; }
  const nk = noKeyNote(cur);
  if (nk) {
    row.append(el("span", "lead", nk));
    const go = el("button", "chip mini", "키 넣기"); go.type = "button"; go.addEventListener("click", goSettings);
    const off = el("button", "chip mini", "그만 보기"); off.type = "button";
    off.addEventListener("click", () => { S.smart.keyHint = false; saveSettings(); renderAuto(); renderSmart(); toast("설정 → 똑똑한 AI에서 다시 켤 수 있어요"); });
    row.append(go, off);
    row.hidden = false;
    return;
  }
  const a = cur.auto;
  if (!a || !(a.title || (a.tags || []).length || (a.todos || []).length || (a.events || []).length) || FM.test(cur.body)) { row.hidden = true; return; }
  row.append(el("span", "lead", "AI 정리"));
  const add = (label, cls) => { const b = el("button", `chip mini${cls ? " " + cls : ""}`, label); b.type = "button"; b.addEventListener("click", openAuto); row.append(b); };
  if (a.title) add(a.title);
  for (const t of a.tags || []) if (!tagsOf(cur.body).includes(t)) add(`#${t}`, "tag");
  if ((a.todos || []).length) add(`할 일 ${a.todos.length}`);
  if ((a.events || []).length) add(`일정 ${a.events.length}`);
  row.hidden = false;
}
function eventLine(e) { return `${e.date.slice(5).replace("-", ".")}${e.time ? " " + e.time : ""} ${e.what}`; }
function addEvent(e) {
  const r = eventDate(e);
  if (native.has("calendar")) native.calendar(e.what, r).catch(() => openUrl(googleCalendarUrl(e.what, r)));
  else openUrl(googleCalendarUrl(e.what, r));
  toast(native.has("calendar") ? "캘린더에서 [저장]을 누르면 끝나요" : "구글 캘린더에서 [저장]을 누르면 끝나요");
}
function calButton(e) { const b = el("button", "btn small", "캘린더"); b.type = "button"; b.addEventListener("click", () => addEvent(e)); return b; }
const missingTodos = (m) => ((m.auto && m.auto.todos) || []).filter((t) => !m.body.replace(/\s+/g, "").includes(t.replace(/\s+/g, "")));
function openAuto() {
  if (!cur) return;
  const a = cur.auto || {};
  $("#auto-title").textContent = a.title ? `제목: ${a.title}` : "아직 정리하지 않았어요.";
  $("#auto-tags").replaceChildren(...(a.tags || []).map((t) => el("span", "chip mini tag", `#${t}`)));
  const todos = a.todos || [], events = a.events || [];
  $("#auto-todos-h").hidden = !todos.length;
  $("#auto-todos").replaceChildren(...todos.map((t) => { const li = el("li"); li.append(el("span", "", "☐"), el("span", "grow", t)); return li; }));
  $("#auto-events-h").hidden = !events.length;
  $("#auto-events").replaceChildren(...events.map((e) => { const li = el("li"); li.append(el("span", "grow", eventLine(e)), calButton(e)); return li; }));
  $("#auto-todo-in").hidden = !missingTodos(cur).length;
  say($("#auto-msg"), a.at ? `${whenText(a.at)}에 정리${a.h && a.h !== tidyHash(cur.body) ? " · 그 뒤에 메모가 바뀌어서 곧 다시 정리해요" : ""}` : "");
  openSheet("auto-sheet");
}
$("#auto-close").addEventListener("click", closeSheet);
$("#auto-todo-in").addEventListener("click", () => {
  const add = missingTodos(cur);
  if (!add.length) return;
  closeSheet();
  const v = ta.value.replace(/\s*$/, "");
  setText(`${v}${v ? "\n\n" : ""}${add.map((t) => `- [ ] ${t}`).join("\n")}\n`);
  toast(`할 일 ${add.length}개를 메모 끝에 넣었어요`);
});
$("#auto-again").addEventListener("click", async () => {
  const m = cur;
  if (!m || !m.body.trim()) return;
  closeSheet();
  await flushSave();
  if (!isSaved(m)) return;
  delete m.auto;
  const ok = await tidyNow(m);
  if (ok) toast(m.auto && m.auto.title ? `정리했어요: ${autoNote(m)}` : "정리할 내용이 없었어요");
  else if (tidyStop) toast(tidyStop);
});
$("#auto-clear").addEventListener("click", async () => {
  // 지우면 이 글 그대로인 동안은 다시 정리하지 않는다
  cur.auto = { h: tidyHash(cur.body), at: Date.now() };
  closeSheet();
  renderAuto();
  if (isSaved(cur)) { await memos.put(cur).catch(() => {}); queueFile(() => writeFile(cur)); }
  refreshSide();
});

// ---- 쓰는 중에 비슷한 예전 메모 (기기 안에서만)
let relTimer = 0;
function queueRelated() { clearTimeout(relTimer); relTimer = setTimeout(renderRelated, 900); }
function renderRelated() {
  const row = $("#related");
  row.replaceChildren();
  const rel = S.smart.related && cur ? relatedMemos(ta.value, all, { excludeId: cur.id, index: brainIdx }) : [];
  if (!rel.length) { row.hidden = true; return; }
  row.append(el("span", "lead", "비슷한 메모"));
  for (const r of rel) {
    const b = el("button", "chip mini", cardTitle(r.memo));
    b.type = "button";
    b.title = `겹치는 말: ${r.shared.slice(0, 4).join(", ")} · ${whenText(r.memo.updatedAt)}`;
    b.addEventListener("click", () => openMemo(r.memo));
    row.append(b);
  }
  row.hidden = false;
}

// ---- 내 메모에 묻기: 기기 안에서 찾은 메모 몇 개만 AI에 보낸다
let recallCtl = null, recallHits = [], recallOut = "", recallQ = "";
function openRecall(q = "") {
  flushSave();
  $("#recall-q").value = q;
  recallHits = []; recallOut = "";
  renderRecall();
  say($("#recall-msg"), "");
  openSheet("recall-sheet");
  renderRecallUsing();
  if (q) runRecall(); else setTimeout(() => $("#recall-q").focus(), 60);
}
function renderRecallUsing() {
  const p = pickLight();
  $("#recall-using").textContent = p ? `기기 안에서 관련 메모를 찾고, 그것만 ${shortLabel(p.provider)} · ${p.model}에 보내요` : "AI 키가 없으면 찾은 메모만 보여 줘요";
}
function renderRecall(cites = []) {
  const box = $("#recall-hits");
  box.replaceChildren(...recallHits.map((h, k) => {
    const b = el("button", "hit" + (cites.includes(k + 1) ? " cited" : ""));
    b.type = "button";
    b.append(el("span", "n", `[${k + 1}]`), el("span", "t", cardTitle(h.memo)), el("span", "p", `${whenText(h.memo.createdAt)} · ${h.snippet}`));
    b.addEventListener("click", () => { closeSheet(); openMemo(h.memo); });
    return b;
  }));
  $("#recall-hits-h").hidden = !recallHits.length;
  $("#recall-answer").hidden = !recallOut;
  $("#recall-answer").textContent = recallOut;
  $("#recall-done").hidden = !recallOut && !recallCtl;
  $("#recall-copy").hidden = $("#recall-save").hidden = !recallOut || Boolean(recallCtl);
  $("#recall-stop").hidden = !recallCtl;
}
async function runRecall() {
  const q = $("#recall-q").value.trim();
  if (!q) return;
  if (recallCtl) recallCtl.abort();
  recallQ = q; recallOut = "";
  recallHits = searchMemos(all, q, new Date(), { limit: 6, index: brainIdx });
  renderRecall();
  if (!recallHits.length) { say($("#recall-msg"), all.length ? "관련 메모를 찾지 못했어요. 다른 낱말로 물어보세요." : "아직 메모가 없어요."); return; }
  const pick = pickLight();
  if (!pick) { say($("#recall-msg"), `관련 메모 ${recallHits.length}개를 찾았어요. AI 키를 넣으면 답까지 해 줘요.`); return; }
  const ctl = recallCtl = new AbortController();
  say($("#recall-msg"), `메모 ${recallHits.length}개를 보고 답하는 중…`);
  renderRecall();
  try {
    const out = await complete(pick.provider, cfg(pick.provider), pick.model, buildRecallPrompt(q, recallHits, new Date()), ctl.signal, {
      json: false, fast: true, onText: (t) => { if (recallCtl === ctl) { recallOut = t.replace(/\*\*(.+?)\*\*/g, "$1"); $("#recall-answer").hidden = false; $("#recall-answer").textContent = recallOut; } },
    });
    if (recallCtl !== ctl) return;
    const r = readRecall(out, recallHits.length);
    recallOut = r.text;
    recallCtl = null;
    say($("#recall-msg"), "");
    renderRecall(r.cites);
  } catch (e) {
    if (recallCtl !== ctl) return;
    recallCtl = null;
    say($("#recall-msg"), e && e.code === "cancelled" ? "멈췄어요." : (e && e.message) || "답을 받지 못했어요.", e && e.code === "cancelled" ? "" : "err");
    renderRecall();
  }
}
$("#btn-recall").addEventListener("click", () => { const q = $("#search").value.trim(); openRecall(looksLikeQuestion(q) ? q : ""); });
$("#recall-form").addEventListener("submit", (e) => { e.preventDefault(); runRecall(); });
$("#recall-stop").addEventListener("click", () => { if (recallCtl) recallCtl.abort(); });
$("#recall-close").addEventListener("click", closeSheet);
$("#recall-copy").addEventListener("click", () => copyText(recallOut));
$("#recall-save").addEventListener("click", () => {
  const src = recallHits.map((h, k) => `[${k + 1}] ${cardTitle(h.memo)} (${whenText(h.memo.createdAt)})`).join("\n");
  const m = blankMemo();
  m.body = `Q. ${recallQ}\n\n${recallOut}\n\n찾은 메모\n${src}\n`;
  flushSave();
  saveMemo(m).catch(() => toast("저장하지 못했어요"));
  closeSheet();
  showMemo(m, { caretEnd: false });
  selectTab("memo");
  toast("답을 새 메모로 저장했어요");
});

// ---- 하루·주간 돌아보기: 숫자·남은 할 일·다가오는 일정은 기기 안에서, 요약만 AI로
const REVIEW_KINDS = [["today", "오늘"], ["yesterday", "어제"], ["week", "이번 주"], ["lastweek", "지난주"]];
let reviewKind = "today", reviewCtl = null, reviewOut = "", reviewFor = "";
function reviewData() {
  const now = new Date();
  const p = periodOf(reviewKind, now, Number(S.weekStart));
  const list = memosIn(all, p).filter((m) => !/#돌아보기\s*$/.test(m.body.trim()));
  return { p, list, todos: openTodos(all, { limit: 30 }), events: upcomingEvents(all, now, 14) };
}
function openReview(kind) {
  if (kind) reviewKind = kind;
  flushSave();
  renderReview();
  say($("#review-msg"), "");
  openSheet("review-sheet");
}
function renderReview() {
  const { p, list, todos, events } = reviewData();
  $("#review-chips").replaceChildren(...REVIEW_KINDS.map(([k, label]) => {
    const b = el("button", "chip", label);
    b.type = "button";
    b.setAttribute("aria-pressed", String(k === reviewKind));
    b.addEventListener("click", () => { if (reviewCtl) reviewCtl.abort(); reviewKind = k; say($("#review-msg"), ""); renderReview(); });
    return b;
  }));
  $("#review-stat").textContent = `${p.label}(${p.days}) 쓴 메모 ${list.length}개 · 남은 할 일 ${todos.length}개${events.length ? ` · 2주 안 일정 ${events.length}개` : ""}`;
  const show = reviewFor === reviewKind && reviewOut;
  $("#review-answer").hidden = !show;
  $("#review-answer").textContent = show ? reviewOut : "";
  $("#review-todos-h").hidden = !todos.length;
  $("#review-todos").replaceChildren(...todos.slice(0, 15).map((t) => {
    const li = el("li");
    const from = el("button", "link from", cardTitle(t.memo).slice(0, 18));
    from.type = "button";
    from.addEventListener("click", () => { closeSheet(); openMemo(t.memo); });
    li.append(el("span", "", "☐"), el("span", "grow", t.text), from);
    return li;
  }));
  $("#review-events-h").hidden = !events.length;
  $("#review-events").replaceChildren(...events.slice(0, 8).map((x) => { const li = el("li"); li.append(el("span", "grow", eventLine(x.event)), calButton(x.event)); return li; }));
  $("#review-run").disabled = !list.length || Boolean(reviewCtl);
  $("#review-run").textContent = show ? "다시 요약" : "AI로 요약";
  $("#review-stop").hidden = !reviewCtl;
  $("#review-save").hidden = !show || Boolean(reviewCtl);
}
$("#review-run").addEventListener("click", async () => {
  const pick = pickLight();
  if (!pick) { say($("#review-msg"), "AI 회사 키를 넣으면 요약해 줘요. 남은 할 일과 일정은 키 없이도 보여요.", "err"); return; }
  const { p, list, todos } = reviewData();
  if (!list.length) return;
  const kind = reviewKind;
  const ctl = reviewCtl = new AbortController();
  reviewFor = kind; reviewOut = "";
  renderReview();
  say($("#review-msg"), `메모 ${list.length}개를 요약하는 중…`);
  try {
    const out = await complete(pick.provider, cfg(pick.provider), pick.model, buildReviewPrompt(p, list, todos, new Date()), ctl.signal, {
      json: false, fast: true, onText: (t) => { if (reviewCtl === ctl) { reviewOut = t.replace(/\*\*(.+?)\*\*/g, "$1"); $("#review-answer").hidden = false; $("#review-answer").textContent = reviewOut; } },
    });
    if (reviewCtl !== ctl) return;
    reviewOut = String(out || "").replace(/\*\*(.+?)\*\*/g, "$1").trim();
    say($("#review-msg"), "");
  } catch (e) {
    if (reviewCtl !== ctl) return;
    say($("#review-msg"), e && e.code === "cancelled" ? "멈췄어요." : (e && e.message) || "요약하지 못했어요.", e && e.code === "cancelled" ? "" : "err");
  } finally {
    if (reviewCtl === ctl) { reviewCtl = null; renderReview(); }
  }
});
$("#review-stop").addEventListener("click", () => { if (reviewCtl) reviewCtl.abort(); });
$("#review-close").addEventListener("click", closeSheet);
$("#review-save").addEventListener("click", () => {
  const { p, todos, events } = reviewData();
  const m = blankMemo();
  m.body = reviewMemoBody(p, reviewOut, todos, events);
  flushSave();
  saveMemo(m).catch(() => toast("저장하지 못했어요"));
  closeSheet();
  showMemo(m, { caretEnd: false });
  selectTab("memo");
  toast("돌아보기를 새 메모로 저장했어요");
});
$("#btn-review").addEventListener("click", () => openReview());
// 저녁 8시 뒤 처음 열면 오늘을, 일요일 저녁엔 한 주를 한 번 권한다
const NUDGE_KEY = "mneme.reviewNudge";
function maybeNudge() {
  if (!S.smart.review || sheetOpen || isListening()) return;
  const now = new Date();
  const kind = reviewNudge(now, lsGet(NUDGE_KEY) || "");
  if (!kind) return;
  const n = memosIn(all, periodOf(kind, now, Number(S.weekStart))).length;
  if (!n) return;
  lsSet(NUDGE_KEY, `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
  toast(kind === "week" ? `이번 주 메모 ${n}개를 썼어요. 돌아볼까요?` : `오늘 메모 ${n}개를 썼어요. 돌아볼까요?`, { label: "돌아보기", run: () => openReview(kind) });
}

// ---- 설정: 똑똑한 AI
function renderSmart() {
  $("#smart-tidy").checked = Boolean(S.smart.tidy);
  $("#smart-related").checked = Boolean(S.smart.related);
  $("#smart-review").checked = Boolean(S.smart.review);
  $("#smart-answer").checked = Boolean(S.smart.answer);
  $("#smart-web").checked = Boolean(S.smart.web);
  $("#smart-web").disabled = !S.smart.answer;
  $("#smart-keyhint").checked = Boolean(S.smart.keyHint);
  const ap = pickLight();
  $("#answer-note").textContent = ansStop ? `질문 답하기를 잠시 멈췄어요: ${ansStop}`
    : !ap ? "AI 키를 넣어야 답해요."
    : searchStop ? `검색 키로 찾지 못했어요: ${searchStop}`
    : S.smart.web && !webCapable(ap.provider) && !S.search.key ? `지금 쓰는 ${shortLabel(ap.provider)}는 직접 웹 검색을 못 해요. 날씨·미세먼지·환율은 앱이 찾아서 답하고, 그 밖의 바깥 정보는 아래에 검색 키를 넣으면 찾아요.` : "";
  $("#answer-note").hidden = !$("#answer-note").textContent;
  $("#search-wrap").hidden = !S.smart.answer || !S.smart.web;
  $("#search-svc").value = S.search.service in SEARCH_SERVICES ? S.search.service : "tavily";
  if (document.activeElement !== $("#search-key")) $("#search-key").value = S.search.key || "";
  const sv = SEARCH_SERVICES[$("#search-svc").value];
  $("#search-hint").textContent = ap && webCapable(ap.provider)
    ? `지금 쓰는 ${shortLabel(ap.provider)}는 직접 검색해서 이 키는 쓰지 않아요. 딥시크처럼 검색을 못 하는 AI로 바꾸면 이 키로 찾아요. ${sv.label}: ${sv.note}.`
    : `${sv.label}: ${sv.note}. 키가 없어도 날씨·미세먼지·환율·다른 도시 시각은 찾아서 답해요.`;
  const old = S.smart.tidy ? all.filter((m) => needsTidy(m, 0) && !needsTidy(m, S.smart.since)).length : 0;
  $("#tidy-old-wrap").hidden = !old && !tidyStop;
  $("#tidy-old").hidden = !old;
  $("#tidy-old-text").textContent = tidyStop ? `자동 정리를 잠시 멈췄어요: ${tidyStop}` : `켜기 전에 쓴 메모 ${old}개는 아직 정리하지 않았어요. 하나에 짧은 요청 한 번씩 써요.`;
}
$("#smart-tidy").addEventListener("change", (e) => {
  S.smart.tidy = e.target.checked;
  if (S.smart.tidy) { S.smart.since = Date.now(); tidyStop = ""; queueTidy(2000); } else clearTimeout(tidyTimer);
  saveSettings(); renderSmart(); renderAuto();
});
$("#smart-related").addEventListener("change", (e) => { S.smart.related = e.target.checked; saveSettings(); renderRelated(); });
$("#smart-review").addEventListener("change", (e) => { S.smart.review = e.target.checked; saveSettings(); });
$("#smart-answer").addEventListener("change", (e) => {
  S.smart.answer = e.target.checked;
  // 다시 켜면 그때부터 고친 메모의 질문에만 답한다
  if (S.smart.answer) { S.smart.answerSince = Date.now(); ansStop = ""; } else clearTimeout(ansTimer);
  saveSettings(); renderSmart();
});
$("#smart-web").addEventListener("change", (e) => { S.smart.web = e.target.checked; saveSettings(); renderSmart(); });
$("#search-svc").addEventListener("change", (e) => { S.search.service = e.target.value; searchStop = ""; saveSettings(); renderSmart(); });
$("#search-key").addEventListener("change", (e) => { S.search.key = e.target.value.trim(); searchStop = ""; saveSettings(); renderSmart(); });
$("#search-show").addEventListener("click", () => { const k = $("#search-key"); k.type = k.type === "password" ? "text" : "password"; $("#search-show").textContent = k.type === "password" ? "보기" : "숨기기"; });
$("#search-get").addEventListener("click", () => openUrl(SEARCH_SERVICES[$("#search-svc").value].signup));
$("#smart-keyhint").addEventListener("change", (e) => { S.smart.keyHint = e.target.checked; saveSettings(); renderAuto(); });
$("#tidy-old").addEventListener("click", () => {
  if (!pickLight()) { toast("AI 회사 키를 먼저 넣어 주세요"); return; }
  S.smart.since = 1; // 예전 메모까지 모두
  tidyStop = "";
  saveSettings(); renderSmart();
  queueTidy(300);
  toast("예전 메모를 하나씩 정리할게요. 앱을 켜 둔 동안 진행돼요.");
});

// ======================= 나갈 때 저장
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) { queueAnswer(3000); queueTidy(4000); setTimeout(maybeNudge, 800); }
  if (document.hidden) {
    flushSave();
    if (listening) say($("#memo-msg"), "화면을 벗어나면 받아쓰기가 멈출 수 있어요.");
  }
});
window.addEventListener("pagehide", () => { flushSave(); });

// ======================= 처음
async function init() {
  refreshSettings();
  try { all = (await memos.all()) || []; } catch { all = []; say($("#memo-msg"), "브라우저 저장 공간을 열지 못했어요. 시크릿 창이면 일반 창에서 열어 주세요.", "err"); }
  for (const m of all) if (!m.audioIds) m.audioIds = [];
  showMemo(blankMemo());
  if (wide) selectTab("memo"); // 넓은 화면: 목록을 옆에 펼친다
  if (nativeFolder) { try { folder = await native.folder.info(); } catch { folder = null; } }
  else if (canFolder) { try { folder = (await kv.get("folder")) || null; } catch { folder = null; } }
  audio.prune(30).catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if (!native.is && "serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  pushWidget();
  const q = new URLSearchParams(location.search);
  // 다른 앱에서 [공유 → Mneme]로 보낸 글
  const shared = [q.get("title"), q.get("text"), q.get("url")].filter(Boolean).join("\n").trim();
  if (shared) { history.replaceState(null, "", location.pathname); takeShared({ title: q.get("title") || "", text: q.get("text") || "", url: q.get("url") || "" }, "share"); }
  if (native.desktop) {
    $("#list-hint").textContent = "메모는 이 컴퓨터의 Mneme 앱에만 있어요. 설정 → 저장에서 백업 파일을 만들어 다른 기기로 옮길 수 있어요.";
    $("#stt-browser-label").innerHTML = native.platform === "darwin"
      ? "Mac 받아쓰기 <small>무료. 메모 칸에서 Fn(🌐) 키를 두 번 누르면 돼요.</small>"
      : "Windows 받아쓰기 <small>무료. 메모 칸에서 Win + H 를 누르면 돼요.</small>";
    document.addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest("a[href]");
      if (!a || !/^(https?:|mailto:|tel:)/i.test(a.getAttribute("href") || "")) return;
      e.preventDefault();
      openUrl(a.href);
    });
  }
  if (native.is) {
    // 앱: 백업 파일은 메신저 등으로 받으면 종류가 흐릿하게 붙는다 → 아무 파일이나 고르게 하고 내용으로 확인
    $("#restore-file").removeAttribute("accept");
    // 앱: 화면 속 웹 링크(키 발급 페이지 등)는 휴대폰 브라우저로
    document.addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest("a[href]");
      if (!a || !/^(https?:|mailto:|tel:)/i.test(a.getAttribute("href") || "")) return;
      e.preventDefault();
      openUrl(a.href);
    });
    $("#list-hint").textContent = "메모는 이 휴대폰의 Mneme 앱에만 있어요. 설정 → 저장에서 백업 파일을 만들어 둘 수 있어요.";
    $("#stt-browser-label").innerHTML = "휴대폰 음성 인식 <small>무료. 말하는 동안 바로 글자가 들어가요. 멈추기 전까지 계속 들어요.</small>";
  }
  const started = await native.init({ onAction: nativeAction, onBack: nativeBack });
  queueAnswer(5000);
  queueTidy(6000);
  if (shared || started) return;
  setTimeout(maybeNudge, 1500);
  if (q.has("voice")) { voiceQuick = cur; startListening(); }
  else if (native.is || native.desktop) focusEditor(); // 앱은 열자마자 바로 쓸 수 있게
  else if (matchMedia("(pointer: fine)").matches) ta.focus();
}
init();

// 시험용: 자동 시험에서 상태를 들여다본다
window.__quickmemo = { get cur() { return cur; }, get all() { return all; }, flushSave, settings: () => S };

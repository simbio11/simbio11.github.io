// 퀵메모 날짜 엔진 — 한 줄에서 "이번주 수요일 3시" 같은 표현을 찾아 실제 날짜로 바꾼다.
// 순수 함수만 있다. 기준 규칙 (MVP 설계 v0.2)
// - 한 주는 월요일에 시작(설정에서 일요일로)
// - 요일만 쓰면 오늘을 뺀 가장 가까운 그 요일
// - 월·일만 쓴 날짜가 오늘보다 앞이면 내년. 단, 같은 달의 지난 날짜는 올해로 보고 "지난 날짜" 표시
// - 오전/오후 없는 1~7시는 오후로 본다(설정에서 끔)

export const DOW = "일월화수목금토";
const pad = (n) => String(n).padStart(2, "0");
const day0 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const valid = (y, m, d) => { const x = new Date(y, m - 1, d); return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d ? x : null; };

function weekStartOf(today, ws) {
  return addDays(today, -((today.getDay() - ws + 7) % 7));
}

// 월·일만 있을 때 연도 정하기
function pickYear(m, d, today) {
  let x = valid(today.getFullYear(), m, d);
  if (!x) return null;
  if (x < today) {
    if (x.getMonth() === today.getMonth()) return { date: x, past: true };
    x = valid(today.getFullYear() + 1, m, d);
    if (!x) return null;
  }
  return { date: x, past: false };
}

const DATE_RULES = [
  { re: /(이번|다다음|다음)\s*주\s*([월화수목금토일])요일/g, f: (m, t, o) => {
    const base = weekStartOf(t, o.weekStart);
    const idx = DOW.indexOf(m[2]);
    const off = { 이번: 0, 다음: 7, 다다음: 14 }[m[1]];
    return { date: addDays(base, ((idx - o.weekStart + 7) % 7) + off) };
  } },
  { re: /(이번|다음)\s*주말/g, f: (m, t, o) => {
    const base = weekStartOf(t, o.weekStart);
    const sat = addDays(base, ((6 - o.weekStart + 7) % 7) + (m[1] === "다음" ? 7 : 0));
    return { date: sat, end: addDays(sat, 1) };
  } },
  { re: /(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/g, f: (m) => { const x = valid(+m[1], +m[2], +m[3]); return x && { date: x }; } },
  { re: /(이번|다음)\s*달\s*(\d{1,2})\s*일/g, f: (m, t) => {
    const x = valid(t.getFullYear(), t.getMonth() + 1 + (m[1] === "다음" ? 1 : 0), +m[2]) ||
      (m[1] === "다음" ? valid(t.getFullYear() + (t.getMonth() === 11 ? 1 : 0), ((t.getMonth() + 1) % 12) + 1, +m[2]) : null);
    return x && { date: x, past: x < t };
  } },
  { re: /(\d{1,2})\s*월\s*(\d{1,2})\s*일/g, f: (m, t) => pickYear(+m[1], +m[2], t) },
  { re: /(?<![\d.\/])(1[0-2]|0?[1-9])\/(3[01]|[12]\d|0?[1-9])(?![\d.\/])/g, f: (m, t) => pickYear(+m[1], +m[2], t) },
  { re: /(\d+)\s*일\s*(?:뒤|후)/g, f: (m, t) => ({ date: addDays(t, +m[1]) }) },
  { re: /일주일\s*(?:뒤|후)/g, f: (m, t) => ({ date: addDays(t, 7) }) },
  { re: /(\d+)\s*주\s*(?:뒤|후)/g, f: (m, t) => ({ date: addDays(t, 7 * +m[1]) }) },
  { re: /(오늘|내일|모레|글피)/g, f: (m, t) => ({ date: addDays(t, { 오늘: 0, 내일: 1, 모레: 2, 글피: 3 }[m[1]]) }) },
  { re: /(?<![가-힣])([월화수목금토일])요일/g, f: (m, t) => {
    const diff = (DOW.indexOf(m[1]) - t.getDay() + 7) % 7 || 7;
    return { date: addDays(t, diff) };
  } },
];

const TIME_RE = /(오전|오후|아침|낮|저녁|밤|새벽)?\s*(\d{1,2})\s*시(?!간)(?:\s*(\d{1,2})\s*분|\s*(반))?|(?<![\d.:])([01]?\d|2[0-3]):([0-5]\d)(?![\d])/g;

function toHour(marker, h, pmGuess) {
  if (h > 24) return null;
  if (marker === "오후" || marker === "저녁" || marker === "밤") return h < 12 ? h + 12 : h;
  if (marker === "낮") return h < 7 ? h + 12 : h;
  if (marker === "오전" || marker === "아침" || marker === "새벽") return h === 12 ? 0 : h;
  if (pmGuess && h >= 1 && h <= 7) return h + 12;
  return h === 24 ? 0 : h;
}

function findTimes(line, pmGuess) {
  const out = [];
  for (const m of line.matchAll(TIME_RE)) {
    let h, mi;
    if (m[2] != null) {
      h = toHour(m[1], +m[2], pmGuess);
      mi = m[4] ? 30 : m[3] != null ? +m[3] : 0;
    } else {
      h = +m[5];
      mi = +m[6];
    }
    if (h == null || mi > 59) continue;
    const lead = m[0].length - m[0].trimStart().length;
    out.push({ index: m.index + lead, length: m[0].length - lead, h, mi });
  }
  return out;
}

// line에서 찾은 날짜 표현들. now: 기준 시각
// 돌려주는 것: [{ index, length, text, date, end?, hasTime, past }]
export function findDates(line, now = new Date(), opts = {}) {
  const o = { weekStart: 1, pmGuess: true, ...opts };
  const today = day0(now);
  const hits = [];
  for (const rule of DATE_RULES) {
    for (const m of line.matchAll(rule.re)) {
      const r = rule.f(m, today, o);
      if (!r || !r.date) continue;
      hits.push({ index: m.index, length: m[0].length, ...r });
    }
  }
  // 겹치면 먼저 나오고 긴 것을 남긴다
  hits.sort((a, b) => a.index - b.index || b.length - a.length);
  const dates = [];
  for (const h of hits) {
    const last = dates[dates.length - 1];
    if (last && h.index < last.index + last.length) continue;
    dates.push(h);
  }
  // 시간 붙이기: 날짜 바로 뒤(사이에 공백만)에 오는 시간은 그 날짜의 시간, 홀로 있는 시간은 오늘(지났으면 내일)
  const times = findTimes(line, o.pmGuess).filter((t) => !dates.some((d) => t.index < d.index + d.length && t.index + t.length > d.index));
  const out = [];
  const used = new Set();
  for (const d of dates) {
    const after = d.index + d.length;
    const t = times.find((x) => !used.has(x) && x.index >= after && /^\s*$/.test(line.slice(after, x.index)));
    const item = { index: d.index, length: d.length, date: d.date, end: d.end, past: Boolean(d.past), hasTime: false };
    if (t) {
      used.add(t);
      item.date = new Date(d.date.getFullYear(), d.date.getMonth(), d.date.getDate(), t.h, t.mi);
      item.length = t.index + t.length - d.index;
      item.hasTime = true;
      if (item.date < now) item.past = true;
    }
    out.push(item);
  }
  for (const t of times) {
    if (used.has(t)) continue;
    let x = new Date(today.getFullYear(), today.getMonth(), today.getDate(), t.h, t.mi);
    if (x < now) x = new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1, t.h, t.mi);
    out.push({ index: t.index, length: t.length, date: x, past: false, hasTime: true });
  }
  out.sort((a, b) => a.index - b.index);
  for (const r of out) r.text = line.slice(r.index, r.index + r.length);
  return out;
}

// 화면에 보이는 짧은 모양: 12.02(수) 15:00, 주말은 12.05(토)~12.06(일)
export function dateLabel(r) {
  const d = r.date;
  let s = `${pad(d.getMonth() + 1)}.${pad(d.getDate())}(${DOW[d.getDay()]})`;
  if (r.end) s += `~${pad(r.end.getMonth() + 1)}.${pad(r.end.getDate())}(${DOW[r.end.getDay()]})`;
  if (r.hasTime) s += ` ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return s;
}

// 메모에 붙이는 짧은 표시: (12.02)
export function dateTag(r) {
  return `(${pad(r.date.getMonth() + 1)}.${pad(r.date.getDate())})`;
}

// 그 줄에서 날짜 표현을 뺀 나머지 = 일정 제목
export function eventTitle(line, r) {
  const rest = (line.slice(0, r.index) + " " + line.slice(r.index + r.length))
    .replace(/\(\d{1,2}\.\d{1,2}\)/g, " ")
    .replace(/^\s*[-*•]\s+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(에는|에|까지|부터)\s+/, "");
  return rest || "일정";
}

// 구글 캘린더 '일정 만들기' 화면 주소 (내용이 채워져 열리고, 저장은 사용자가 누른다)
export function googleCalendarUrl(title, r, tz = "Asia/Seoul") {
  const d = r.date;
  const ymd = (x) => `${x.getFullYear()}${pad(x.getMonth() + 1)}${pad(x.getDate())}`;
  let dates;
  if (r.hasTime) {
    const e = new Date(d.getTime() + 60 * 60 * 1000);
    const hm = (x) => `T${pad(x.getHours())}${pad(x.getMinutes())}00`;
    dates = `${ymd(d)}${hm(d)}/${ymd(e)}${hm(e)}`;
  } else {
    const last = r.end || d;
    dates = `${ymd(d)}/${ymd(addDays(last, 1))}`;
  }
  const q = new URLSearchParams({ action: "TEMPLATE", text: title, dates, ctz: tz });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

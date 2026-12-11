// Mneme 똑똑한 줄 읽기 — 계산(calc.js)·날짜(dates.js) 말고도 한 줄에서 알아보는 것들.
// 단위 변환, 환율, 시간 계산, 나이, 연락처·주소·링크, 뽑기, 할 일, 태그, 메모 링크, @AI 줄.
// 순수 함수만 있다. 화면이 할 일은 act 객체로 돌려준다:
//   { type: "append", text }            줄 끝에 붙이기
//   { type: "insert", at, text }        줄 안 위치에 끼우기
//   { type: "replace", from, to, text } 줄 안 범위 바꾸기
//   { type: "open", url } / { type: "import", url } (가져와서 AI로) / { type: "copy", text } / { type: "memo", title } / { type: "ask" } / { type: "reroll" }

import { readAmount } from "./calc.js";

const fmt = (v, digits = 2) => {
  if (!Number.isFinite(v)) return "";
  const a = Math.abs(v);
  const d = a !== 0 && a < 1 ? 3 : digits;
  return v.toLocaleString("en-US", { maximumFractionDigits: d });
};
const NUM = String.raw`-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const num = (s) => parseFloat(String(s).replace(/,/g, ""));

// ======================= 단위 변환
// kind: 기준 단위로 바꾸는 배수. 온도는 따로
const UNITS = [
  // 길이(m)
  { k: "len", n: "mm", f: 0.001, w: ["mm", "밀리미터", "밀리"] },
  { k: "len", n: "cm", f: 0.01, w: ["cm", "센티미터", "센티", "센치"] },
  { k: "len", n: "m", f: 1, w: ["m", "미터"] },
  { k: "len", n: "km", f: 1000, w: ["km", "㎞", "킬로미터", "키로미터"] },
  { k: "len", n: "in", f: 0.0254, w: ["인치", "inch", "inches", "in"] },
  { k: "len", n: "ft", f: 0.3048, w: ["피트", "ft", "feet", "foot"] },
  { k: "len", n: "yd", f: 0.9144, w: ["야드", "yd", "yards"] },
  { k: "len", n: "mi", f: 1609.344, w: ["마일", "miles", "mile", "mi"] },
  // 넓이(㎡)
  { k: "area", n: "㎡", f: 1, w: ["㎡", "m²", "m2", "제곱미터", "평방미터"] },
  { k: "area", n: "평", f: 3.305785, w: ["평"] },
  { k: "area", n: "ft²", f: 0.09290304, w: ["ft²", "제곱피트", "sqft"] },
  { k: "area", n: "ha", f: 10000, w: ["헥타르", "ha"] },
  { k: "area", n: "에이커", f: 4046.8564, w: ["에이커", "acre", "acres"] },
  // 무게(kg)
  { k: "mass", n: "mg", f: 1e-6, w: ["mg", "밀리그램"] },
  { k: "mass", n: "g", f: 0.001, w: ["g", "그램"] },
  { k: "mass", n: "kg", f: 1, w: ["kg", "㎏", "킬로그램", "키로그램"] },
  { k: "mass", n: "톤", f: 1000, w: ["톤"] },
  { k: "mass", n: "lb", f: 0.45359237, w: ["lb", "lbs", "파운드"] },
  { k: "mass", n: "oz", f: 0.028349523, w: ["oz", "온스"] },
  { k: "mass", n: "근", f: 0.6, w: ["근"] },
  { k: "mass", n: "돈", f: 0.00375, w: ["돈"] },
  // 부피(L)
  { k: "vol", n: "ml", f: 0.001, w: ["ml", "mL", "㎖", "밀리리터", "cc"] },
  { k: "vol", n: "L", f: 1, w: ["L", "ℓ", "리터"] },
  { k: "vol", n: "gal", f: 3.785411784, w: ["gal", "갤런"] },
  // 속도(km/h)
  { k: "speed", n: "km/h", f: 1, w: ["km/h", "㎞/h", "kph", "킬로미터/시"] },
  { k: "speed", n: "mph", f: 1.609344, w: ["mph"] },
  { k: "speed", n: "노트", f: 1.852, w: ["노트", "knots", "knot", "kn"] },
  // 데이터(MB)
  { k: "data", n: "KB", f: 1 / 1024, w: ["KB", "kb"] },
  { k: "data", n: "MB", f: 1, w: ["MB", "mb"] },
  { k: "data", n: "GB", f: 1024, w: ["GB", "gb", "기가"] },
  { k: "data", n: "TB", f: 1024 * 1024, w: ["TB", "tb", "테라"] },
];
const DEFAULT_TO = { mm: "in", cm: "in", m: "ft", km: "mi", in: "cm", ft: "m", yd: "m", mi: "km", "㎡": "평", 평: "㎡", "ft²": "㎡", ha: "평", 에이커: "평",
  mg: "g", g: "oz", kg: "lb", 톤: "kg", lb: "kg", oz: "g", 근: "g", 돈: "g", ml: "L", L: "gal", gal: "L", "km/h": "mph", mph: "km/h", 노트: "km/h", KB: "MB", MB: "GB", GB: "MB", TB: "GB" };
const WORDS = UNITS.flatMap((u) => u.w.map((w) => [w, u])).sort((a, b) => b[0].length - a[0].length);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const UNIT_ALT = WORDS.map(([w]) => esc(w)).join("|");
// 단위 바로 뒤가 글자면 단위가 아니다 (예: "3m짜리"는 되고 "5mall"은 안 됨 → 한글은 허용)
const QTY_RE = new RegExp(`(${NUM})\\s*(${UNIT_ALT})(?![A-Za-z0-9²/])`, "g");
const unitOf = (w) => (WORDS.find(([x]) => x === w) || [])[1];
const TEMP_RE = /(?:(섭씨|화씨)\s*(-?\d+(?:\.\d+)?)\s*도|(-?\d+(?:\.\d+)?)\s*(°C|℃|°F|℉|도C|도F))/g;
const TO_TAIL = String.raw`\s*(?:은|는|=|→|->|to|in)?\s*(?:몇\s*)?`;

function convertUnit(value, from, to) {
  return (value * from.f) / to.f;
}
function unitHits(line) {
  const out = [];
  for (const m of line.matchAll(QTY_RE)) {
    const u = unitOf(m[2]);
    if (!u) continue;
    // 금액 단위(만, 원)가 앞에 붙은 숫자나, 날짜·시간처럼 보이는 m(분)은 거른다
    if (u.n === "m" && /^\s*\d/.test(line.slice(m.index + m[0].length))) continue;
    out.push({ index: m.index, length: m[0].length, value: num(m[1]), unit: u });
  }
  for (const m of line.matchAll(TEMP_RE)) {
    const c = m[1] ? m[1] === "섭씨" : /C$|℃/.test(m[4]);
    out.push({ index: m.index, length: m[0].length, value: parseFloat(m[2] ?? m[3]), temp: c ? "C" : "F" });
  }
  return out.sort((a, b) => a.index - b.index);
}
function unitResult(h, toName) {
  if (h.temp) {
    const toC = toName ? toName === "C" : h.temp === "F";
    const v = h.temp === "C" ? (toC ? h.value : h.value * 9 / 5 + 32) : (toC ? (h.value - 32) * 5 / 9 : h.value);
    return `${fmt(v, 1)}${toC ? "°C" : "°F"}`;
  }
  const to = UNITS.find((u) => u.n === (toName || DEFAULT_TO[h.unit.n]) && u.k === h.unit.k);
  if (!to || to === h.unit) return null;
  return `${fmt(convertUnit(h.value, h.unit, to))}${to.n}`;
}
// "30평은 몇 ㎡", "5km 마일로", "70°F 섭씨" → 줄 끝에서 바꿀 단위를 찾는다
function unitTarget(rest, h) {
  const r = rest.replace(/\s*(?:로|으로)?\s*(?:바꾸면|환산|변환|얼마|몇)?\s*\??\s*$/, "");
  const m = new RegExp(`^${TO_TAIL}(${UNIT_ALT}|섭씨|화씨|°C|℃|°F|℉)$`).exec(r);
  if (!m) return null;
  if (h.temp) return /섭씨|C|℃/.test(m[1]) ? "C" : "F";
  const u = unitOf(m[1]);
  return u && u.k === h.unit.k ? u.n : null;
}

// ======================= 환율
export const CURRENCIES = {
  USD: { label: "달러", words: ["미국\\s*달러", "달러", "불", "USD", "US\\$", "\\$"] },
  EUR: { label: "유로", words: ["유로", "EUR", "€"] },
  JPY: { label: "엔", words: ["엔화", "엔", "JPY", "¥", "円"] },
  CNY: { label: "위안", words: ["위안화", "위안", "CNY", "RMB", "元"] },
  GBP: { label: "파운드", words: ["영국\\s*파운드", "파운드화", "GBP", "£"] },
  THB: { label: "바트", words: ["바트", "THB"] },
  VND: { label: "동", words: ["베트남\\s*동", "VND"] },
  TWD: { label: "대만 달러", words: ["대만\\s*달러", "TWD"] },
  HKD: { label: "홍콩 달러", words: ["홍콩\\s*달러", "HKD"] },
  AUD: { label: "호주 달러", words: ["호주\\s*달러", "AUD"] },
  CAD: { label: "캐나다 달러", words: ["캐나다\\s*달러", "CAD"] },
  SGD: { label: "싱가포르 달러", words: ["싱가포르\\s*달러", "SGD"] },
  CHF: { label: "스위스 프랑", words: ["스위스\\s*프랑", "프랑", "CHF"] },
  PHP: { label: "필리핀 페소", words: ["필리핀\\s*페소", "페소", "PHP"] },
  KRW: { label: "원", words: ["원화", "한화", "원", "KRW", "₩"] },
};
const CUR_WORDS = Object.entries(CURRENCIES).flatMap(([c, x]) => x.words.map((w) => [w, c])).sort((a, b) => b[0].replace(/\\s\*|\\/g, "").length - a[0].replace(/\\s\*|\\/g, "").length);
const CUR_ALT = CUR_WORDS.map(([w]) => w).join("|");
const SYM = { "$": "USD", "US$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "₩": "KRW" };
function curOf(word) {
  const w = word.replace(/\s+/g, "");
  for (const [re, c] of CUR_WORDS) if (new RegExp(`^(?:${re})$`, "i").test(w)) return c;
  return null;
}
// 통화 뒤에 조사(은·는·로…)는 붙어도 되고, 다른 글자가 붙으면 통화가 아니다
const FX_SUFFIX = new RegExp(`(${NUM}(?:\\s*[천만억]+)*)\\s*(${CUR_ALT})(?!(?!(?:은|는|이|가|을|를|로|으로|면|이면|짜리|씩|정도|쯤|에))[가-힣A-Za-z])`, "gi");
const FX_PREFIX = /(US\$|\$|€|£|¥|₩)\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)/g;
function fxHits(line) {
  const out = [];
  for (const m of line.matchAll(FX_PREFIX)) out.push({ index: m.index, length: m[0].length, value: num(m[2]), cur: SYM[m[1]] });
  for (const m of line.matchAll(FX_SUFFIX)) {
    if (out.some((h) => m.index < h.index + h.length && m.index + m[0].length > h.index)) continue;
    const cur = curOf(m[2]);
    const a = readAmount(m[1].replace(/\s+/g, ""), 0);
    if (!cur || !a) continue;
    out.push({ index: m.index, length: m[0].length, value: a.value, cur });
  }
  return out.sort((a, b) => a.index - b.index);
}
export function convertMoney(value, from, to, rates) {
  if (!rates || !rates[from] || !rates[to]) return null;
  return (value / rates[from]) * rates[to];
}
function moneyText(v, cur) {
  if (cur === "KRW") return `${Math.round(v).toLocaleString("en-US")}원`;
  const d = cur === "JPY" || cur === "VND" ? 0 : 2;
  return `${v.toLocaleString("en-US", { maximumFractionDigits: d })} ${CURRENCIES[cur].label}`;
}
function fxTarget(rest) {
  const r = rest.replace(/\s*(?:로|으로)?\s*(?:바꾸면|환전|환산|하면|얼마|몇)*\s*\??\s*$/, "");
  const m = new RegExp(`^${TO_TAIL}(${CUR_ALT})$`, "i").exec(r);
  return m ? curOf(m[1]) : null;
}
const asksPrice = (rest) => /^\s*(?:은|는|이면|면)?\s*(?:한국\s*돈으로|원화로|우리\s*돈으로)?\s*(?:얼마|환산|환전)/.test(rest);

// ======================= 시간 계산 ("1시간 30분 + 45분", "시급 10030원 × 8시간")
const DUR_RE = /(\d+(?:\.\d+)?)\s*(시간|분|초)/y;
const SEC = { 시간: 3600, 분: 60, 초: 1 };
function durationCalc(text) {
  const s = text.trim();
  const toks = [];
  let i = 0, ops = 0, hasDur = false;
  while (i < s.length) {
    if (/\s/.test(s[i])) { i++; continue; }
    // "1시간 30분"처럼 이어진 시간은 하나로
    let sec = 0, j = i, got = false;
    for (;;) {
      DUR_RE.lastIndex = j;
      const m = DUR_RE.exec(s);
      if (!m) break;
      sec += parseFloat(m[1]) * SEC[m[2]];
      got = true;
      i = DUR_RE.lastIndex;
      j = i + /^\s*/.exec(s.slice(i))[0].length;
    }
    if (got) { toks.push({ t: "n", v: sec, dur: true }); hasDur = true; continue; }
    if (/\d/.test(s[i])) {
      const a = readAmount(s, i);
      if (!a) return null;
      toks.push({ t: "n", v: a.value, money: a.money });
      i = a.end;
      continue;
    }
    const op = { "+": "+", "-": "-", "−": "-", "×": "*", "*": "*", x: "*", X: "*", "÷": "/", "/": "/" }[s[i]];
    if (!op) return null;
    toks.push({ t: "op", v: op });
    ops++;
    i++;
  }
  if (!hasDur || !ops) return null;
  let p = 0;
  const fail = () => { throw new Error("x"); };
  const factor = () => { const t = toks[p]; if (!t || t.t !== "n") fail(); p++; return { v: t.v, dur: Boolean(t.dur), money: Boolean(t.money) }; };
  const term = () => {
    let r = factor();
    while (toks[p] && toks[p].t === "op" && (toks[p].v === "*" || toks[p].v === "/")) {
      const op = toks[p++].v, b = factor();
      if (op === "*") {
        if (r.dur && b.dur) fail();
        // 시간 × 돈(시급) → 돈
        if ((r.dur && b.money) || (b.dur && r.money)) r = { v: ((r.dur ? r.v : b.v) / 3600) * (r.dur ? b.v : r.v), dur: false, money: true };
        else r = { v: r.v * b.v, dur: r.dur || b.dur, money: r.money || b.money };
      } else {
        if (b.v === 0 || b.dur || b.money) fail();
        r = { v: r.v / b.v, dur: r.dur, money: r.money };
      }
    }
    return r;
  };
  try {
    let r = term();
    while (toks[p] && toks[p].t === "op") {
      const op = toks[p++].v, b = term();
      if (r.dur !== b.dur || r.money !== b.money) fail();
      r = { v: op === "+" ? r.v + b.v : r.v - b.v, dur: r.dur, money: r.money };
    }
    if (p !== toks.length) return null;
    if (r.money) return `${Math.round(r.v).toLocaleString("en-US")}원`;
    if (!r.dur) return null;
    const neg = r.v < 0, t = Math.round(Math.abs(r.v));
    const h = Math.floor(t / 3600), mi = Math.floor((t % 3600) / 60), se = t % 60;
    const parts = [h ? `${h}시간` : "", mi ? `${mi}분` : "", se ? `${se}초` : ""].filter(Boolean);
    return (neg ? "-" : "") + (parts.join(" ") || "0분");
  } catch { return null; }
}

// ======================= 나이·띠
const ZODIAC_LIST = ["쥐", "소", "호랑이", "토끼", "용", "뱀", "말", "양", "원숭이", "닭", "개", "돼지"];
export function ageText(year, month, day, now) {
  const y = now.getFullYear();
  const yearAge = y - year;
  const zodiac = ZODIAC_LIST[(((year - 4) % 12) + 12) % 12] + "띠";
  if (month) {
    const had = now.getMonth() + 1 > month || (now.getMonth() + 1 === month && now.getDate() >= day);
    return `만 ${yearAge - (had ? 0 : 1)}세 · ${zodiac}`;
  }
  return `만 ${yearAge - 1}~${yearAge}세 · ${zodiac}`;
}
function ageHit(line, now) {
  let m = /((?:19|20)\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?\s*생/.exec(line);
  if (m) return { index: m.index, length: m[0].length, text: ageText(+m[1], +m[2], +m[3], now) };
  m = /(?<!\d)((?:19|20)\d{2}|\d{2})\s*년\s*생/.exec(line);
  if (!m) return null;
  let y = +m[1];
  if (y < 100) y += y <= now.getFullYear() % 100 ? 2000 : 1900;
  if (y > now.getFullYear()) return null;
  return { index: m.index, length: m[0].length, text: ageText(y, 0, 0, now) };
}

// ======================= 연락처·주소·링크·계좌
const PHONE_RE = /(?<![\d-])(?:01[016789]-?\d{3,4}-?\d{4}|0(?:2|[3-6][1-5]|70|80)-?\d{3,4}-?\d{4}|1[5-9]\d{2}-?\d{4})(?![\d-])/g;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>()"']+[^\s<>()"'.,!?]/g;
const ADDR_RE = /(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|충청[남북]도|전북|전남|전라[남북]도|경북|경남|경상[남북]도|제주)[가-힣]*(?:\s+[가-힣0-9]+(?:시|군|구|읍|면|동|리))*\s+[가-힣0-9]+(?:로|길)\s*\d+(?:-\d+)?(?:\s*번?길\s*\d+)?/g;
const BANKS = "국민|KB|신한|우리|하나|농협|NH|기업|IBK|카카오뱅크|카뱅|토스뱅크|토스|케이뱅크|SC제일|씨티|새마을|우체국|수협|부산|대구|경남|광주|전북|제주|신협";
const ACCOUNT_RE = new RegExp(`(?:${BANKS})(?:은행)?\\s*[:：]?\\s*(\\d{2,6}(?:-\\d{2,8}){1,3}|\\d{10,14})`, "g");

export function mapUrl(q, app = "naver") {
  const e = encodeURIComponent(q);
  if (app === "kakao") return `https://map.kakao.com/link/search/${e}`;
  if (app === "google") return `https://www.google.com/maps/search/?api=1&query=${e}`;
  return `https://map.naver.com/p/search/${e}`;
}

// ======================= 뽑기
function randomAsk(line) {
  let m;
  if ((m = /주사위(?:\s*(\d+)\s*개)?/.exec(line))) return { key: m[0], n: 6, count: Math.min(+(m[1] || 1), 10), label: (v) => v.map((x) => x + 1).join(", ") };
  if ((m = /동전(?:\s*던지기)?/.exec(line))) return { key: m[0], n: 2, count: 1, label: (v) => (v[0] ? "뒷면" : "앞면") };
  if ((m = /(\d+)\s*(?:~|부터|-)\s*(\d+)\s*(?:까지)?\s*(?:중(?:에)?|사이)?\s*(?:에서)?\s*(?:랜덤|무작위|아무\s*숫자|숫자\s*하나|뽑기)/.exec(line)) || (m = /(?:랜덤|무작위)\s*(\d+)\s*(?:~|부터|-)\s*(\d+)/.exec(line))) {
    const a = Math.min(+m[1], +m[2]), b = Math.max(+m[1], +m[2]);
    if (b - a > 1e9) return null;
    return { key: m[0], n: b - a + 1, count: 1, label: (v) => String(a + v[0]) };
  }
  m = /^(?:\s*[-*]\s*)?(?:뽑기|고르기|랜덤|사다리|룰렛|추첨)\s*[:：]\s*(.+)$/.exec(line) || /^(?:\s*[-*]\s*)?(?:.*?[:：]\s*)?(.+?)\s*중(?:에(?:서)?)?\s*(?:하나|뭐|뭘|랜덤|골라|고르기|아무거나)/.exec(line);
  if (m) {
    const items = m[1].split(/\s*(?:,|，|\/|·|\bvs\b|\s또는\s|\s아니면\s)\s*/i).map((x) => x.trim()).filter(Boolean);
    if (items.length >= 2 && items.length <= 50) return { key: items.join("|"), n: items.length, count: 1, label: (v) => items[v[0]] };
  }
  return null;
}

// ======================= / 빠른 입력
const DOWS = "일월화수목금토";
const p2 = (n) => String(n).padStart(2, "0");
const ymdDow = (d) => `${d.getFullYear()}.${p2(d.getMonth() + 1)}.${p2(d.getDate())}(${DOWS[d.getDay()]})`;
export const SLASH = [
  { key: "오늘", desc: "오늘 날짜", make: (now) => ymdDow(now) },
  { key: "지금", desc: "지금 시각", make: (now) => `${ymdDow(now)} ${p2(now.getHours())}:${p2(now.getMinutes())}` },
  { key: "시간", desc: "지금 시각만", make: (now) => `${p2(now.getHours())}:${p2(now.getMinutes())}` },
  { key: "내일", desc: "내일 날짜", make: (now) => ymdDow(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)) },
  { key: "할일", desc: "할 일 칸", make: () => "- [ ] " },
  { key: "목록", desc: "글머리표", make: () => "- " },
  { key: "구분선", desc: "구분선", make: () => "———" },
  { key: "표", desc: "표 틀", make: () => "| 항목 | 내용 |\n| --- | --- |\n|  |  |" },
  { key: "가계부", desc: "가계부 틀", make: (now) => `${now.getMonth() + 1}월 가계부\n수입 = 0\n월세 0\n식비 0\n교통 0\n합계\n남는 돈 = 수입 - 합계` },
  { key: "회의", desc: "회의 메모 틀", make: (now) => `회의 ${ymdDow(now)}\n참석: \n안건: \n결정: \n- [ ] ` },
  { key: "장보기", desc: "장보기 목록 틀", make: () => "장보기\n- [ ] \n- [ ] \n- [ ] " },
];
export function slashMatches(prefix) {
  return SLASH.filter((c) => c.key.startsWith(prefix));
}

// ======================= @AI
// mode: add = @줄 자리에 답을 넣는다, edit = 메모 전체를 고친 글로 바꿔 보여 준다
// hint: @명령만 쓰고 내용을 비워 둔 동안 줄 끝에 보이는 안내
export const AI_PRESETS = [
  { key: "요약", desc: "핵심 요약", mode: "add", ask: "위 메모를 핵심만 요약해 줘. {arg}", arg: "" },
  { key: "할일", desc: "할 일 뽑기", mode: "add", ask: "위 메모에서 해야 할 일만 뽑아 줘. {arg}", arg: "" },
  { key: "일정", desc: "일정 뽑기", mode: "add", ask: "위 메모에서 날짜나 시간이 있는 일정을 모두 뽑아 줘. {arg}", arg: "" },
  { key: "맞춤법", desc: "맞춤법 고치기", mode: "edit", ask: "위 메모의 맞춤법과 띄어쓰기만 고친 전체 글을 써 줘." },
  { key: "번역", desc: "번역하기", mode: "edit", ask: "위 메모 전체를 {arg}로 번역한 글을 써 줘.", arg: "영어", hint: "어느 말로? (비우면 영어)" },
  { key: "다듬기", desc: "읽기 좋게 다듬기", mode: "edit", ask: "위 메모를 뜻은 그대로 두고 읽기 좋게 다듬은 전체 글을 써 줘. {arg}", arg: "", hint: "어떻게? (비워도 돼요)" },
  { key: "이어쓰기", desc: "이어서 쓰기", mode: "add", ask: "위 메모의 마지막 부분에서 자연스럽게 이어지는 글을 써 줘. {arg}", arg: "" },
  { key: "제목", desc: "제목 짓기", mode: "add", ask: "위 메모에 어울리는 제목 후보를 지어 줘." },
  { key: "표", desc: "표로 만들기", mode: "add", ask: "위 메모의 내용을 표로 정리해 줘. {arg}", arg: "" },
  { key: "아이디어", desc: "아이디어 더하기", mode: "add", ask: "{arg}와 관련된 새 아이디어를 내 줘.", arg: "위 메모", hint: "무엇에 대해? (비우면 이 메모)" },
  { key: "메일", desc: "메일·문자 초안", mode: "add", ask: "위 메모 내용으로 보낼 메일(또는 문자) 초안을 써 줘. {arg}", arg: "", hint: "누구에게, 무슨 내용? (카톡·문자면 짧게)" },
  { key: "답장", desc: "받은 메시지에 답장", mode: "add", ask: "위 메모에 있는 받은 메시지에 보낼 답장을 써 줘. {arg}", arg: "", hint: "어떤 답? (비워도 돼요)" },
  { key: "설명", desc: "설명·사전 찾기", mode: "add", ask: "설명할 것: {arg}", arg: "위 메모의 내용", hint: "무엇을? (낱말이면 사전처럼)" },
  { key: "사전", desc: "사전 찾기", mode: "add", ask: "표제어: {arg}", arg: "위 메모에서 가장 중요한 낱말 하나", hint: "어떤 낱말? (영어도 돼요)" },
  { key: "비교", desc: "비교표", mode: "add", ask: "{arg}를 비교해 줘.", arg: "위 메모에 나온 선택지들", hint: "무엇과 무엇? (비우면 메모 속 선택지)" },
  { key: "장단점", desc: "장단점 따져 보기", mode: "add", ask: "{arg}의 장단점을 따져 줘.", arg: "위 메모의 계획", hint: "무엇의? (비우면 이 메모)" },
  { key: "퀴즈", desc: "외우기 문제", mode: "add", ask: "위 메모로 복습 문제를 내 줘. {arg}", arg: "" },
  { key: "태그", desc: "태그 달기", mode: "add", ask: "위 메모에 어울리는 태그를 달아 줘." },
  { key: "계산", desc: "말로 하는 계산", mode: "add", ask: "다음을 계산해 줘: {arg}", arg: "위 메모의 숫자들", hint: "무엇을? (비우면 메모 숫자)" },  { key: "한줄", desc: "한 줄 요약", mode: "add", ask: "위 메모를 한 문장으로 줄여 줘." },
  { key: "쉽게", desc: "쉬운 말로 풀기", mode: "add", ask: "{arg}을(를) 아주 쉬운 말로 풀어 줘.", arg: "위 메모의 내용", hint: "무엇을? (비우면 이 메모)" },
  { key: "키워드", desc: "핵심 낱말 뽑기", mode: "add", ask: "위 메모의 핵심 키워드를 뽑아 줘." },
  { key: "체크리스트", desc: "빠뜨림 없는 점검표", mode: "add", ask: "{arg} 체크리스트를 만들어 줘.", arg: "위 메모에 맞는", hint: "무엇의? 예: 제주 여행 준비물" },
  { key: "계획", desc: "단계·날짜로 계획 짜기", mode: "add", ask: "{arg}을(를) 이룰 단계별 계획을 짜 줘.", arg: "위 메모의 목표", hint: "무슨 목표? 언제까지?" },
  { key: "회의록", desc: "회의 메모 → 회의록", mode: "edit", ask: "위 메모를 회의록 꼴로 바꾼 전체 글을 써 줘. {arg}", arg: "" },
  { key: "일기", desc: "메모로 일기 쓰기", mode: "add", ask: "위 메모로 오늘 일기를 써 줘. {arg}", arg: "" },
  { key: "블로그", desc: "블로그 글 초안", mode: "add", ask: "위 메모로 블로그 글 초안을 써 줘. {arg}", arg: "", hint: "누가 읽을 글? (비워도 돼요)" },
  { key: "SNS", desc: "SNS 글·해시태그", mode: "add", ask: "위 메모로 SNS에 올릴 글을 써 줘. {arg}", arg: "" },
  { key: "발표", desc: "발표 슬라이드·대본", mode: "add", ask: "위 메모로 발표 슬라이드 구성과 대본을 짜 줘. {arg}", arg: "", hint: "몇 분 발표? (비워도 돼요)" },
  { key: "개요", desc: "글 목차 짜기", mode: "add", ask: "{arg}에 대한 글의 개요(목차)를 짜 줘.", arg: "위 메모", hint: "무슨 글? (비우면 이 메모)" },
  { key: "암기", desc: "암기 카드", mode: "add", ask: "위 메모로 암기 카드를 만들어 줘. {arg}", arg: "" },
  { key: "반론", desc: "허점·반대 의견", mode: "add", ask: "{arg}에 대한 반론과 보완책을 짚어 줘.", arg: "위 메모의 생각", hint: "무엇에? (비우면 이 메모)" },
  { key: "결정", desc: "골라 주기", mode: "add", ask: "{arg} 가운데 무엇이 나을지 골라 줘.", arg: "위 메모의 선택지", hint: "무엇과 무엇? (비우면 메모 속 선택지)" },
  { key: "이름", desc: "이름 짓기", mode: "add", ask: "{arg}의 이름 후보를 지어 줘.", arg: "위 메모의 대상", hint: "무엇의 이름?" },
  { key: "말투", desc: "말투 바꾸기", mode: "edit", ask: "위 메모를 뜻은 그대로 두고 {arg}(으)로 바꾼 전체 글을 써 줘.", arg: "정중한 존댓말", hint: "어떤 말투? 예: 반말, 격식체 (비우면 존댓말)" },
  { key: "줄이기", desc: "절반으로 줄이기", mode: "edit", ask: "위 메모를 중요한 내용만 남기고 절반 길이로 줄인 전체 글을 써 줘." },
  { key: "영작", desc: "자연스러운 영어로", mode: "add", ask: "다음을 자연스러운 영어로 옮겨 줘: {arg}", arg: "위 메모의 마지막 문장", hint: "무엇을? (비우면 메모 마지막 문장)" },
  { key: "예문", desc: "낱말 예문", mode: "add", ask: "{arg}의 예문을 보여 줘.", arg: "위 메모에서 가장 중요한 낱말", hint: "어떤 낱말?" },
  { key: "유의어", desc: "비슷한말·반대말", mode: "add", ask: "{arg}의 비슷한말과 반대말을 알려 줘.", arg: "위 메모에서 가장 중요한 낱말", hint: "어떤 낱말?" },
  { key: "어원", desc: "낱말의 뿌리", mode: "add", ask: "{arg}의 어원을 알려 줘.", arg: "위 메모에서 가장 중요한 낱말", hint: "어떤 낱말?" },
  { key: "한자", desc: "한자 풀이", mode: "add", ask: "{arg}의 한자를 풀어 줘.", arg: "위 메모에서 가장 중요한 한자어", hint: "어떤 낱말?" },
  { key: "레시피", desc: "요리법", mode: "add", ask: "{arg} 레시피를 알려 줘.", arg: "위 메모의 재료로 만들 수 있는 요리", hint: "무슨 요리? (비우면 메모 속 재료로)" },
  { key: "가계부", desc: "쓴 돈 정리·합계", mode: "add", ask: "위 메모에서 돈 쓴 내역을 가계부로 정리해 줘." },
  { key: "코드", desc: "코드 쓰기·설명", mode: "add", ask: "{arg}", arg: "위 메모의 코드를 설명해 줘", hint: "무엇을 하는 코드?" },
  { key: "도움", desc: "@명령 모두 보기", mode: "local" },
];
// '@도움': AI 없이 명령 목록을 그 자리에 적는다 (줄마다 '- @'로 시작해서 다시 명령으로 읽히지 않는다)
export function aiHelpText() {
  return [
    "Mneme @명령 (메모에서 '@명령 덧붙일 말' 쓰고 엔터)",
    ...AI_PRESETS.filter((p) => p.mode !== "local").map((p) => `- @${p.key} · ${p.desc}${p.mode === "edit" ? " (메모 전체를 고침)" : ""}`),
    "- @아무 질문 · 질문의 종류(뜻·방법·추천·비교·이유…)에 맞춰 답해요",
  ].join("\n");
}
// '@할'처럼 명령을 덜 쓴 줄 → 이어질 명령(@할일). 엔터를 치면 보내지 않고 명령을 채운다
export function aiCompletion(line) {
  const m = /^\s*@([가-힣A-Za-z]+)$/.exec(line);
  const w = m ? m[1].toLowerCase() : "";
  if (!m || AI_PRESETS.some((x) => x.key.toLowerCase() === w)) return null;
  return AI_PRESETS.find((x) => x.key.toLowerCase().startsWith(w)) || null;
}
export function parseAiLine(line) {
  const m = /^\s*@\s*(.*)$/.exec(line);
  if (!m) return null;
  const body = m[1].trim();
  const low = body.toLowerCase(); // 'sns'도 '@SNS'로
  const p = AI_PRESETS.find((x) => { const k = x.key.toLowerCase(); return low === k || low.startsWith(k + " ") || low.startsWith(k + ":"); });
  if (p) {
    const arg = body.slice(p.key.length).replace(/^[\s:：]+/, "").trim();
    return { preset: p, arg, text: body };
  }
  return { preset: null, arg: body, text: body };
}

// ======================= 한 줄 읽기
// 기존 결과가 붙은 줄("… ≈ 99.17㎡", "… = 2시간 15분")을 알아본다
function splitShown(line) {
  const m = /^(.*\S)\s+([=≈→])\s+([^=≈→]+?)\s*$/.exec(line);
  return m ? { body: m[1], shown: m[3], at: m.index + m[1].length } : { body: line, shown: null };
}
function result(line, body, shown, text, sym, apply = true) {
  // 아직 안 붙였으면 회색 + [적용], 붙였는데 다르면 [다시 계산], 같으면 조용히
  if (shown == null) return { ghost: `${sym} ${text}`, chips: apply ? [{ label: `${sym} ${text} 적용`, primary: true, act: { type: "append", text: ` ${sym} ${text}` } }] : [] };
  if (shown === text) return { ghost: null, chips: [] };
  const from = line.lastIndexOf(shown);
  return { ghost: `→ ${sym} ${text}`, warn: true, marks: [[from, line.length, "stale"]], chips: [{ label: `다시 계산 → ${text}`, primary: true, act: { type: "replace", from, to: line.length, text } }] };
}

// line: 한 줄, ctx: { now, rates, ratesDate, mapApp, pick(key, n, count) }
// 돌려주는 것: { marks, ghost, warn, chips, claims, ai }
export function detectLine(line, ctx) {
  const out = { marks: [], ghost: null, warn: false, chips: [], claims: [], ai: null };
  if (!line.trim()) return out;
  // AI가 ?질문 아래에 단 답('> ...'): 옅게 칠해 내 글과 구분만 한다
  if (/^\s*>/.test(line)) { out.marks.push([line.search(/\S/), line.length, "ans"]); return out; }
  const ai = parseAiLine(line);
  if (ai) {
    out.ai = ai;
    out.marks.push([line.indexOf("@"), line.length, "ai"]);
    out.claims.push([0, line.length]);
    const done = aiCompletion(line);
    if (done) out.ghost = `↵ @${done.key} · ${done.desc}`;
    else if (ai.preset && ai.preset.mode === "local") out.ghost = `↵ ${ai.preset.desc}`;
    else if (ai.preset && !ai.arg && ai.preset.hint) out.ghost = ai.preset.hint;
    else if (ai.text) out.ghost = ctx.aiReady === false ? "AI 키를 넣으면 보낼 수 있어요" : "↵ AI에게 보내기";
    return out;
  }
  const now = ctx.now || new Date();
  const add = (r) => {
    if (!r) return;
    if (r.ghost && !out.ghost) { out.ghost = r.ghost; out.warn = Boolean(r.warn); }
    if (r.marks) out.marks.push(...r.marks);
    out.chips.push(...(r.chips || []));
  };

  // 할 일 체크
  const ck = /^(\s*(?:[-*]\s+)?)\[( |x|X)\]/.exec(line);
  if (ck) {
    const at = ck[1].length + 1, done = ck[2] !== " ";
    if (done) out.marks.push([ck[0].length, line.length, "done"]);
    out.chips.push({ label: done ? "완료 취소" : "완료 ✓", primary: !done, act: { type: "replace", from: at, to: at + 1, text: done ? " " : "x" } });
  }

  const { body, shown } = splitShown(line);

  // 시간 계산
  const plainBody = body.replace(/^\s*[-*]\s+/, "").replace(/^[가-힣A-Za-z_ ]+?[:：]\s*/, "");
  const dur = durationCalc(plainBody) || durationCalc(plainBody.replace(/^[가-힣A-Za-z_][가-힣A-Za-z_ ]*?\s+(?=\d)/, ""));
  if (dur) { add(result(line, body, shown, dur, "=")); out.claims.push([0, body.length]); }

  // 나이
  const age = ageHit(body, now);
  if (age) { add({ ghost: `→ ${age.text}` }); out.claims.push([age.index, age.index + age.length]); }

  // 단위
  for (const h of unitHits(body)) {
    const rest = body.slice(h.index + h.length);
    const target = unitTarget(rest, h);
    const res = unitResult(h, target);
    if (!res) continue;
    out.claims.push([h.index, h.index + h.length]);
    if (target) add(result(line, body, shown, res, "≈"));
    else if (!shown) out.chips.push({ label: `${line.slice(h.index, h.index + h.length).trim()} ≈ ${res}`, act: { type: "insert", at: h.index + h.length, text: `(${res})` } });
  }

  // 환율
  for (const h of fxHits(body)) {
    const rest = body.slice(h.index + h.length);
    let target = fxTarget(rest);
    const explicit = Boolean(target) || (h.cur !== "KRW" && asksPrice(rest));
    if (!target) target = h.cur === "KRW" ? null : "KRW";
    if (!target || target === h.cur) continue;
    out.claims.push([h.index, h.index + h.length]);
    const v = convertMoney(h.value, h.cur, target, ctx.rates);
    if (v == null) { if (explicit || h.cur !== "KRW") out.needRates = true; continue; }
    const res = moneyText(v, target);
    if (explicit) add(result(line, body, shown, res, "≈"));
    else if (!shown) out.chips.push({ label: `${line.slice(h.index, h.index + h.length).trim()} ≈ ${res}${ctx.ratesDate ? ` (${ctx.ratesDate} 환율)` : ""}`, act: { type: "insert", at: h.index + h.length, text: `(≈${res})` } });
  }

  // 뽑기
  const rnd = randomAsk(body);
  if (rnd && ctx.pick) {
    const v = ctx.pick(rnd.key, rnd.n, rnd.count);
    const label = rnd.label(v);
    if (shown == null) out.ghost = out.ghost || `→ 🎲 ${label}`;
    out.chips.push({ label: "🎲 다시 뽑기", act: { type: "reroll", key: rnd.key } });
    if (shown == null) out.chips.push({ label: `🎲 ${label} 적용`, act: { type: "append", text: ` → ${label}` } });
  }

  // 연락처·주소·링크·계좌
  for (const m of line.matchAll(URL_RE)) {
    const url = /^www\./.test(m[0]) ? "https://" + m[0] : m[0];
    out.marks.push([m.index, m.index + m[0].length, "link"]);
    out.claims.push([m.index, m.index + m[0].length]);
    let host = url;
    try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* 그대로 */ }
    out.chips.push({ label: `열기 · ${host}`, act: { type: "open", url } });
    if (/^https?:/i.test(url)) out.chips.push({ label: "AI로 요약·정리", act: { type: "import", url } });
  }
  for (const m of line.matchAll(EMAIL_RE)) {
    out.marks.push([m.index, m.index + m[0].length, "link"]);
    out.claims.push([m.index, m.index + m[0].length]);
    out.chips.push({ label: `메일 쓰기 · ${m[0]}`, act: { type: "open", url: `mailto:${m[0]}` } });
  }
  for (const m of line.matchAll(PHONE_RE)) {
    if (out.claims.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue;
    const n = m[0].replace(/-/g, "");
    out.marks.push([m.index, m.index + m[0].length, "link"]);
    out.claims.push([m.index, m.index + m[0].length]);
    out.chips.push({ label: `전화 · ${m[0]}`, act: { type: "open", url: `tel:${n}` } }, { label: "문자", act: { type: "open", url: `sms:${n}` } });
  }
  for (const m of line.matchAll(ACCOUNT_RE)) {
    out.marks.push([m.index, m.index + m[0].length, "link"]);
    out.claims.push([m.index, m.index + m[0].length]);
    out.chips.push({ label: `계좌 복사 · ${m[1]}`, act: { type: "copy", text: m[1] } });
  }
  for (const m of line.matchAll(ADDR_RE)) {
    out.marks.push([m.index, m.index + m[0].length, "link"]);
    out.claims.push([m.index, m.index + m[0].length]);
    out.chips.push({ label: "지도에서 보기", act: { type: "open", url: mapUrl(m[0], ctx.mapApp) } });
  }

  // 태그, 메모 링크
  for (const m of line.matchAll(/(^|\s)(#[가-힣A-Za-z][가-힣A-Za-z0-9_]*)/g)) {
    const a = m.index + m[1].length;
    out.marks.push([a, a + m[2].length, "tag"]);
  }
  for (const m of line.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
    out.marks.push([m.index, m.index + m[0].length, "mlink"]);
    out.chips.push({ label: `열기 · ${m[1]}`, act: { type: "memo", title: m[1].trim() } });
  }
  return out;
}

// 메모 전체의 태그 (#태그)
export function tagsOf(body) {
  const out = new Set();
  for (const m of String(body || "").matchAll(/(^|\s)#([가-힣A-Za-z][가-힣A-Za-z0-9_]*)/g)) out.add(m[2]);
  return [...out];
}
// 할 일 진행: [완료, 전체]
export function todoCount(body) {
  let done = 0, all = 0;
  for (const m of String(body || "").matchAll(/^\s*(?:[-*]\s+)?\[( |x|X)\]/gm)) { all++; if (m[1] !== " ") done++; }
  return [done, all];
}
// 엔터를 쳤을 때 다음 줄에 이어 붙일 머리 ("- [ ] ", "- ", "2. ")
export function continueList(line) {
  let m = /^(\s*)([-*])\s+\[[ xX]\]\s?(.*)$/.exec(line);
  if (m) return m[3].trim() ? `${m[1]}${m[2]} [ ] ` : "";
  m = /^(\s*)\[[ xX]\]\s?(.*)$/.exec(line);
  if (m) return m[2].trim() ? `${m[1]}[ ] ` : "";
  m = /^(\s*)([-*•])\s(.*)$/.exec(line);
  if (m) return m[3].trim() ? `${m[1]}${m[2]} ` : "";
  m = /^(\s*)(\d+)([.)])\s(.*)$/.exec(line);
  if (m) return m[4].trim() ? `${m[1]}${+m[2] + 1}${m[3]} ` : "";
  return null;
}

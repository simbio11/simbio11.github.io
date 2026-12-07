// Mneme 계산 엔진 — 메모의 각 줄을 읽어 회색으로 보여 줄 계산 결과를 만든다.
// 순수 함수만 있다(브라우저와 Node 시험에서 같이 쓴다).
//
// 규칙
// - 만·억·천·원이 들어가면 결과는 원 단위 정수(반올림) + 쉼표, 아니면 소수 둘째 자리까지
// - "월세 65만", "고정지출 = 월세 + 통신비" 는 변수
// - 금액 줄: 끝이 금액이면 앞 글은 이름표 ("삼겹살, 밥 등 5만", "식비: 3만", "환불 -2만", "술 7만 (현금)", "5만 택시")
// - 집계 줄 (엑셀처럼): 합계·평균·최대·최소·개수·중간값은 바로 위 금액 줄 묶음(빈 줄까지),
//   소계는 직전 소계 아래부터, 총계·누계·"전체 ○○"는 메모 전체. 식 안에서도 쓴다 ("합계 / 4")
// - 함수: 합(…) 평균(…) 최대(…) 최소(…) 개수(…) 중간값(…) 반올림(x, 자리) 올림 내림 절댓값 제곱근 제곱, ^ 거듭제곱, √
// - 말로 쓴 계산: 할인·인상·부가세·n빵, "A는 B의 몇 %", "A에서 B로 몇 %", "천원 단위 반올림", 대출·할부·예금·적금
// - 날짜(2026.12.02, 12/24), 전화번호, 범위(3-4명), 줄 앞 "- "는 계산하지 않는다
// - 이미 "= 값"이 붙은 줄은 값이 맞으면 조용히, 틀리면 [다시 계산]

const BIG = { 만: 1e4, 억: 1e8, 조: 1e12 };
const SMALL = { 십: 10, 백: 100, 천: 1000 };
const OPS = { "+": "+", "-": "-", "−": "-", "*": "*", "×": "*", "/": "/", "÷": "/", "^": "^" };

export function formatResult(value, money) {
  if (!Number.isFinite(value)) return null;
  if (money) return `${Math.round(value).toLocaleString("en-US")}원`;
  const r = Math.round(value * 100) / 100;
  return r.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

// 계산하면 안 되는 부분을 같은 길이의 공백으로 바꾼다 (위치가 그대로 남게)
const MASKS = [
  /0\d{1,2}-\d{3,4}-\d{4}/g, // 전화번호
  /\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}\.?/g, // 2026.12.02
  /(?<![\d.])(?:1[0-2]|0?[1-9])\/(?:3[01]|[12]\d|0?[1-9])(?![\d.\/])/g, // 12/24 (띄어 쓰지 않은 월/일)
  /(?<![\d.])\d+(?:\.\d+)?-\d+(?:\.\d+)?(?=[가-힣])/g, // 3-4명 같은 범위
];
export function maskLine(line, ranges = []) {
  const chars = [...line];
  const blank = (a, b) => { for (let i = a; i < b && i < chars.length; i++) chars[i] = " "; };
  // 주의: 위치는 UTF-16 기준. 한글은 한 글자 = 1이라 그대로 쓸 수 있다
  for (const [a, b] of ranges) blank(a, b);
  for (const re of MASKS) for (const m of line.matchAll(re)) blank(m.index, m.index + m[0].length);
  return chars.join("");
}

const isWordChar = (ch) => ch != null && /[가-힣A-Za-z0-9_]/.test(ch);

function readChunk(s, i) {
  const m = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|^\.\d+/.exec(s.slice(i));
  if (!m) return null;
  const n = parseFloat(m[0].replace(/,/g, ""));
  let k = i + m[0].length, small = 1, big = 1, units = 0;
  while (k < s.length && (s[k] in SMALL || s[k] in BIG)) {
    if (s[k] in SMALL) small *= SMALL[s[k]];
    else big *= BIG[s[k]];
    units++;
    k++;
  }
  return { value: n * small * big, end: k, units, big };
}

// "1억 2천만", "3만 5천", "12000원", "5만 원" 을 한 금액으로 읽는다
export function readAmount(s, i = 0) {
  const first = readChunk(s, i);
  if (!first) return null;
  let value = first.value, end = first.end, money = first.units > 0, lastBig = first.big;
  while (lastBig > 1) {
    const sp = /^\s*/.exec(s.slice(end))[0].length;
    const next = readChunk(s, end + sp);
    if (!next || !next.units || next.value >= lastBig) break;
    value += next.value;
    end = next.end;
    lastBig = next.big > 1 ? next.big : 1;
  }
  const won = /^\s?원/.exec(s.slice(end));
  if (won) { money = true; end += won[0].length; }
  return { value, money, end };
}
// 앞에 +/- 가 붙을 수 있는 금액 ("-2만", "+ 5천원")
function readSigned(s) {
  const sg = /^([+\-−])\s*/.exec(s);
  const a = readAmount(s, sg ? sg[0].length : 0);
  if (!a) return null;
  return { value: sg && sg[1] !== "+" ? -a.value : a.value, money: a.money, end: a.end };
}

// 숫자 뒤에 붙는 세는 말: "3개 x 1500원", "2박 × 12만"
const COUNTERS = ["인분", "개월", "켤레", "그릇", "송이", "포기", "세트", "시간", "개", "명", "장", "병", "잔", "권", "벌", "마리", "대", "박", "회", "번", "건", "봉", "팩", "통", "캔", "판", "알", "주", "달", "일", "분", "초", "인", "ea", "pcs"];

// 함수 이름 → 할 일
const FN_NAMES = {
  합: "sum", 합계: "sum", sum: "sum",
  평균: "avg", avg: "avg", average: "avg",
  최대: "max", 최댓값: "max", max: "max",
  최소: "min", 최솟값: "min", min: "min",
  개수: "count", count: "count",
  중간값: "median", 중앙값: "median", median: "median",
  반올림: "round", round: "round",
  올림: "roundup", roundup: "roundup", ceil: "roundup",
  내림: "rounddown", 버림: "rounddown", 절사: "rounddown", rounddown: "rounddown", floor: "rounddown",
  절댓값: "abs", abs: "abs",
  제곱근: "sqrt", 루트: "sqrt", sqrt: "sqrt",
  제곱: "pow", pow: "pow", power: "pow",
};
const FN_LIST = Object.keys(FN_NAMES).sort((a, b) => b.length - a.length);

function tokenize(s, vars) {
  const toks = [];
  const names = Object.keys(vars).sort((a, b) => b.length - a.length);
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    // 함수: 이름 바로 뒤에 ( 가 오면
    if (!isWordChar(s[i - 1])) {
      const fn = FN_LIST.find((n) => s.slice(i, i + n.length).toLowerCase() === n && /^\s*\(/.test(s.slice(i + n.length)));
      if (fn) { toks.push({ t: "fn", v: FN_NAMES[fn] }); i += fn.length; continue; }
    }
    const name = names.find((n) => s.startsWith(n, i) && !isWordChar(s[i - 1]) && !isWordChar(s[i + n.length]));
    if (name) { toks.push({ t: "num", v: vars[name].value, money: vars[name].money }); toks.usesVars = true; i += name.length; continue; }
    if (/\d/.test(c) || (c === "." && /\d/.test(s[i + 1] || ""))) {
      const a = readAmount(s, i);
      if (!a) return null;
      toks.push({ t: "num", v: a.value, money: a.money });
      i = a.end;
      const cn = COUNTERS.find((w) => s.startsWith(w, i) && !/[가-힣A-Za-z]/.test(s[i + w.length] || ""));
      if (cn) i += cn.length;
      continue;
    }
    if (c === "x" || c === "X") {
      const prev = toks[toks.length - 1];
      const rest = s.slice(i + 1).trimStart();
      if (prev && (prev.t === "num" || prev.t === ")") && /^[\d.(√]/.test(rest)) { toks.push({ t: "op", v: "*" }); i++; continue; }
      return null;
    }
    if (c === "*" && s[i + 1] === "*") { toks.push({ t: "op", v: "^" }); i += 2; continue; }
    if (OPS[c]) { toks.push({ t: "op", v: OPS[c] }); i++; continue; }
    if (c === "√") { toks.push({ t: "fn", v: "sqrt", bare: true }); i++; continue; }
    if (c === "(" || c === ")" || c === ",") { toks.push({ t: c }); i++; continue; }
    if (c === "%") { toks.push({ t: "%" }); i++; continue; }
    if (c === "원" && toks.length && toks[toks.length - 1].t === "num") { toks[toks.length - 1].money = true; i++; continue; }
    if (c === "의" && toks.length && toks[toks.length - 1].t === "num" && /^\s*[\d.]/.test(s.slice(i + 1))) { toks.push({ t: "op", v: "*" }); i++; continue; }
    return null; // 모르는 낱말이 있으면 계산식이 아니다
  }
  return toks;
}

// 엑셀처럼 반올림: 자리 d (음수면 십·백·천 단위), mode: round | up(0에서 멀게) | down(0 쪽으로)
function roundAt(x, d, mode) {
  const f = Math.pow(10, d);
  const a = Number((Math.abs(x) * f).toPrecision(12));
  const r = mode === "up" ? Math.ceil(a) : mode === "down" ? Math.floor(a) : Math.round(a);
  return (Math.sign(x) || 1) * r / f;
}

function stats(fn, vals) {
  const n = vals.length;
  if (!n) return NaN;
  const sum = vals.reduce((s, v) => s + v, 0);
  if (fn === "sum") return sum;
  if (fn === "avg") return sum / n;
  if (fn === "max") return Math.max(...vals);
  if (fn === "min") return Math.min(...vals);
  if (fn === "count") return n;
  if (fn === "median") {
    const s = [...vals].sort((a, b) => a - b);
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  return NaN;
}

function callFn(name, args) {
  const v = args.map((a) => a.v), m = args.some((a) => a.m);
  if (["sum", "avg", "max", "min", "median", "count"].includes(name)) {
    if (!v.length) return null;
    return { v: stats(name, v), m: name === "count" ? false : m };
  }
  if (!v.length) return null;
  const x = v[0];
  if (name === "round" || name === "roundup" || name === "rounddown") {
    if (v.length > 2) return null;
    const d = Math.trunc(v[1] || 0);
    return { v: roundAt(x, d, name === "roundup" ? "up" : name === "rounddown" ? "down" : "round"), m: args[0].m };
  }
  if (v.length > (name === "pow" ? 2 : 1)) return null;
  if (name === "abs") return { v: Math.abs(x), m: args[0].m };
  if (name === "sqrt") return x < 0 ? null : { v: Math.sqrt(x), m: false };
  if (name === "pow") return { v: Math.pow(x, v.length > 1 ? v[1] : 2), m: false };
  return null;
}

function evaluate(toks) {
  let p = 0, ops = 0;
  const fail = () => { throw new Error("x"); };
  const is = (t, v) => toks[p] && toks[p].t === t && (v === undefined || toks[p].v === v);
  function primary() {
    const t = toks[p];
    if (!t) fail();
    if (t.t === "num") { p++; return { v: t.v, m: t.money }; }
    if (t.t === "(") {
      p++;
      const r = expr();
      if (!is(")")) fail();
      p++;
      return r;
    }
    if (t.t === "fn") {
      p++;
      ops++;
      let args;
      if (is("(")) {
        p++;
        args = [];
        if (!is(")")) {
          args.push(expr());
          while (is(",")) { p++; args.push(expr()); }
        }
        if (!is(")")) fail();
        p++;
      } else if (t.bare) args = [unary()];
      else fail();
      const r = callFn(t.v, args);
      if (!r || !Number.isFinite(r.v)) fail();
      return r;
    }
    return fail();
  }
  function postfix() {
    let r = primary();
    while (is("%")) { p++; r = { v: r.v / 100, m: r.m, pct: true }; }
    return r;
  }
  function power() {
    const r = postfix();
    if (is("op", "^")) {
      p++;
      ops++;
      const b = unary();
      return { v: Math.pow(r.v, b.v), m: r.m, pct: false };
    }
    return r;
  }
  function unary() {
    if (is("op", "-")) { p++; const r = unary(); return { v: -r.v, m: r.m, pct: r.pct }; }
    if (is("op", "+")) { p++; return unary(); }
    return power();
  }
  function term() {
    let r = unary();
    while (is("op", "*") || is("op", "/")) {
      const op = toks[p++].v;
      ops++;
      const b = unary();
      if (op === "/" && b.v === 0) fail();
      r = { v: op === "*" ? r.v * b.v : r.v / b.v, m: r.m || b.m, pct: false };
    }
    return r;
  }
  function expr() {
    let r = term();
    while (is("op", "+") || is("op", "-")) {
      const op = toks[p++].v;
      ops++;
      const b = term();
      const bv = b.pct ? r.v * b.v : b.v;
      r = { v: op === "+" ? r.v + bv : r.v - bv, m: r.m || b.m };
    }
    return r;
  }
  try {
    if (!toks.length) return null;
    const r = expr();
    if (p !== toks.length || !Number.isFinite(r.v)) return null;
    return { value: r.v, money: r.m, ops };
  } catch {
    return null;
  }
}

// ======================= 집계 줄 (엑셀의 합계·평균…)
const AGG_WORDS = {
  sum: ["합계", "총합", "합", "총액", "합산", "총", "계", "sum", "total"],
  sub: ["소계", "subtotal"],
  grand: ["총계", "누계", "총합계", "모두합계", "grandtotal"],
  avg: ["평균", "평균값", "avg", "average"],
  max: ["최대", "최댓값", "max"],
  min: ["최소", "최솟값", "min"],
  count: ["개수", "건수", "항목수", "count"],
  median: ["중간값", "중앙값", "median"],
};
const AGG_OF = new Map(Object.entries(AGG_WORDS).flatMap(([k, ws]) => ws.map((w) => [w, k])));
// 식 안에서 변수처럼 쓰는 집계 이름 (짧은 '총'·'계'는 뺀다)
const AGG_VARS = ["합계", "총합", "합", "총액", "소계", "총계", "누계", "평균", "최대", "최소", "개수", "중간값"];

// "합계", "합계:", "합계 =", "전체 평균?" → { fn, scope }
function aggLine(text) {
  const t = text.replace(/\s*[:：]?\s*(?:=\s*)?\??\s*$/, "").replace(/\s+/g, "").toLowerCase();
  let all = false, w = t;
  if (/^(전체|모두)./.test(w) && !AGG_OF.has(w)) { all = true; w = w.replace(/^(전체|모두)/, ""); }
  const k = AGG_OF.get(w);
  if (!k) return null;
  if (k === "sub") return { fn: "sum", scope: "seg" };
  if (k === "grand") return { fn: "sum", scope: "all" };
  return { fn: k, scope: all ? "all" : "block" };
}
const isAgg = (name) => Boolean(aggLine(name));

function scopeItems(scope, run, c) {
  if (scope === "seg") return c.seg;
  if (scope === "all") return c.all;
  // 바로 위 묶음이 1줄 이하면 메모 전체를 본다 (빈 줄로 띄워 썼을 때)
  return run.length >= 2 || c.all.length < 2 ? run : c.all;
}
function aggregate(fn, items) {
  return { value: stats(fn, items.map((x) => x.value)), money: fn !== "count" && items.some((x) => x.money), ops: 1 };
}
function withAgg(vars, run, c) {
  const scope = {};
  for (const name of AGG_VARS) {
    const a = aggLine(name);
    const items = scopeItems(a.scope, run, c);
    if (items.length) { const r = aggregate(a.fn, items); scope[name] = { value: r.value, money: r.money }; }
  }
  return Object.assign(scope, vars);
}

// ======================= 말로 쓴 계산
// [정규식, 바꿀 식, { pre: 앞에 붙일 말, post: 뒤에 붙일 말(%면 그냥 숫자), signed: + 표시 }]
const WORDY = [
  [/(\S)\s+(\d+(?:\.\d+)?\s*%)\s*(?:할인|세일|DC|디씨|off|빼면|싸게)\s*\??$/i, "$1 - $2"],
  [/(\S)\s+(\d+(?:\.\d+)?\s*%)\s*(?:인상|증가|올리면|오르면|추가|up)\s*\??$/i, "$1 + $2"],
  [/(\S)\s*(?:부가세|VAT)\s*(?:별도|제외|빼면|뺀|공급가)\s*\??$/i, "$1 / 1.1"],
  [/(\S)\s*(?:부가세|VAT)\s*(?:포함|붙이면|더하면|합계)?\s*\??$/i, "$1 * 1.1"],
  [/(\S)\s*(?:을|를)?\s+(?:n빵|N빵|엔빵|더치\s*페이)?\s*(\d+)\s*(?:명|사람|인)(?:이서|이|으로|이면|씩)?\s*(?:나누면|나눠|나누기|n빵|N빵|엔빵|더치\s*페이|1인당|인당|각자)?\s*\??$/, "$1 / $2", { pre: "1인 " }],
  // "5만은 20만의 몇 %"
  [/^(.+?)\s*(?:은|는|이|가)\s+(.+?)\s*의\s*몇\s*(?:%|퍼센트|프로|퍼)\s*(?:야|이야|지|일까|인가요?|예요|에요)?\s*\??$/, "($1) / ($2) * 100", { post: "%" }],
  // "5만에서 7만으로 몇 %", "5만 → 7만 증가율"
  [/^(.+?)\s*(?:에서|→|->)\s*(.+?)\s*(?:로|으로|면|이면|되면)?\s*(?:몇\s*(?:%|퍼센트|프로|퍼)\s*(?:올랐어|늘었어|줄었어|변했어|증가|감소|상승|하락|변화)?|변화율|증가율|증감률|증감율|상승률|하락률|감소율|인상률)\s*(?:은|는)?\s*\??$/, "(($2) - ($1)) / ($1) * 100", { post: "%", signed: true }],
];

// "천원 단위 반올림", "백원 단위로 절사", "반올림"
const ROUND_UNITS = { 일: 1, 십: 10, 백: 100, 천: 1e3, 만: 1e4, 십만: 1e5, 백만: 1e6, 천만: 1e7, 억: 1e8 };
const ROUND_TAIL = /\s*(?:을|를|은|는)?\s*(?:(십만|백만|천만|일|십|백|천|만|억|\d+)\s*원?\s*(?:단위|자리)(?:에서|로|으로|에)?\s*)?(반올림|올림|내림|버림|절사|절삭)(?:해서|하면|하기|해|은|는)?\s*\??$/;
function roundTail(text) {
  const m = ROUND_TAIL.exec(text);
  if (!m || !m.index) return null;
  const unit = m[1] ? (ROUND_UNITS[m[1]] || parseFloat(m[1])) : 1;
  if (!(unit > 0)) return null;
  const mode = m[2] === "반올림" ? "round" : m[2] === "올림" ? "up" : "down";
  return { rest: text.slice(0, m.index), unit, mode, hasUnit: Boolean(m[1]) };
}

// 대출·할부(원리금균등), 예금(단리), 적금(매달, 단리). 이자에 붙는 세금 15.4%
const FIN_KIND = [[/대출|원리금|모기지|주담대/, "loan"], [/할부/, "install"], [/적금/, "saving"], [/예금|예치/, "deposit"]];
function finance(text) {
  const k = FIN_KIND.find(([re]) => re.test(text));
  if (!k) return null;
  const kind = k[1];
  const rateM = /(\d+(?:\.\d+)?)\s*(?:%|퍼센트|프로)/.exec(text);
  const termM = /(\d+(?:\.\d+)?)\s*(년|개월|달)/.exec(text);
  if (!termM || (!rateM && kind !== "install")) return null;
  let rest = text;
  for (const m of [rateM, termM]) if (m) rest = rest.replace(m[0], " ".repeat(m[0].length));
  const at = rest.search(/\d/);
  if (at < 0) return null;
  const a = readAmount(rest, at);
  if (!a || /\d/.test(rest.slice(a.end))) return null;
  const P = a.value, rate = rateM ? parseFloat(rateM[1]) : 0;
  const n = Math.round(parseFloat(termM[1]) * (termM[2] === "년" ? 12 : 1));
  if (!(P > 0) || !(n > 0) || n > 1200 || rate > 100) return null;
  const won = (v) => formatResult(v, true);
  const AFTER_TAX = 1 - 0.154;
  if (kind === "loan" || kind === "install") {
    const r = rate / 100 / 12;
    const pay = r ? (P * r) / (1 - Math.pow(1 + r, -n)) : P / n;
    const interest = pay * n - P;
    return { value: pay, text: `월 ${won(pay)}${interest >= 1 ? ` · 총이자 ${won(interest)}` : ""}` };
  }
  if (kind === "deposit") {
    const it = (P * rate / 100 * n) / 12;
    return { value: it, text: `이자 ${won(it)} · 세후 ${won(it * AFTER_TAX)}` };
  }
  const it = (P * (rate / 100 / 12) * n * (n + 1)) / 2;
  return { value: it, text: `이자 ${won(it)} · 세후 만기 ${won(P * n + it * AFTER_TAX)}` };
}

// 계산식이 아닌 줄에서 금액 하나 읽기 ("삼겹살, 밥 등 5만", "식비: 3만", "환불 -2만", "술 7만 (현금)", "5만 택시")
function looseAmount(text) {
  const t = text.replace(/\s*[(\[（][^()\[\]（）]*[)\]）]\s*$/, "").trim();
  if (!t) return null;
  for (const m of t.matchAll(/[\s:：]+/g)) {
    const label = t.slice(0, m.index).trim(), rest = t.slice(m.index + m[0].length);
    if (!/[가-힣A-Za-z]/.test(label) || /[+\-−*×/÷^=(]$/.test(label)) continue;
    const a = readSigned(rest);
    if (!a || a.end !== rest.length) continue;
    if (/\d/.test(label) && !a.money) continue; // "버스 7번 2" 같은 줄은 금액이 아니다
    const nm = label.replace(/[:：]$/, "").trim();
    return { value: a.value, money: a.money, name: NAME.test(nm) && !isAgg(nm) ? nm : null };
  }
  const a = readSigned(t);
  if (a && a.money && /^\s/.test(t.slice(a.end))) {
    const rest = t.slice(a.end).trim();
    if (/[가-힣A-Za-z]/.test(rest) && !/[\d+\-−*×/÷^=%]/.test(rest)) return { value: a.value, money: true, name: null };
  }
  return null;
}
// 식 사이사이 이름표를 떼고 다시 읽기 ("삼겹살 5만 + 술 7만")
function stripLabels(text) {
  return text.replace(/(^|[+\-−*×/÷(]\s*)[가-힣A-Za-z][^\d+\-−*×/÷()=%]*?\s+(?=[\d.(])/g, "$1");
}

const NAME = /^(?=.*[가-힣A-Za-z])[가-힣A-Za-z_0-9][가-힣A-Za-z_0-9 ]*$/; // "1인당", "2차 회식"처럼 숫자로 시작해도 글자가 있으면 이름
const SHOWN = /^(.*?)\s*=\s*(?:1인\s*)?([+\-]?[\d,]+(?:\.\d+)?)\s*(원|%)?$/;
const OLD_SHOWN = /=\s*(?:1인\s*)?[+\-]?[\d,]+(?:\.\d+)?\s*(?:원|%)?\s*$/;

// 한 줄 분석. vars(변수)와 run(바로 위 금액 묶음)을 고친다. ctx: { seg: 소계용, all: 메모 전체 }
// 돌려주는 것: { kind: none|def|amount|calc|ok|stale|info, text, value, money, note?, insertAt?, replaceFrom?, replaceTo? }
export function analyzeLine(raw, vars = {}, run = [], ranges = [], ctx = null) {
  const c = ctx || { seg: run, all: run };
  const add = (value, money) => {
    const it = { value, money };
    for (const arr of new Set([run, c.seg, c.all])) arr.push(it);
  };
  const none = { kind: "none" };
  let line = maskLine(raw, ranges);
  const bullet = /^\s*(?:[-*•]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/.exec(line);
  if (bullet) line = " ".repeat(bullet[0].length) + line.slice(bullet[0].length);
  const body = line.trim();
  if (!body) return none;

  // 이미 붙은 "= 값"
  let exprText = body, shown = null, checkFrom = null;
  const tr = SHOWN.exec(body);
  if (tr && tr[1].trim()) {
    exprText = tr[1].trim();
    shown = parseFloat(tr[2].replace(/,/g, ""));
  }

  // 대출·예금 같은 금융 계산은 보여 주기만 한다
  if (shown == null) {
    const f = finance(exprText);
    if (f) return { kind: "info", text: f.text, value: f.value, money: true };
  }

  // 집계 줄에 직접 쓴 값: "합계 172,000원" → 맞는지 확인
  let agg = aggLine(exprText);
  if (!agg && shown == null) {
    for (const m of exprText.matchAll(/[\s:：]+/g)) {
      const head = exprText.slice(0, m.index).trim(), rest = exprText.slice(m.index + m[0].length);
      const g = aggLine(head);
      if (!g) continue;
      const a2 = readSigned(rest);
      if (a2 && a2.end === rest.length && scopeItems(g.scope, run, c).length >= 2) {
        agg = g;
        shown = a2.value;
        checkFrom = line.replace(/\s+$/, "").length - rest.length;
        exprText = head;
      }
      break;
    }
  }

  let ev = null, note = null, isTotal = false, item = false;
  if (agg) {
    const items = scopeItems(agg.scope, run, c);
    if (items.length < 2) return none;
    ev = aggregate(agg.fn, items);
    note = agg.fn === "count" ? null : `${items.length}개`;
    isTotal = true;
    if (agg.scope === "seg" && ctx) ctx.seg = [];
  }

  // 마무리: "천원 단위 반올림"
  let rnd = null;
  if (!ev) {
    rnd = roundTail(exprText);
    if (rnd) exprText = rnd.rest.trim();
  }
  // 말로 쓴 계산을 식으로: "39000원 20% 할인", "100만 부가세 포함", "12만원 4명이서", "5만은 20만의 몇%"
  let style = {};
  if (!ev) {
    for (const [re, to, st] of WORDY) {
      if (re.test(exprText)) { exprText = exprText.replace(re, to); style = st || {}; break; }
    }
  }
  // "이름 = 식"
  let name = null;
  if (!ev) {
    const def = /^([^=]+?)\s*=\s*(.+)$/.exec(exprText);
    if (def && NAME.test(def[1].trim())) { name = def[1].trim(); exprText = def[2]; }
  }

  if (!ev) {
    // "이름 값" (예: 월세 65만)
    if (!name && shown == null && !rnd && !style.post) {
      const nv = /^([가-힣A-Za-z_][가-힣A-Za-z_ ]*?)\s+(\d.*)$/.exec(exprText);
      if (nv && NAME.test(nv[1]) && !isAgg(nv[1].trim())) {
        const a = readAmount(nv[2]);
        if (a && a.end === nv[2].length) {
          vars[nv[1].trim()] = { value: a.value, money: a.money };
          add(a.value, a.money);
          return { kind: "def", value: a.value, money: a.money };
        }
      }
    }
    const scope = withAgg(vars, run, c);
    let toks = tokenize(exprText, scope);
    // "점심 12000 + 8500" 처럼 앞에 이름표가 붙은 식: 이름표를 떼고 계산하고, 그 이름은 변수가 된다
    if (!toks && !name) {
      for (const m of exprText.matchAll(/\s+/g)) {
        const label = exprText.slice(0, m.index).trim();
        if (!NAME.test(label) || isAgg(label)) break;
        const t2 = tokenize(exprText.slice(m.index + m[0].length), scope);
        if (!t2) continue;
        const e2 = evaluate(t2);
        if (e2 && e2.ops) { toks = t2; name = label; add(e2.value, e2.money); }
        break;
      }
    }
    // "삼겹살 5만 + 술 7만": 식 사이 이름표를 떼고 읽는다 (금액 묶음에 들어간다)
    if (!toks && !name) {
      const stripped = stripLabels(exprText);
      if (stripped !== exprText) {
        const t3 = tokenize(stripped, scope);
        const e3 = t3 && evaluate(t3);
        if (e3 && e3.ops) { toks = t3; add(e3.value, e3.money); toks.pushed = true; }
      }
    }
    if (!toks) {
      // 계산식이 아니면: 끝에 금액이 있는 줄은 금액 줄 ("삼겹살, 밥 등 5만")
      if (!name && shown == null && !rnd && !style.post) {
        const it = looseAmount(exprText);
        if (it) {
          if (it.name && !(it.name in vars)) vars[it.name] = { value: it.value, money: it.money };
          add(it.value, it.money);
          return { kind: "amount", value: it.value, money: it.money };
        }
      }
      return none;
    }
    ev = evaluate(toks);
    if (!ev) return none;
    // 숫자만으로 된 식("2박 × 12만", "39000원 20% 할인")은 그 자체가 금액 항목이라 합계에 들어간다.
    // 변수를 쓴 식("월세 × 12")은 다른 줄에서 나온 값이라 넣지 않는다
    item = !toks.usesVars && !toks.pushed && !name && !style.pre && !style.post;
  }
  if (rnd) {
    if (!rnd.hasUnit && !ev.ops && !ev.money) return none; // "3장 올림" 같은 말은 계산이 아니다
    const d = -Math.round(Math.log10(rnd.unit));
    ev = { ...ev, value: Number.isInteger(Math.log10(rnd.unit)) ? roundAt(ev.value, d, rnd.mode) : (rnd.mode === "up" ? Math.ceil : rnd.mode === "down" ? Math.trunc : Math.round)(ev.value / rnd.unit) * rnd.unit, ops: ev.ops + 1 };
  }
  if (name) vars[name] = { value: ev.value, money: ev.money };
  if (!ev.ops) {
    if (name) return { kind: "def", value: ev.value, money: ev.money };
    add(ev.value, ev.money);
    return { kind: "amount", value: ev.value, money: ev.money };
  }
  let plain;
  if (style.post) {
    const n = formatResult(ev.value, false);
    plain = n == null ? null : `${style.signed && ev.value > 0 ? "+" : ""}${n}${style.post}`;
  } else plain = formatResult(ev.value, ev.money);
  if (!plain) return none;
  if (item) add(ev.value, ev.money);
  const money = style.post ? false : ev.money;
  const text = (style.pre || "") + plain;
  const out = { kind: "calc", text, value: ev.value, money, total: isTotal };
  if (note) out.note = note;
  if (shown != null) {
    const want = money ? Math.round(ev.value) : Math.round(ev.value * 100) / 100;
    if (Math.abs(want - shown) < 1e-9) return { ...out, kind: "ok" };
    if (checkFrom != null) return { ...out, kind: "stale", replaceFrom: checkFrom, replaceTo: raw.length };
    const old = OLD_SHOWN.exec(raw);
    return { ...out, kind: "stale", replaceFrom: old ? old.index : raw.length, replaceTo: raw.length };
  }
  return { ...out, insertAt: raw.replace(/\s+$/, "").length };
}

// 메모 전체. rangesByLine: 줄마다 날짜로 읽힌 [시작, 끝] 목록(계산에서 뺀다)
export function analyzeMemo(text, rangesByLine = []) {
  const vars = {};
  let run = [];
  const ctx = { seg: [], all: [] };
  return text.split("\n").map((raw, i) => {
    if (!raw.trim()) { run = []; ctx.seg = []; return { kind: "none" }; } // 빈 줄에서 합계 묶음이 끊긴다
    return analyzeLine(raw, vars, run, rangesByLine[i] || [], ctx);
  });
}

// 선택한 줄들의 값으로 엑셀 아래 상태 줄처럼: 합계·평균·최대·최소·개수
export function selectionStats(results) {
  const items = results.filter((r) => r && !r.total && ["amount", "def", "calc", "ok", "stale"].includes(r.kind) && Number.isFinite(r.value));
  if (items.length < 2) return null;
  const vals = items.map((r) => r.value), money = items.some((r) => r.money);
  const f = (v) => formatResult(v, money);
  return {
    count: items.length, money,
    sum: stats("sum", vals), avg: stats("avg", vals), max: stats("max", vals), min: stats("min", vals),
    text: { sum: f(stats("sum", vals)), avg: f(stats("avg", vals)), max: f(stats("max", vals)), min: f(stats("min", vals)) },
  };
}

// 적용: 줄 끝에 " = 값"을 붙이거나 틀린 값을 바꾼 새 줄
export function applyToLine(raw, r) {
  if (r.kind === "calc") return `${raw.slice(0, r.insertAt)} = ${r.text}${raw.slice(r.insertAt).replace(/^\s+$/, "")}`;
  if (r.kind === "stale") return `${raw.slice(0, r.replaceFrom)}= ${r.text}`;
  return raw;
}

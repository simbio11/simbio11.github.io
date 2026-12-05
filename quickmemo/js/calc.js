// 퀵메모 계산 엔진 — 메모의 각 줄을 읽어 회색으로 보여 줄 계산 결과를 만든다.
// 순수 함수만 있다(브라우저와 Node 시험에서 같이 쓴다).
//
// 규칙 (MVP 설계 v0.2 '제안 동작 규칙')
// - 만·억·천·원이 들어가면 결과는 원 단위 정수(반올림) + 쉼표, 아니면 소수 둘째 자리까지
// - "월세 65만", "고정지출 = 월세 + 통신비" 는 변수, "합계"는 바로 위 금액 줄들의 합
// - 날짜(2026.12.02, 12/24), 전화번호, 범위(3-4명), 줄 앞 "- "는 계산하지 않는다
// - 이미 "= 값"이 붙은 줄은 값이 맞으면 조용히, 틀리면 [다시 계산]

const BIG = { 만: 1e4, 억: 1e8, 조: 1e12 };
const SMALL = { 십: 10, 백: 100, 천: 1000 };
const OPS = { "+": "+", "-": "-", "−": "-", "*": "*", "×": "*", "/": "/", "÷": "/" };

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

function tokenize(s, vars) {
  const toks = [];
  const names = Object.keys(vars).sort((a, b) => b.length - a.length);
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    const name = names.find((n) => s.startsWith(n, i) && !isWordChar(s[i - 1]) && !isWordChar(s[i + n.length]));
    if (name) { toks.push({ t: "num", v: vars[name].value, money: vars[name].money }); i += name.length; continue; }
    if (/\d/.test(c) || (c === "." && /\d/.test(s[i + 1] || ""))) {
      const a = readAmount(s, i);
      if (!a) return null;
      toks.push({ t: "num", v: a.value, money: a.money });
      i = a.end;
      continue;
    }
    if (c === "x" || c === "X") {
      const prev = toks[toks.length - 1];
      const rest = s.slice(i + 1).trimStart();
      if (prev && (prev.t === "num" || prev.t === ")") && /^[\d.(]/.test(rest)) { toks.push({ t: "op", v: "*" }); i++; continue; }
      return null;
    }
    if (OPS[c]) { toks.push({ t: "op", v: OPS[c] }); i++; continue; }
    if (c === "(" || c === ")") { toks.push({ t: c }); i++; continue; }
    if (c === "%") { toks.push({ t: "%" }); i++; continue; }
    if (c === "원" && toks.length && toks[toks.length - 1].t === "num") { toks[toks.length - 1].money = true; i++; continue; }
    if (c === "의" && toks.length && toks[toks.length - 1].t === "num" && /^\s*[\d.]/.test(s.slice(i + 1))) { toks.push({ t: "op", v: "*" }); i++; continue; }
    return null; // 모르는 낱말이 있으면 계산식이 아니다
  }
  return toks;
}

function evaluate(toks) {
  let p = 0, ops = 0;
  const fail = () => { throw new Error("x"); };
  function primary() {
    const t = toks[p];
    if (!t) fail();
    if (t.t === "num") { p++; return { v: t.v, m: t.money }; }
    if (t.t === "(") {
      p++;
      const r = expr();
      if (!toks[p] || toks[p].t !== ")") fail();
      p++;
      return r;
    }
    if (t.t === "op" && t.v === "-") { p++; const r = factor(); return { v: -r.v, m: r.m }; }
    return fail();
  }
  function factor() {
    let r = primary();
    while (toks[p] && toks[p].t === "%") { p++; r = { v: r.v / 100, m: r.m, pct: true }; }
    return r;
  }
  function term() {
    let r = factor();
    while (toks[p] && toks[p].t === "op" && (toks[p].v === "*" || toks[p].v === "/")) {
      const op = toks[p++].v;
      ops++;
      const b = factor();
      if (op === "/" && b.v === 0) fail();
      r = { v: op === "*" ? r.v * b.v : r.v / b.v, m: r.m || b.m, pct: false };
    }
    return r;
  }
  function expr() {
    let r = term();
    while (toks[p] && toks[p].t === "op" && (toks[p].v === "+" || toks[p].v === "-")) {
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

const TOTAL = /^(합계|총합|합)\s*:?$/;
const WORDY = [
  [/(\S)\s+(\d+(?:\.\d+)?\s*%)\s*(?:할인|세일|DC|디씨|off|빼면|싸게)\s*\??$/i, "$1 - $2"],
  [/(\S)\s+(\d+(?:\.\d+)?\s*%)\s*(?:인상|증가|올리면|오르면|추가|up)\s*\??$/i, "$1 + $2"],
  [/(\S)\s*(?:부가세|VAT)\s*(?:별도|제외|빼면|뺀|공급가)\s*\??$/i, "$1 / 1.1"],
  [/(\S)\s*(?:부가세|VAT)\s*(?:포함|붙이면|더하면|합계)?\s*\??$/i, "$1 * 1.1"],
  [/(\S)\s*(?:을|를)?\s+(?:n빵|N빵|엔빵|더치\s*페이)?\s*(\d+)\s*(?:명|사람|인)(?:이서|이|으로|이면|씩)?\s*(?:나누면|나눠|나누기|n빵|N빵|엔빵|더치\s*페이|1인당|인당|각자)?\s*\??$/, "$1 / $2", "1인 "],
];
const NAME = /^[가-힣A-Za-z_][가-힣A-Za-z_0-9 ]*$/;

// 한 줄 분석. vars(변수)와 run(합계용 금액 목록)을 고친다.
// 돌려주는 것: { kind: none|def|amount|calc|ok|stale, text, value, money, insertAt?, replaceFrom?, replaceTo? }
export function analyzeLine(raw, vars = {}, run = [], ranges = []) {
  const none = { kind: "none" };
  let line = maskLine(raw, ranges);
  const bullet = /^\s*[-*•]\s+/.exec(line);
  if (bullet) line = " ".repeat(bullet[0].length) + line.slice(bullet[0].length);
  const body = line.trim();
  if (!body) return none;

  // 이미 붙은 "= 값"
  let exprText = body, shown = null;
  const tr = /^(.*?)\s*=\s*(?:1인\s*)?(-?[\d,]+(?:\.\d+)?)\s*(원)?$/.exec(body);
  if (tr && tr[1].trim()) {
    exprText = tr[1].trim();
    shown = parseFloat(tr[2].replace(/,/g, ""));
  }
  // 말로 쓴 계산을 식으로: "39000원 20% 할인", "100만 부가세 포함", "12만원 4명이서"
  let prefix = "";
  for (const [re, to, pre] of WORDY) {
    if (re.test(exprText)) { exprText = exprText.replace(re, to); prefix = pre || ""; break; }
  }
  // "이름 = 식"
  let name = null;
  const def = /^([^=]+?)\s*=\s*(.+)$/.exec(exprText);
  if (def && NAME.test(def[1].trim()) && !TOTAL.test(def[1].trim())) { name = def[1].trim(); exprText = def[2]; }

  let ev = null, isTotal = false;
  if (TOTAL.test(exprText.trim())) {
    if (run.length < 2) return none;
    isTotal = true;
    ev = { value: run.reduce((s, x) => s + x.value, 0), money: run.some((x) => x.money), ops: 1 };
  } else {
    // "이름 값" (예: 월세 65만)
    if (!name && shown == null) {
      const nv = /^([가-힣A-Za-z_][가-힣A-Za-z_ ]*?)\s+(\d.*)$/.exec(exprText);
      if (nv && NAME.test(nv[1])) {
        const a = readAmount(nv[2]);
        if (a && a.end === nv[2].length) {
          vars[nv[1].trim()] = { value: a.value, money: a.money };
          run.push({ value: a.value, money: a.money });
          return { kind: "def", value: a.value, money: a.money };
        }
      }
    }
    let toks = tokenize(exprText, vars);
    // "점심 12000 + 8500" 처럼 앞에 이름표가 붙은 식: 이름표를 떼고 계산하고, 그 이름은 변수가 된다
    if (!toks && !name) {
      for (const m of exprText.matchAll(/\s+/g)) {
        const label = exprText.slice(0, m.index).trim();
        if (!NAME.test(label) || TOTAL.test(label)) break;
        const t2 = tokenize(exprText.slice(m.index + m[0].length), vars);
        if (!t2) continue;
        const e2 = evaluate(t2);
        if (e2 && e2.ops) { toks = t2; name = label; run.push({ value: e2.value, money: e2.money }); }
        break;
      }
    }
    if (!toks) return none;
    ev = evaluate(toks);
    if (!ev) return none;
  }
  if (name) vars[name] = { value: ev.value, money: ev.money };
  if (!ev.ops) {
    if (name) return { kind: "def", value: ev.value, money: ev.money };
    run.push({ value: ev.value, money: ev.money });
    return { kind: "amount", value: ev.value, money: ev.money };
  }
  const plain = formatResult(ev.value, ev.money);
  if (!plain) return none;
  const text = prefix + plain;
  const out = { kind: "calc", text, value: ev.value, money: ev.money, total: isTotal };
  if (shown != null) {
    const want = ev.money ? Math.round(ev.value) : Math.round(ev.value * 100) / 100;
    if (Math.abs(want - shown) < 1e-9) return { ...out, kind: "ok" };
    const old = /=\s*(?:1인\s*)?-?[\d,]+(?:\.\d+)?\s*(?:원)?\s*$/.exec(raw);
    return { ...out, kind: "stale", replaceFrom: old ? old.index : raw.length, replaceTo: raw.length };
  }
  return { ...out, insertAt: raw.replace(/\s+$/, "").length };
}

// 메모 전체. rangesByLine: 줄마다 날짜로 읽힌 [시작, 끝] 목록(계산에서 뺀다)
export function analyzeMemo(text, rangesByLine = []) {
  const vars = {};
  let run = [];
  return text.split("\n").map((raw, i) => {
    if (!raw.trim()) { run = []; return { kind: "none" }; } // 빈 줄에서 합계 묶음이 끊긴다
    return analyzeLine(raw, vars, run, rangesByLine[i] || []);
  });
}

// 적용: 줄 끝에 " = 값"을 붙이거나 틀린 값을 바꾼 새 줄
export function applyToLine(raw, r) {
  if (r.kind === "calc") return `${raw.slice(0, r.insertAt)} = ${r.text}${raw.slice(r.insertAt).replace(/^\s+$/, "")}`;
  if (r.kind === "stale") return `${raw.slice(0, r.replaceFrom)}= ${r.text}`;
  return raw;
}

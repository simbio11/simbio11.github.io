// Mneme 단어 자동완성 — 내가 쓴 메모의 단어를 모아, 앞글자만 쳐도 후보를 낸다.
// 한글은 자음·모음으로 풀어서 비교하므로 "크"만 쳐도 "클로드"가, "클"까지 치면 "크로스"도 나온다.

const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const JUNG = ["ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ", "ㅙ", "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ"];
const JONG = ["", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
const SPLIT = {
  ㄳ: "ㄱㅅ", ㄵ: "ㄴㅈ", ㄶ: "ㄴㅎ", ㄺ: "ㄹㄱ", ㄻ: "ㄹㅁ", ㄼ: "ㄹㅂ", ㄽ: "ㄹㅅ", ㄾ: "ㄹㅌ", ㄿ: "ㄹㅍ", ㅀ: "ㄹㅎ", ㅄ: "ㅂㅅ",
  ㅘ: "ㅗㅏ", ㅙ: "ㅗㅐ", ㅚ: "ㅗㅣ", ㅝ: "ㅜㅓ", ㅞ: "ㅜㅔ", ㅟ: "ㅜㅣ", ㅢ: "ㅡㅣ",
};

export function jamo(s) {
  let out = "";
  for (const ch of String(s)) {
    const c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) {
      const k = c - 0xac00;
      const parts = [CHO[Math.floor(k / 588)], JUNG[Math.floor((k % 588) / 28)], JONG[k % 28]];
      for (const p of parts) out += SPLIT[p] || p;
    } else {
      out += SPLIT[ch] || ch.toLowerCase();
    }
  }
  return out;
}

// 흔한 조사·어미: 긴 것부터 떼어 본다 (남는 말이 2글자 이상일 때만)
const PARTICLES = ["에서는", "에게서", "으로는", "이랑", "에서", "에게", "한테", "께서", "으로", "부터", "까지", "처럼", "보다", "하고", "이나", "이고", "이다", "은", "는", "이", "가", "을", "를", "에", "께", "로", "와", "과", "랑", "도", "만", "의", "나", "요"];

export function baseWord(w) {
  if (!/[가-힣]$/.test(w)) return w;
  for (const p of PARTICLES) {
    if (w.length - p.length >= 2 && w.endsWith(p)) return w.slice(0, -p.length);
  }
  return w;
}

const TOKEN = /[가-힣A-Za-z][가-힣A-Za-z0-9]*/g;

// 메모들 → { 단어: { count, last } }
export function buildVocab(memos) {
  const vocab = new Map();
  for (const m of memos) {
    const at = m.updatedAt || m.createdAt || 0;
    for (const raw of String(m.body || "").match(TOKEN) || []) {
      const w = baseWord(raw);
      if (w.length < 2 || /^[A-Za-z]$/.test(w)) continue;
      const v = vocab.get(w) || { count: 0, last: 0 };
      v.count++;
      if (at > v.last) v.last = at;
      vocab.set(w, v);
    }
  }
  return vocab;
}

// 커서 바로 앞의 쓰던 단어 (조합 중인 글자 포함)
export function currentWord(text, caret) {
  const before = text.slice(0, caret);
  const m = /[가-힣ㄱ-ㅣA-Za-z][가-힣ㄱ-ㅣA-Za-z0-9]*$/.exec(before);
  if (!m) return null;
  const after = /^[가-힣ㄱ-ㅣA-Za-z0-9]*/.exec(text.slice(caret))[0];
  if (after) return null; // 단어 한가운데서는 제안하지 않는다
  return { word: m[0], start: caret - m[0].length, end: caret };
}

export function suggest(prefix, vocab, { hidden = new Set(), limit = 3 } = {}) {
  if (!prefix) return [];
  const korean = /[가-힣ㄱ-ㅣ]/.test(prefix);
  if (!korean && prefix.length < 2) return [];
  const jp = jamo(prefix);
  const hits = [];
  for (const [w, v] of vocab) {
    if (w === prefix || hidden.has(w)) continue;
    if (jamo(w).startsWith(jp)) hits.push([w, v]);
  }
  hits.sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last || a[0].localeCompare(b[0], "ko"));
  return hits.slice(0, limit).map(([w]) => w);
}

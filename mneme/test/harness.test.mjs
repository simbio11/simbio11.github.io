// node --test mneme/test  — @명령별 답의 꼴(하네스)
import test from "node:test";
import assert from "node:assert/strict";
import { looksLikeTerm, harnessFor, questionKind, freeHarness, harnessLines, HARNESS } from "../js/harness.js";
import { AI_PRESETS, parseAiLine, aiHelpText, aiCompletion } from "../js/smart.js";
import { findDates } from "../js/dates.js";
import { analyzeMemo } from "../js/calc.js";
import { buildAskPrompt } from "../js/ai.js";

const preset = (key) => AI_PRESETS.find((p) => p.key === key);

test("낱말인지 문장인지 가린다", () => {
  for (const w of ["사과", "엔트로피", "serendipity", "machine learning", "블록체인 기술"]) assert.equal(looksLikeTerm(w), true, w);
  for (const s of ["", "사과는 왜 빨간가요?", "블록체인이 뭐야", "오늘 회의에서 나온 이야기를 정리하면 이렇다", "a\nb"]) assert.equal(looksLikeTerm(s), false, s);
  assert.equal(looksLikeTerm("블록체인 기술", { strict: true }), false);
});

test("@설명은 낱말이면 전자사전, 문장이면 백과사전 꼴", () => {
  assert.equal(harnessFor(preset("설명"), "사과"), HARNESS.사전);
  assert.equal(harnessFor(preset("설명"), "양자 얽힘이 통신에 쓰이는 원리"), HARNESS.설명);
  assert.notEqual(HARNESS.사전, HARNESS.설명);
  const dict = harnessLines(HARNESS.사전).join("\n");
  assert.match(dict, /표제어/);
  assert.match(dict, /¶/);
  assert.match(dict, /품사/);
});

test("@명령마다 하네스가 있고 꼴이 서로 다르다", () => {
  const seen = new Set();
  const asks = AI_PRESETS.filter((p) => p.mode !== "local");
  for (const p of asks) {
    const h = harnessFor(p, p.arg || "");
    assert.ok(h && h.role && Array.isArray(h.format) && h.format.length, `${p.key} 하네스`);
    seen.add(h.format.join("|"));
  }
  assert.ok(seen.size >= asks.length - 1, "프리셋마다 답의 꼴이 거의 다 달라야 한다");
  for (const k of ["사전", "비교", "장단점", "퀴즈", "답장", "태그"]) assert.ok(preset(k), `@${k}`);
});

test("@메일 문자 는 문자 꼴로", () => {
  assert.equal(harnessFor(preset("메일"), "카톡으로"), HARNESS.문자);
});

test("자유 질문을 물음의 종류로 나눈다", () => {
  assert.equal(questionKind("엔트로피"), "사전");
  assert.equal(questionKind("아이폰이랑 갤럭시 차이가 뭐야"), "비교");
  assert.equal(questionKind("김치찌개 어떻게 끓여?"), "방법");
  assert.equal(questionKind("주말에 볼 영화 추천해줘"), "추천");
  assert.equal(questionKind("하늘은 왜 파래?"), "이유");
  assert.ok(freeHarness("김치찌개 어떻게 끓여?").format.join(" ").match(/1\./));
});

test("@ 프롬프트에 역할·답의 꼴·본보기가 들어간다", () => {
  const ai = parseAiLine("@설명 사과");
  assert.ok(ai && ai.preset, "프리셋으로 읽힘");
  const p = buildAskPrompt(ai, "장보기\n사과 3개", new Date(2026, 11, 11, 9, 0));
  for (const part of ["[맡은 역할]", "[답의 꼴]", "[지킬 것]", "[본보기]", "[메모]"]) assert.ok(p.includes(part), part);
  assert.match(p, /표제어/);
  const free = buildAskPrompt(parseAiLine("@김치찌개 어떻게 끓여?"), "", new Date(2026, 11, 11));
  assert.ok(free.includes("[답의 꼴]"));
});

test("새 @명령들도 하네스가 따로 있다", () => {
  for (const k of ["한줄", "쉽게", "키워드", "체크리스트", "계획", "회의록", "일기", "블로그", "SNS", "발표", "개요", "암기", "반론", "결정", "이름", "말투", "줄이기", "영작", "예문", "유의어", "어원", "한자", "레시피", "가계부", "코드"]) {
    const p = preset(k);
    assert.ok(p, `@${k}`);
    assert.equal(harnessFor(p, p.arg || "글"), HARNESS[k], `@${k} 하네스`);
  }
});

test("@도움은 AI 없이 @명령 목록을 넣는다", () => {
  const ai = parseAiLine("@도움");
  assert.equal(ai.preset.mode, "local");
  const help = aiHelpText();
  assert.match(help, /^- @설명/m);
  assert.match(help, /@가계부/);
  assert.match(help, /메모 전체를 고침/);
  for (const line of help.split("\n")) assert.equal(parseAiLine(line), null, line);
});

test("@sns 처럼 대소문자가 달라도 읽힌다", () => {
  assert.equal(parseAiLine("@sns 새 카페 오픈")?.preset?.key, "SNS");
  assert.ok(aiCompletion("@sn"));
});

test("자유 질문: 글쓰기·목록 종류를 가린다", () => {
  assert.equal(questionKind("생일 축하 문구 써줘"), "글쓰기");
  assert.equal(questionKind("주말에 할 일 5가지"), "목록");
  assert.equal(questionKind("몇 가지 아이디어 줘"), "목록");
  assert.notEqual(questionKind("이사 전에 무엇을 준비해야 해"), "정의");
  assert.equal(questionKind("에펠탑 높이는 몇 미터야"), "사실");
});

test("@할일·@일정 본보기의 날짜를 앱이 알아본다", () => {
  for (const k of ["할일", "일정", "계획"]) {
    const ex = String(HARNESS[k].example || "");
    assert.ok(findDates(ex).length > 0, `${k} 본보기 날짜`);
    assert.doesNotMatch(ex, /\((월|화|수|목|금|토|일)\)/, `${k} 본보기에 요일 없음`);
  }
});

test("@가계부 본보기는 앱의 합계로 더해진다", () => {
  const r = analyzeMemo(HARNESS.가계부.example).at(-1);
  assert.equal(r.total, true, "마지막 '합계' 줄이 합계로 읽힘");
  assert.equal(r.value, 32300);
});

test("공통 규칙이 하네스의 꼴과 부딪치지 않는다", () => {
  const p = buildAskPrompt(parseAiLine("@비교 아이폰 갤럭시"), "", new Date(2026, 11, 11));
  assert.match(p, /\[답의 꼴\]을 그대로 따른다/);
  assert.doesNotMatch(p, /제목\(#\) 꾸밈 금지/);
});

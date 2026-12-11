// node --test mneme/test  — @명령별 답의 꼴(하네스)
import test from "node:test";
import assert from "node:assert/strict";
import { looksLikeTerm, harnessFor, questionKind, freeHarness, harnessLines, HARNESS } from "../js/harness.js";
import { AI_PRESETS, parseAiLine } from "../js/smart.js";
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
  for (const p of AI_PRESETS) {
    const h = harnessFor(p, p.arg || "");
    assert.ok(h && h.role && Array.isArray(h.format) && h.format.length, `${p.key} 하네스`);
    seen.add(h.format.join("|"));
  }
  assert.ok(seen.size >= AI_PRESETS.length - 1, "프리셋마다 답의 꼴이 거의 다 달라야 한다");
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

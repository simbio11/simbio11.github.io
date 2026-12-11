// node --test mneme/test/*.test.mjs  — 검색 못 하는 AI를 위해 앱이 먼저 찾아 보내기 (날씨·미세먼지·환율·시각·검색 키)
import test from "node:test";
import assert from "node:assert/strict";
import {
  questionNeeds, placeIn, guessPlaceWord, currenciesIn, weatherWord, gatherFacts, sourcesFor, searchRequest, readSearch,
} from "../js/lookup.js";
import { buildAnswerPrompt } from "../js/brain.js";

const NOW = new Date(Date.UTC(2026, 11, 11, 5, 0)); // 서울 14:00
const Q = (q) => ({ q, line: q, i: 0, key: q });

// 가짜 인터넷: 부른 주소를 적어 두고, 주소에 맞는 답을 준다
function fakeNet(routes) {
  const calls = [];
  const getJson = async (url) => {
    calls.push(url);
    for (const [re, v] of routes) if (re.test(url)) return typeof v === "function" ? v(url) : v;
    return null;
  };
  return { calls, getJson };
}
const FORECAST = {
  current: { time: "2026-12-11T14:00", temperature_2m: 3.4, apparent_temperature: 0.1, relative_humidity_2m: 45, weather_code: 1, wind_speed_10m: 2.3 },
  daily: {
    time: ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"],
    weather_code: [0, 3, 61, 1, 71],
    temperature_2m_max: [6.1, 5, 4.2, 5.5, 1],
    temperature_2m_min: [-2, -1, 1.1, -3, -6],
    precipitation_sum: [0, 0, 7.4, 0, 2],
    precipitation_probability_max: [null, null, null, 10, 80],
  },
};

test("질문 종류: 날씨·미세먼지·환율·시각·내 일·혼잣말·검색", () => {
  assert.ok(questionNeeds("어제 날씨가 어땠지?").weather);
  assert.ok(questionNeeds("내일 비 와?").weather);
  assert.ok(questionNeeds("내일 우산 챙겨야 하나?").weather);
  assert.ok(questionNeeds("오늘 미세먼지 어때?").air);
  assert.ok(questionNeeds("달러 환율 얼마야?").fx);
  assert.ok(questionNeeds("100엔이 몇 원이지?").fx);
  assert.ok(questionNeeds("뉴욕은 지금 몇 시야?").time);
  assert.ok(!questionNeeds("지금 몇 시야?").time, "장소 없이 몇 시는 자료가 필요 없다");
  const mine = questionNeeds("지난달 치과 언제 갔지?");
  assert.ok(mine.personal && !mine.search);
  assert.ok(!questionNeeds("저녁 뭐 먹지?").search);
  const out = questionNeeds("트럼프 나이가 몇 살이지?");
  assert.ok(out.search && !out.data);
  assert.ok(!questionNeeds("동화책 어디서 사지?").fx, "동화는 베트남 동이 아니다");
});

test("장소·통화 알아보기", () => {
  assert.equal(placeIn("부산 날씨 어때?"), "부산");
  assert.equal(placeIn("제주도 내일 비 와?"), "제주");
  assert.equal(placeIn("LA 지금 몇 시야?"), "로스앤젤레스");
  assert.equal(placeIn("어제 날씨가 어땠지?"), "");
  assert.equal(guessPlaceWord("어제 날씨가 어땠지?"), "");
  assert.equal(guessPlaceWord("치앙마이 날씨 어때?"), "치앙마이");
  assert.equal(guessPlaceWord("포르투의 날씨는?"), "포르투");
  assert.deepEqual(currenciesIn("달러랑 엔화 환율"), ["USD", "JPY"]);
  assert.deepEqual(currenciesIn("싱가포르 달러 환율?"), ["SGD"]);
  assert.equal(weatherWord(61), "약한 비");
  assert.equal(weatherWord(0), "맑음");
});

test("어제 날씨: 장소를 말하지 않으면 시간대 도시(서울)로, Open-Meteo 자료를 모은다", async () => {
  const net = fakeNet([[/api\.open-meteo\.com\/v1\/forecast/, FORECAST]]);
  const r = await gatherFacts([Q("어제 날씨가 어땠지?")], { tz: "Asia/Seoul", now: NOW, getJson: net.getJson });
  assert.equal(net.calls.length, 1, "서울은 표에 있어서 지명 찾기를 부르지 않는다");
  assert.match(net.calls[0], /latitude=37\.5665&longitude=126\.978/);
  assert.match(net.calls[0], /past_days=3/);
  assert.match(net.calls[0], /timezone=Asia%2FSeoul/);
  assert.equal(r.facts.length, 1);
  const f = r.facts[0];
  assert.equal(f.qi, 0);
  assert.match(f.title, /서울.*짐작/);
  assert.match(f.text, /12월 10일\(목\): 약한 비, 최저 1\.1°C · 최고 4\.2°C, 강수 7\.4mm/);
  assert.match(f.text, /12월 12일\(토\): 약한 눈.*비 올 확률 80%/);
  assert.match(f.text, /지금\(2026-12-11 14:00 현지\): 3\.4°C/);
  assert.deepEqual(sourcesFor(r.facts, 0), ["Open-Meteo"]);
  assert.deepEqual(r.needSearch, []);
});

test("표에 없는 곳은 지명 찾기로 좌표를 얻는다, 못 찾으면 실패로 적는다", async () => {
  const net = fakeNet([
    [/geocoding-api.*%EC%B9%98%EC%95%99%EB%A7%88%EC%9D%B4/, { results: [{ name: "치앙마이", latitude: 18.79, longitude: 98.98, timezone: "Asia/Bangkok", country: "태국" }] }],
    [/geocoding-api/, { results: [] }],
    [/forecast/, FORECAST],
  ]);
  const r = await gatherFacts([Q("치앙마이 날씨 어때?"), Q("어디어디 날씨는?")], { tz: "Asia/Seoul", now: NOW, getJson: net.getJson });
  assert.equal(r.facts.length, 1);
  assert.match(r.facts[0].title, /치앙마이 \(태국\) 날씨/);
  assert.ok(net.calls.some((u) => /latitude=18\.79/.test(u) && /timezone=Asia%2FBangkok/.test(u)));
  assert.ok(r.failed.some((x) => /어디어디/.test(x)));
});

test("미세먼지: 지금 값과 하루 평균을 등급과 함께", async () => {
  const net = fakeNet([[/air-quality-api/, {
    current: { pm10: 42, pm2_5: 28 },
    hourly: { time: ["2026-12-11T00:00", "2026-12-11T01:00", "2026-12-12T00:00"], pm10: [40, 60, 20], pm2_5: [20, 40, 10] },
  }]]);
  const r = await gatherFacts([Q("오늘 미세먼지 어때?")], { tz: "Asia/Seoul", now: NOW, getJson: net.getJson });
  assert.match(r.facts[0].text, /미세먼지\(PM10\) 42㎍\/㎥ 보통, 초미세먼지\(PM2\.5\) 28㎍\/㎥ 보통/);
  assert.match(r.facts[0].text, /12월 11일\(금\) 하루 평균: 미세먼지 50 보통, 초미세먼지 30 보통/);
  assert.match(r.facts[0].text, /12월 12일\(토\) 하루 평균: 미세먼지 20 좋음, 초미세먼지 10 좋음/);
});

test("환율: Frankfurter 일주일 흐름, 엔은 100엔 단위, 안 되면 ExchangeRate-API", async () => {
  const net = fakeNet([[/frankfurter\.dev\/v1\/2026-12-02\.\.\?from=JPY&to=KRW/, { rates: { "2026-12-09": { KRW: 9.3512 }, "2026-12-10": { KRW: 9.4021 } } }]]);
  const r = await gatherFacts([Q("엔화 환율 얼마야?")], { tz: "Asia/Seoul", now: NOW, getJson: net.getJson });
  assert.match(r.facts[0].text, /12월 10일\(목\): 100 JPY = 940\.21원/);
  assert.deepEqual(sourcesFor(r.facts, 0), ["Frankfurter(유럽중앙은행 고시)"]);
  const net2 = fakeNet([[/open\.er-api\.com\/v6\/latest\/USD/, { result: "success", time_last_update_utc: "Thu, 11 Dec 2026 00:02:31 +0000", rates: { KRW: 1394.5 } }]]);
  const r2 = await gatherFacts([Q("환율 얼마야?")], { tz: "Asia/Seoul", now: NOW, getJson: net2.getJson });
  assert.equal(net2.calls.length, 3, "frankfurter 두 곳을 해 보고 ExchangeRate-API");
  assert.match(r2.facts[0].text, /1 USD = 1394\.5원/);
});

test("다른 도시 시각은 인터넷 없이", async () => {
  const net = fakeNet([]);
  const r = await gatherFacts([Q("뉴욕은 지금 몇 시야?")], { tz: "Asia/Seoul", now: NOW, getJson: net.getJson });
  assert.equal(net.calls.length, 0);
  assert.match(r.facts[0].text, /뉴욕 지금 시각: .*00:00/);
});

test("검색 키: 바깥 질문만 찾고 내 일·혼잣말은 찾지 않는다, 두 번까지", async () => {
  const asked = [];
  const run = async (service, key, query) => { asked.push([service, key, query]); return { answer: "79세예요.", results: [{ title: "위키", url: "https://ko.wikipedia.org/wiki/x", content: "1946년생" }] }; };
  const qs = [Q("트럼프 나이가 몇 살이지?"), Q("지난달 치과 언제 갔지?"), Q("저녁 뭐 먹지?")];
  const r = await gatherFacts(qs, { tz: "Asia/Seoul", now: NOW, getJson: async () => null, search: { service: "tavily", key: "tvly-1", run } });
  assert.deepEqual(asked, [["tavily", "tvly-1", "트럼프 나이가 몇 살이지"]]);
  assert.ok(r.searched);
  assert.match(r.facts[0].text, /요약: 79세예요\./);
  assert.match(r.facts[0].text, /https:\/\/ko\.wikipedia\.org\/wiki\/x/);
  assert.deepEqual(sourcesFor(r.facts, 0), ["https://ko.wikipedia.org/wiki/x"]);
  assert.deepEqual(sourcesFor(r.facts, 1), []);
  // 키가 없으면 찾지 않고 찾을 질문만 알려 준다
  const r2 = await gatherFacts(qs, { tz: "Asia/Seoul", now: NOW, getJson: async () => null, search: null });
  assert.deepEqual(r2.needSearch, [0]);
  assert.equal(r2.facts.length, 0);
  // 세 개 다 바깥 질문이어도 두 번까지만
  asked.length = 0;
  await gatherFacts([Q("비트코인 시세?"), Q("오늘 뉴스 뭐 있어?"), Q("롯데월드 몇 시까지 해?")], { getJson: async () => null, search: { service: "tavily", key: "k", run } });
  assert.equal(asked.length, 2);
});

test("검색 키 오류는 답을 막지 않고 searchError로 알려 준다", async () => {
  const run = async () => { const e = new Error("Tavily 검색 키가 맞지 않아요"); e.code = "auth"; throw e; };
  const r = await gatherFacts([Q("트럼프 나이가 몇 살이지?")], { getJson: async () => null, search: { service: "tavily", key: "bad", run } });
  assert.equal(r.facts.length, 0);
  assert.equal(r.searchError.code, "auth");
});

test("검색 요청·응답 모양: Tavily와 Brave", () => {
  const t = searchRequest("tavily", "tvly-abc", "서울 맛집");
  assert.equal(t.method, "POST");
  assert.equal(t.url, "https://api.tavily.com/search");
  assert.equal(t.headers.Authorization, "Bearer tvly-abc");
  assert.deepEqual(JSON.parse(t.body), { query: "서울 맛집", max_results: 5, search_depth: "basic", include_answer: true });
  const b = searchRequest("brave", "BSA1", "서울 맛집");
  assert.equal(b.method, "GET");
  assert.match(b.url, /^https:\/\/api\.search\.brave\.com\/res\/v1\/web\/search\?q=%EC%84%9C/);
  assert.equal(b.headers["X-Subscription-Token"], "BSA1");
  assert.deepEqual(readSearch("tavily", 200, { answer: "a", results: [{ title: "t", url: "u", content: "c" }] }), { answer: "a", results: [{ title: "t", url: "u", content: "c", date: "" }] });
  assert.deepEqual(readSearch("brave", 200, { web: { results: [{ title: "t", url: "u", description: "<strong>굵게</strong> 설명", age: "2일 전" }] } }).results[0], { title: "t", url: "u", content: "굵게 설명", date: "2일 전" });
  assert.throws(() => readSearch("tavily", 401, {}), /키가 맞지 않아요/);
  assert.throws(() => readSearch("brave", 429, {}), (e) => e.code === "rate");
});

test("답 프롬프트: 찾아본 자료와 검색 못 한 까닭을 담는다", () => {
  const facts = [{ qi: 0, title: "서울 날씨", text: "12월 10일(목): 약한 비\n12월 11일(금): 맑음", source: "Open-Meteo" }];
  const p = buildAnswerPrompt([Q("어제 날씨가 어땠지?"), Q("트럼프 나이?")], "메모", [], new Date(2026, 11, 11, 14), { web: false, tz: "Asia/Seoul", facts, searchNote: "nokey" });
  assert.match(p, /\[찾아본 자료\]\n<서울 날씨 · 질문 \[1\]용>\n12월 10일\(목\): 약한 비\n12월 11일\(금\): 맑음/);
  assert.match(p, /그 자료로 답하고/);
  assert.match(p, /무료 검색 키\(Tavily\)를 넣으면/);
  const off = buildAnswerPrompt([Q("트럼프 나이?")], "메모", [], new Date(), { searchNote: "off" });
  assert.match(off, /웹 검색을 꺼 두셔서/);
  assert.doesNotMatch(off, /\n\[찾아본 자료\]\n/);
  const web = buildAnswerPrompt([Q("트럼프 나이?")], "메모", [], new Date(), { web: true, facts });
  assert.match(web, /\[찾아본 자료\]에 없으면 웹 검색으로/);
});

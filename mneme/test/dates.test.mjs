// node --test mneme/test  — 날짜 뒤에 요일이 붙은 경우
import test from "node:test";
import assert from "node:assert/strict";
import { findDates, eventTitle } from "../js/dates.js";

const now = new Date(2026, 11, 11, 9, 0); // 2026.12.11(금) 09:00
const ymdhm = (d) => `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${d.getHours()}:${d.getMinutes()}`;

test("날짜와 시각 사이의 요일은 날짜의 일부로 읽는다", () => {
  for (const line of ["12월 14일(월) 15:00 치과", "12월 14일 (월) 15:00 치과", "12월 14일(월요일) 오후 3시 치과", "12월 14일 월요일 3시 치과", "2026.12.14(월) 15:00 치과", "12.14(월) 15:00 치과"]) {
    const r = findDates(line, now);
    assert.equal(r.length, 1, line);
    assert.equal(ymdhm(r[0].date), "2026.12.14 15:0", line);
    assert.equal(r[0].hasTime, true, line);
    assert.equal(eventTitle(line, r[0]), "치과", line);
  }
});

test("요일만 붙고 시각이 없어도 한 날짜", () => {
  const r = findDates("- [ ] 견적서 회신 12.24(수)까지", now);
  assert.equal(r.length, 1);
  assert.equal(ymdhm(r[0].date), "2026.12.24 0:0");
  assert.equal(r[0].dday, 13);
});

test("범위와 함께 써도 된다", () => {
  const r = findDates("12월 16일(수) 15:00~16:00 회의", now);
  assert.equal(r.length, 1);
  assert.equal(r[0].until.getHours(), 16);
});

test("요일이 없는 소수는 날짜로 읽지 않는다", () => {
  assert.equal(findDates("체중 12.5 kg", now).length, 0);
  assert.equal(findDates("버전 3.12 배포", now).length, 0);
});

test("요일 낱말은 그대로 따로 읽힌다", () => {
  const r = findDates("월요일 3시 회의", now);
  assert.equal(r.length, 1);
  assert.equal(ymdhm(r[0].date), "2026.12.14 15:0");
});

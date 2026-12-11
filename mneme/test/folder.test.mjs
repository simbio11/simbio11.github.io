// node --test mneme/test  — 앱(안드로이드·컴퓨터)의 폴더 자동 저장 연결 (native.js)
import test from "node:test";
import assert from "node:assert/strict";

async function load(win) {
  globalThis.window = win;
  // 같은 모듈을 새로 읽으려고 주소에 표시를 붙인다
  return (await import(`../js/native.js?${Math.random()}`)).native;
}

test("컴퓨터 앱: 폴더 고르기·쓰기·지우기가 preload로 간다", async () => {
  const calls = [];
  const D = {
    platform: "win32",
    pickFolder: async () => { calls.push(["pick"]); return { name: "볼트", ok: true }; },
    folderInfo: async () => ({ name: "볼트", ok: true }),
    folderWrite: async (r) => { calls.push(["write", r.name, r.text]); return { ok: true }; },
    folderRemove: async (r) => { calls.push(["remove", r.name]); return { ok: true }; },
    folderClear: async () => { calls.push(["clear"]); return {}; },
  };
  const native = await load({ quickmemoDesktop: D });
  assert.equal(native.has("folder"), true);
  assert.deepEqual(await native.folder.pick(), { name: "볼트", ok: true });
  assert.deepEqual(await native.folder.info(), { name: "볼트", ok: true });
  await native.folder.write("a.md", "본문");
  await native.folder.remove("a.md");
  await native.folder.clear();
  assert.deepEqual(calls, [["pick"], ["write", "a.md", "본문"], ["remove", "a.md"], ["clear"]]);
});

test("컴퓨터 앱: 저장 실패는 오류로 알린다", async () => {
  const native = await load({ quickmemoDesktop: { pickFolder() {}, folderWrite: async () => ({ error: "연결한 폴더를 찾지 못했어요" }) } });
  await assert.rejects(native.folder.write("a.md", "x"), /찾지 못했어요/);
});

test("안드로이드 앱: QuickMemo 플러그인으로 간다", async () => {
  const calls = [];
  const QuickMemo = {
    pickFolder: async () => ({ folder: { name: "Obsidian", ok: true } }),
    folderInfo: async () => ({ folder: null }),
    folderWrite: async (r) => { calls.push(r); return { ok: true }; },
    folderRemove: async () => {},
    folderClear: async () => {},
  };
  const native = await load({ Capacitor: { isNativePlatform: () => true, Plugins: { QuickMemo } } });
  assert.equal(native.has("folder"), true);
  assert.deepEqual(await native.folder.pick(), { name: "Obsidian", ok: true });
  assert.equal(await native.folder.info(), null);
  await native.folder.write("b.md", "글");
  assert.deepEqual(calls, [{ name: "b.md", text: "글" }]);
});

test("안드로이드: 고르기를 취소하면 null", async () => {
  const native = await load({ Capacitor: { isNativePlatform: () => true, Plugins: { QuickMemo: { pickFolder: async () => ({}) } } } });
  assert.equal(await native.folder.pick(), null);
});

test("웹에서는 앱 폴더 기능이 없다", async () => {
  const native = await load({});
  assert.equal(native.has("folder"), false);
});

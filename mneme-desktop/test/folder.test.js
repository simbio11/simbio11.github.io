// node --test mneme-desktop/test  — 고른 폴더에 저장 (폴더 밖으로 못 나감)
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { safeName, inside, folderInfo, writeIn, removeIn } = require("../folder.js");

test("폴더 안의 .md 이름만 받는다", () => {
  assert.equal(safeName("2026-12-11 0930 장보기.md"), "2026-12-11 0930 장보기.md");
  for (const bad of ["", "../a.md", "a/b.md", "a\\b.md", ".hidden.md", "a.txt", "C:a.md", " a.md", "a.md ", "a\u0000.md", "x".repeat(201) + ".md"]) {
    assert.equal(safeName(bad), null, JSON.stringify(bad));
  }
  assert.equal(inside("/tmp/vault", "../x.md"), null);
  assert.equal(inside("/tmp/vault", "a.md"), path.resolve("/tmp/vault", "a.md"));
});

test("쓰고, 덮어쓰고, 지운다", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mneme-"));
  assert.deepEqual(await folderInfo(dir), { name: path.basename(dir), ok: true });
  assert.deepEqual(await writeIn(dir, "메모.md", "하나"), { ok: true });
  assert.deepEqual(await writeIn(dir, "메모.md", "둘"), { ok: true });
  assert.equal(fs.readFileSync(path.join(dir, "메모.md"), "utf8"), "둘");
  assert.deepEqual(fs.readdirSync(dir), ["메모.md"], "임시 파일이 남지 않는다");
  assert.ok((await writeIn(dir, "../밖.md", "x")).error);
  assert.equal(fs.existsSync(path.join(dir, "..", "밖.md")), false);
  assert.deepEqual(await removeIn(dir, "메모.md"), { ok: true });
  assert.deepEqual(await removeIn(dir, "메모.md"), { ok: true }, "없는 파일 지우기도 괜찮다");
  assert.deepEqual(fs.readdirSync(dir), []);
  fs.rmSync(dir, { recursive: true });
});

test("없는 폴더에는 쓰지 않는다", async () => {
  const gone = path.join(os.tmpdir(), "mneme-없는-폴더-" + Date.now());
  assert.equal((await folderInfo(gone)).ok, false);
  assert.ok((await writeIn(gone, "a.md", "x")).error);
  assert.equal(fs.existsSync(gone), false);
});

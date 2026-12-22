// node --test mneme-desktop/test  — 새 버전 확인: 새 저장소·예전 저장소 둘 다 보고 더 높은 버전
const test = require("node:test");
const assert = require("node:assert/strict");
const { REPOS, releaseApi, newer, versionOf, latestVersion } = require("../update.js");

const NEW = releaseApi("simbio11/mneme");
const OLD = releaseApi("simbio11/simbio11.github.io");
function fakeFetch(table) {
  const asked = [];
  const fn = async (url, opts) => {
    asked.push(url);
    assert.equal(opts.headers.Accept, "application/vnd.github+json");
    const r = table[url];
    if (r instanceof Error) throw r;
    if (!r) return { ok: false, status: 404, json: async () => ({ message: "Not Found" }) };
    return { ok: true, status: 200, json: async () => r };
  };
  fn.asked = asked;
  return fn;
}

test("새 저장소를 먼저, 예전 저장소도 본다", () => {
  assert.deepEqual(REPOS, ["simbio11/mneme", "simbio11/simbio11.github.io"]);
  assert.equal(NEW, "https://api.github.com/repos/simbio11/mneme/releases/tags/mneme-desktop");
});

test("버전 비교", () => {
  assert.equal(newer("1.0.16", "1.0.9"), true);
  assert.equal(newer("1.0.9", "1.0.16"), false);
  assert.equal(newer("1.1.0", "1.0.99"), true);
  assert.equal(newer("1.0.15", "1.0.15"), false);
});

test("제목이나 설명에서 버전을 읽는다", () => {
  assert.equal(versionOf({ name: "Mneme 컴퓨터 앱 1.0.16" }), "1.0.16");
  assert.equal(versionOf({ name: "Mneme 컴퓨터 앱", body: "새 버전 1.0.17은 아래에서" }), "1.0.17");
  assert.equal(versionOf({ name: "버전 없음" }), null);
  assert.equal(versionOf(null), null);
});

test("새 저장소가 아직 없으면(404) 예전 저장소 버전", async () => {
  const f = fakeFetch({ [OLD]: { name: "Mneme 컴퓨터 앱 1.0.16" } });
  assert.equal(await latestVersion(f), "1.0.16");
  assert.deepEqual(f.asked, [NEW, OLD]);
});

test("둘 다 있으면 더 높은 버전", async () => {
  assert.equal(await latestVersion(fakeFetch({ [NEW]: { name: "Mneme 컴퓨터 앱 1.0.18" }, [OLD]: { name: "Mneme 컴퓨터 앱 1.0.16" } })), "1.0.18");
  assert.equal(await latestVersion(fakeFetch({ [NEW]: { name: "Mneme 컴퓨터 앱 1.0.18" }, [OLD]: { name: "옮겼어요 1.0.20" } })), "1.0.20");
});

test("한 곳이 막혀도 다른 곳을 본다, 둘 다 안 되면 null", async () => {
  assert.equal(await latestVersion(fakeFetch({ [NEW]: new Error("offline"), [OLD]: { name: "1.0.16" } })), "1.0.16");
  assert.equal(await latestVersion(fakeFetch({ [NEW]: new Error("offline"), [OLD]: new Error("offline") })), null);
});

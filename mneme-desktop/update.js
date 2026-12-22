// 새 버전 확인 — GitHub 릴리스 'mneme-desktop'의 제목(또는 설명)에 적힌 버전을 읽는다.
// Mneme는 게임이 함께 있는 simbio11.github.io 저장소에서 자기 저장소(simbio11/mneme)로 옮겨 간다.
// 옮기는 중에도, 옮긴 뒤에도 알림이 끊기지 않게 두 곳을 다 보고 더 높은 버전을 쓴다.
// (새 저장소가 아직 없으면 404라 건너뛴다)
const REPOS = ["simbio11/mneme", "simbio11/simbio11.github.io"];
const TAG = "mneme-desktop";

function releaseApi(repo) {
  return `https://api.github.com/repos/${repo}/releases/tags/${TAG}`;
}

// a가 b보다 새 버전이면 true ("1.0.16" > "1.0.9")
function newer(a, b) {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}

function versionOf(rel) {
  const m = /(\d+\.\d+\.\d+)/.exec(`${(rel && rel.name) || ""} ${(rel && rel.body) || ""}`);
  return m ? m[1] : null;
}

// fetchFn: Electron net.fetch 또는 fetch. 가장 높은 버전(없으면 null)
async function latestVersion(fetchFn, repos = REPOS) {
  let best = null;
  for (const repo of repos) {
    try {
      const res = await fetchFn(releaseApi(repo), { headers: { Accept: "application/vnd.github+json" } });
      if (!res.ok) continue;
      const v = versionOf(await res.json());
      if (v && (!best || newer(v, best))) best = v;
    } catch { /* 인터넷이 없거나 한 곳이 막혀도 다른 곳은 본다 */ }
  }
  return best;
}

module.exports = { REPOS, TAG, releaseApi, newer, versionOf, latestVersion };

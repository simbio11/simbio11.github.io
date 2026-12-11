// 고른 폴더에 메모를 .md 파일로 저장한다 (main.js가 쓴다. electron 없이 시험할 수 있게 따로 둔다)
// 파일 이름은 웹 화면이 정하지만, 고른 폴더 밖으로는 절대 못 나가게 여기서 한 번 더 막는다.
const path = require("node:path");
const fs = require("node:fs");

// 폴더 안의 파일 이름 하나만 받는다: 경로 기호·숨김 파일·.md가 아닌 이름은 거절
function safeName(name) {
  const n = String(name || "").normalize("NFC");
  if (!n || n.length > 200) return null;
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(n)) return null;
  if (n.startsWith(".") || !/\.md$/i.test(n) || n.trim() !== n) return null;
  if (path.basename(n) !== n) return null;
  return n;
}

function inside(dir, name) {
  const n = safeName(name);
  if (!dir || !n) return null;
  const root = path.resolve(dir);
  const target = path.resolve(root, n);
  return path.dirname(target) === root ? target : null;
}

async function folderInfo(dir) {
  if (!dir) return null;
  try {
    const st = await fs.promises.stat(dir);
    return { name: path.basename(dir) || dir, ok: st.isDirectory() };
  } catch {
    return { name: path.basename(dir) || dir, ok: false };
  }
}

// 덮어쓰기 중에 앱이 꺼져도 반쯤 쓴 파일이 남지 않게 임시 파일에 쓰고 이름을 바꾼다
async function writeIn(dir, name, text) {
  const target = inside(dir, name);
  if (!target) return { error: "파일 이름이 올바르지 않아요" };
  const info = await folderInfo(dir);
  if (!info || !info.ok) return { error: "연결한 폴더를 찾지 못했어요" };
  const tmp = path.join(path.dirname(target), `.mneme-${process.pid}-${Date.now()}.tmp`);
  try {
    await fs.promises.writeFile(tmp, String(text || ""), "utf8");
    await fs.promises.rename(tmp, target);
    return { ok: true };
  } catch (e) {
    try { await fs.promises.unlink(tmp); } catch { /* 없음 */ }
    return { error: "폴더에 저장하지 못했어요" };
  }
}

async function removeIn(dir, name) {
  const target = inside(dir, name);
  if (!target) return { error: "파일 이름이 올바르지 않아요" };
  try { await fs.promises.unlink(target); } catch { /* 이미 없음 */ }
  return { ok: true };
}

module.exports = { safeName, inside, folderInfo, writeIn, removeIn };

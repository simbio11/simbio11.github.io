// 웹 화면(../quickmemo)을 컴퓨터 앱 안(www)으로 복사한다
import { cpSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(dirname(fileURLToPath(import.meta.url)));
const src = join(here, "..", "quickmemo");
const dst = join(here, "www");
if (!existsSync(join(src, "index.html"))) throw new Error(`웹 화면이 없어요: ${src}`);
rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true, filter: (p) => !/[\\/](sw\.js|test)$/.test(p) });
console.log("웹 화면 복사:", src, "→", dst);

// 跑 tests/*.test.ts：自己列出文件再交给 node --test。
// 不用 `tsx --test tests/*.test.ts`：Windows 的 cmd 不会展开 *，Node 20 的 --test 也不认通配符。
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = readdirSync(join(root, "tests")).filter((name) => name.endsWith(".test.ts")).sort().map((name) => join("tests", name));
if (!files.length) {
  console.error("tests/ 里没有找到 *.test.ts");
  process.exit(1);
}
const result = spawnSync(process.execPath, ["--import", "tsx", "--test", ...files], { cwd: root, stdio: "inherit" });
process.exit(result.status ?? 1);

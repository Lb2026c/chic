// 手动清理「上传后从未被引用」的图片。
//   npm run assets:cleanup -- --dry-run              只列出，不删除
//   npm run assets:cleanup -- --older-than-hours=48  只处理创建超过 48 小时的图片（默认 24）
// 删除前建议先 npm run db:backup，并同时备份图片目录。
import { cleanupOrphanAssets } from "../lib/assets.js";
import { closeDatabase } from "./index.js";

async function main(): Promise<void> {
  const dryRun = process.argv.includes("--dry-run");
  const option = process.argv.find((arg) => arg.startsWith("--older-than-hours="));
  const hours = option ? Number(option.split("=")[1]) : 24;
  if (!Number.isFinite(hours) || hours < 1) throw new Error("--older-than-hours 必须是不小于 1 的数字");
  const result = await cleanupOrphanAssets({ olderThanMs: hours * 3_600_000, dryRun });
  console.log(`${dryRun ? "[预览] " : ""}检查 ${result.checked} 张超过 ${hours} 小时的图片，${dryRun ? "将清理" : "已清理"} ${result.removed.length} 张未被引用的图片`);
  for (const id of result.removed) console.log(`  ${id}`);
  if (result.failedFiles.length) console.warn(`有 ${result.failedFiles.length} 个文件删除失败，需要手动处理：${result.failedFiles.join(", ")}`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => closeDatabase());

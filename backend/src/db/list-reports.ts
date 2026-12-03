// 管理用：列出最近的举报，按时间从新到旧。处理办法：
//   npm run admin:delete-user -- <被举报人的 id> --yes     永久删除这个账号和他的全部数据
import { desc, eq } from "drizzle-orm";
import { closeDatabase, db } from "./index.js";
import { report, user } from "./schema.js";
import { REPORT_REASON_LABELS, type ReportReason } from "../services/moderation.js";

const rows = db.select().from(report).orderBy(desc(report.createdAt)).limit(50).all();
const name = (id: string) => db.select({ name: user.name }).from(user).where(eq(user.id, id)).get()?.name ?? "（已注销）";
if (!rows.length) console.log("没有举报记录");
for (const row of rows) {
  const reason = REPORT_REASON_LABELS[row.reason as ReportReason] ?? row.reason;
  console.log(`#${row.id}  ${row.createdAt.toISOString()}  ${row.kind}  ${reason}`);
  console.log(`   举报人 ${name(row.reporterId)} (${row.reporterId})  →  被举报人 ${name(row.targetUserId)} (${row.targetUserId})`);
  if (row.detail) console.log(`   补充说明：${row.detail}`);
  if (row.snapshot) console.log(`   当时的内容：${JSON.stringify(row.snapshot)}`);
}
closeDatabase();

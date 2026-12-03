// 管理用：永久删除一个账号和他名下的全部数据（含图片文件）。不可恢复，必须加 --yes。
//   npm run admin:delete-user -- <用户 id> --yes
import { closeDatabase } from "./index.js";
import { deleteUserAccount } from "../lib/account.js";

const id = process.argv[2];
if (!id || id.startsWith("--")) { console.error("用法：npm run admin:delete-user -- <用户 id> --yes"); process.exit(1); }
if (!process.argv.includes("--yes")) { console.error("这会永久删除该账号的全部数据，确认的话请加上 --yes"); process.exit(1); }
const result = await deleteUserAccount(id);
console.log(result.deleted ? `已删除，图片文件 ${result.files} 个（失败 ${result.filesFailed} 个）` : "没有找到这个账号");
closeDatabase();

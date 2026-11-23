// 冒烟测试：node scripts/smoke.mjs （需先 npm run dev 启动服务）
// 用文件承载中文，避免 Windows shell 命令行转码问题。
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const ORIGIN = process.env.FRONTEND_ORIGIN ?? "http://localhost:5173";
let pass = 0;
let fail = 0;

function check(name, cond) {
  if (cond) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    console.log(`  ✗ ${name}`);
  }
}

async function json(path, opts = {}) {
  const headers = { origin: ORIGIN, ...(opts.headers ?? {}) };
  const r = await fetch(BASE + path, { ...opts, headers });
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
}

const jar = {};
function cookieHeader() {
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
}
function saveCookies(headers) {
  const sc = headers.getSetCookie?.() ?? [];
  for (const c of sc) {
    const [pair] = c.split(";");
    const idx = pair.indexOf("=");
    jar[pair.slice(0, idx)] = pair.slice(idx + 1);
  }
}

console.log("「穿对」后端冒烟测试\n");

// 健康检查
{
  const { body } = await json("/api/v1/health");
  check("健康检查 code=0", body?.code === 0 && body.data.status === "up");
  check("响应包含 traceId", typeof body?.traceId === "string" && body.traceId.length > 0);
}

// 场景
{
  const { body } = await json("/api/v1/scenes");
  check("场景列表 10 个", body?.code === 0 && body.data.length === 10);
  const fin = body.data.find((s) => s.code === "interview_finance");
  check("金融面试正式度=4", fin?.formality === 4);
  check("金融面试权重 scene_fit=0.32", fin?.weightConfig?.scene_fit === 0.32);
  const detail = await json("/api/v1/scenes/interview_finance");
  check("场景详情禁忌 3 条", detail.body?.data?.taboos?.length === 3);
  const missing = await json("/api/v1/scenes/nope");
  check("不存在场景返回 40401", missing.body?.code === 40401);
}

// 游客登录 + 会话
{
  const r = await fetch(BASE + "/api/v1/auth/guest", { method: "POST", headers: { origin: ORIGIN } });
  saveCookies(r.headers);
  const g = await r.json();
  check("游客登录 isAnonymous=true", g?.user?.isAnonymous === true);
  const me = await json("/api/v1/auth/me", { headers: { cookie: cookieHeader() } });
  check("游客会话 /auth/me 命中", me.body?.code === 0 && me.body.data.id === g.user.id);
}

// 未登录拦截
{
  const me = await json("/api/v1/auth/me");
  check("未登录 /auth/me 返回 40101", me.body?.code === 40101);
}

// 邮箱注册（中文昵称）+ 登录
{
  const email = `smoke_${Date.now()}@chic.dev`;
  const name = "张三同学";
  const up = await fetch(BASE + "/api/auth/sign-up/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ name, email, password: "test12345678" }),
  });
  saveCookies(up.headers);
  const upBody = await up.json();
  check("邮箱注册成功", up.status === 200 && upBody?.user?.email === email);
  check("中文昵称正确存储", upBody?.user?.name === name);
  const me = await json("/api/v1/auth/me", { headers: { cookie: cookieHeader() } });
  check("登录用户 /auth/me 昵称正确", me.body?.data?.name === name);
}

// 天气降级
{
  const { body } = await json("/api/v1/weather/forecast");
  const d = body?.data;
  check("天气 code=0", body?.code === 0);
  check("天气状态明确", ["live", "stale", "unavailable"].includes(d?.source));
  check("天气来源与温度字段一致", d?.source === "unavailable" ? d.tempMin === null && d.band === null : typeof d?.band?.layers === "string" && d.band.items.length > 0);
  check("穿衣理由文案存在", typeof d?.reason === "string" && d.reason.length > 0);
}

// 404
{
  const r = await json("/api/v1/nope");
  check("未知接口返回 40401", r.body?.code === 40401);
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);
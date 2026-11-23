import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-integration-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "integration-test-secret-1234567890-abcdef";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = "http://localhost:5173";
  process.env.UPLOAD_DIR = join(directory, "uploads");
  await import("../src/db/migrate.js");
  database = await import("../src/db/index.js");
  const { scene } = await import("../src/db/schema.js");
  const scenes = (await import("../src/db/seeds/scenes.json", { with: { type: "json" } })).default;
  const { eq } = await import("drizzle-orm");
  for (const item of scenes) database.db.insert(scene).values({ code: item.code, name: item.name, category: item.category, formality: item.formality, description: item.description ?? null, bundleCode: item.bundleCode ?? null, sourceRef: item.sourceRef ?? null, sort: item.sort ?? 0, status: 1, requiredItems: item.requiredItems ?? [], forbiddenItems: item.forbiddenItems ?? [], palette: item.palette ?? [], taboos: item.taboos ?? [], questions: item.questions ?? [], weightConfig: item.weightConfig ?? null }).onConflictDoUpdate({ target: scene.code, set: { status: 1 } }).run();
  void eq;
  const { createApp } = await import("../src/app.js");
  const app = createApp();
  appServer = app.listen(0);
  await new Promise<void>((resolve) => appServer.once("listening", resolve));
  const address = appServer.address();
  if (!address || typeof address === "string") throw new Error("No test address");
  baseUrl = `http://127.0.0.1:${address.port}`;
  process.env.BETTER_AUTH_URL = baseUrl;
});

after(async () => {
  if (appServer) await new Promise<void>((resolve, reject) => appServer.close((error) => error ? reject(error) : resolve()));
  database?.closeDatabase();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function request(path: string, options: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const text = await response.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = undefined; }
  return { response, body, text, cookies: response.headers.getSetCookie() };
}

function cookieHeader(cookies: string[]) { return cookies.map((value) => value.split(";", 1)[0]).join("; "); }
const origin = "http://localhost:5173";

test("migrations, readiness, authenticated wardrobe, recommendation, outfits, isolation and CSRF", async () => {
  const ready = await request("/api/v1/health/ready");
  assert.equal(ready.response.status, 200);
  const firstGuest = await request("/api/v1/auth/guest", { method: "POST", headers: { Origin: origin } });
  assert.equal(firstGuest.response.status, 200);
  assert.ok(firstGuest.cookies.some((value) => value.toLowerCase().startsWith("better-auth.session_token=")) || firstGuest.cookies.length > 0);
  const firstCookie = cookieHeader(firstGuest.cookies);
  const me = await request("/api/v1/auth/me", { headers: { Cookie: firstCookie } });
  assert.equal(me.response.status, 200);
  assert.equal(me.body.data.isAnonymous, true);

  const pixelPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwYMEAoAU7oL9W/sIDEAAAAASUVORK5CYII=", "base64");
  const uploaded = await request("/api/v1/assets", { method: "POST", headers: { Origin: origin, Cookie: firstCookie, "Content-Type": "image/png" }, body: pixelPng });
  assert.equal(uploaded.response.status, 201, uploaded.text);
  const image = await request(uploaded.body.data.url, { headers: { Cookie: firstCookie } });
  assert.equal(image.response.status, 200);
  assert.equal(image.response.headers.get("content-type"), "image/jpeg");
  const item = await request("/api/v1/wardrobe/items", { method: "POST", headers: { Origin: origin, Cookie: firstCookie, "Content-Type": "application/json" }, body: JSON.stringify({ category: "top", subCategory: "衬衫", seasons: ["autumn"], imageUrl: uploaded.body.data.url }) });
  assert.equal(item.response.status, 201, item.text);
  const listing = await request("/api/v1/wardrobe/items", { headers: { Cookie: firstCookie } });
  assert.equal(listing.body.data.total, 1);

  const recommendation = await request("/api/v1/recommendations", { method: "POST", headers: { Origin: origin, Cookie: firstCookie, "Content-Type": "application/json" }, body: JSON.stringify({ sceneCode: "interview_tech", temperature: 12 }) });
  assert.equal(recommendation.response.status, 200, recommendation.text);
  assert.equal(recommendation.body.data.recommendations.length > 0, true);
  const finance = await request("/api/v1/recommendations", { method: "POST", headers: { Origin: origin, Cookie: firstCookie, "Content-Type": "application/json" }, body: JSON.stringify({ sceneCode: "interview_finance", temperature: 28, answers: { companyType: "外资", round: "HR 初面", city: "一线" } }) });
  assert.equal(finance.response.status, 200, finance.text);
  assert.deepEqual(finance.body.data.recordedAnswers.map((answer: { key: string; usedForRanking: boolean }) => [answer.key, answer.usedForRanking]), [["companyType", false], ["round", false], ["city", false]]);
  assert.equal(finance.body.data.usedAnswers.length, 0);
  assert.ok(finance.body.data.recommendations[0].checks.some((check: { ruleId: string }) => check.ruleId === "slot.outerwear"));
  const dateScene = await request("/api/v1/recommendations", { method: "POST", headers: { Origin: origin, Cookie: firstCookie, "Content-Type": "application/json" }, body: JSON.stringify({ sceneCode: "first_date", temperature: 20, answers: { venue: "户外" } }) });
  assert.equal(dateScene.response.status, 200, dateScene.text);
  assert.equal(dateScene.body.data.usedAnswers[0].value, "户外");
  const invalidAnswer = await request("/api/v1/recommendations", { method: "POST", headers: { Origin: origin, Cookie: firstCookie, "Content-Type": "application/json" }, body: JSON.stringify({ sceneCode: "first_date", answers: { venue: "办公室" } }) });
  assert.equal(invalidAnswer.response.status, 400);
  const badReplacement = await request("/api/v1/recommendations", { method: "POST", headers: { Origin: origin, Cookie: firstCookie, "Content-Type": "application/json" }, body: JSON.stringify({ sceneCode: "interview_tech", replacement: { baseItemIds: [item.body.data.id], targetItemId: item.body.data.id + 10_000 } }) });
  assert.equal(badReplacement.response.status, 400);
  const missingBase = await request("/api/v1/recommendations", { method: "POST", headers: { Origin: origin, Cookie: firstCookie, "Content-Type": "application/json" }, body: JSON.stringify({ sceneCode: "interview_tech", replacement: { baseItemIds: [item.body.data.id + 10_000], targetItemId: item.body.data.id + 10_000 } }) });
  assert.equal(missingBase.response.status, 404);
  const sceneRow = database.db.select().from(database.schema.scene).all().find((row) => row.code === "interview_tech")!;
  const outfit = await request("/api/v1/outfits", { method: "POST", headers: { Origin: origin, Cookie: firstCookie, "Content-Type": "application/json" }, body: JSON.stringify({ name: "测试搭配", sceneId: sceneRow.id, itemIds: [item.body.data.id] }) });
  assert.equal(outfit.response.status, 201, outfit.text);

  const promotion = await request("/api/auth/sign-up/email", { method: "POST", headers: { Origin: origin, Cookie: firstCookie, "Content-Type": "application/json" }, body: JSON.stringify({ name: "Promoted", email: "promoted@example.test", password: "test-password-1234" }) });
  assert.equal(promotion.response.status, 200, promotion.text);
  const promotedCookie = cookieHeader(promotion.cookies);
  const promoted = await request("/api/v1/wardrobe/items", { headers: { Cookie: promotedCookie } });
  assert.equal(promoted.body.data.total, 1, "guest inventory must transfer to the registered user");

  const foreignGuest = await request("/api/v1/auth/guest", { method: "POST", headers: { Origin: origin } });
  const foreignCookie = cookieHeader(foreignGuest.cookies);
  const denied = await request(`/api/v1/wardrobe/items/${item.body.data.id}`, { headers: { Cookie: foreignCookie } });
  assert.equal(denied.response.status, 404);
  const csrf = await request("/api/v1/wardrobe/items", { method: "POST", headers: { Cookie: promotedCookie, "Content-Type": "application/json" }, body: JSON.stringify({ category: "top" }) });
  assert.equal(csrf.response.status, 403);
});

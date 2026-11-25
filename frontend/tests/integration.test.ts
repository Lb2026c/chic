import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

// The bridge supplies the URL resolution and cookie jar that a browser provides to fetch.
test("frontend services complete a real backend flow with isolated SQLite", async () => {
  const directory = await mkdtemp(join(tmpdir(), "chic-frontend-api-"));
  const originalFetch = globalThis.fetch;
  const originalUni = (globalThis as any).uni;
  let closeDatabase: (() => void) | undefined;
  let server: import("node:http").Server | undefined;
  try {
    Object.assign(process.env, {
      NODE_ENV: "test", DATABASE_URL: join(directory, "test.db"), UPLOAD_DIR: join(directory, "uploads"),
      BETTER_AUTH_SECRET: "frontend-integration-secret-1234567890abcdef",
      BETTER_AUTH_URL: "http://localhost:3000", FRONTEND_ORIGIN: "http://localhost:5174",
      QWEATHER_API_KEY: "", QWEATHER_API_HOST: "",
    });
    const requireBackend = createRequire(new URL("../../backend/package.json", import.meta.url));
    const Database = requireBackend("better-sqlite3");
    const sqlite = new Database(process.env.DATABASE_URL);
    sqlite.exec((await readFile(new URL("../../backend/drizzle/0000_baseline.sql", import.meta.url), "utf8")).replaceAll("--> statement-breakpoint", ""));
    sqlite.close();
    const database = await import("../../backend/src/db/index.js");
    closeDatabase = database.closeDatabase;
    const seeds = JSON.parse(await readFile(new URL("../../backend/src/db/seeds/scenes.json", import.meta.url), "utf8"));
    for (const value of seeds) database.db.insert(database.schema.scene).values(value).run();
    const { createApp } = await import("../../backend/src/app.js");
    server = createApp().listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server!.once("listening", resolve));
    const address = server.address() as import("node:net").AddressInfo;
    const base = `http://127.0.0.1:${address.port}`;
    let cookie = "";
    (globalThis as any).uni = { $emit() {}, getStorageSync: () => "", removeStorageSync() {} };
    globalThis.fetch = async (input, init) => {
      if (String(input).startsWith("blob:")) return originalFetch(input, init);
      const headers = new Headers(init?.headers);
      headers.set("Origin", "http://localhost:5174");
      if (cookie) headers.set("Cookie", cookie);
      const response = await originalFetch(new URL(String(input), base), { ...init, headers });
      const updates = response.headers.getSetCookie();
      if (updates.length) {
        const jar = new Map(cookie.split("; ").filter(Boolean).map((pair) => { const index = pair.indexOf("="); return [pair.slice(0, index), pair.slice(index + 1)]; }));
        for (const value of updates) { const pair = value.split(";", 1)[0]; const index = pair.indexOf("="); jar.set(pair.slice(0, index), pair.slice(index + 1)); }
        cookie = [...jar].map(([key, value]) => `${key}=${value}`).join("; ");
      }
      return response;
    };
    const auth = await import("../src/services/auth.js");
    const wardrobe = await import("../src/services/wardrobe.js");
    const outfits = await import("../src/services/outfits.js");
    const scenes = await import("../src/services/scenes.js");
    const recommendations = await import("../src/services/recommendations.js");
    const assets = await import("../src/services/assets.js");
    const weather = await import("../src/services/weather.js");

    assert.ok((await auth.guestLogin()).isAnonymous);
    const guest = await auth.currentUser();
    assert.ok(guest.id);
    const unavailable = await weather.getForecast();
    assert.equal(unavailable.source, "unavailable");
    const allScenes = await scenes.listScenes();
    const target = allScenes.find((scene) => scene.code === "daily_commute")!;
    const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwYMEAoAU7oL9W/sIDEAAAAASUVORK5CYII=", "base64");
    const sourceUrl = URL.createObjectURL(new Blob([pixel], { type: "image/png" }));
    let asset: Awaited<ReturnType<typeof assets.uploadImage>>;
    try { asset = await assets.uploadImage(sourceUrl, "image/png"); } finally { URL.revokeObjectURL(sourceUrl); }
    const item = await wardrobe.createItem({ category: "top", subCategory: "衬衫", imageUrl: asset.url, seasons: ["autumn"] });
    await wardrobe.updateItem(item.id, { colorName: "白色", material: "棉", styleTags: ["简约"], brand: "Wardrobe 100%" });
    const list = await wardrobe.listItems();
    assert.equal(list.total, 1);
    assert.equal(list.items[0].colorName, "白色");
    for (const q of ["白色", "棉", "简约", "100%", "wardrobe"]) {
      assert.equal((await wardrobe.listItems(1, 50, { q })).total, 1, `search should match ${q}`);
    }
    assert.equal((await wardrobe.listItems(1, 50, { category: "top", season: "autumn", q: "白色" })).total, 1);
    assert.equal((await wardrobe.listItems(1, 50, { season: "summer" })).total, 0);
    assert.equal((await wardrobe.listItems(1, 50, { q: "_" })).total, 0, "underscore must be literal");
    assert.equal((await wardrobe.listItems(1, 50, { q: "白色 衬衫" })).total, 1, "multiple keywords are ANDed");
    assert.equal((await wardrobe.listItems(1, 50, { group: "upper" })).total, 1);
    assert.equal((await wardrobe.listItems(1, 50, { group: "shoes" })).total, 0);
    assert.equal((await wardrobe.listItems(1, 50, { color: "白" })).total, 1);
    assert.equal((await wardrobe.listItems(1, 50, { sort: "name" })).total, 1);
    const facets = await wardrobe.getFacets();
    assert.equal(facets.total, 1);
    assert.equal(facets.groups.upper, 1);
    assert.deepEqual(facets.styles, [{ name: "简约", count: 1 }]);
    const duplicates = await wardrobe.findDuplicates({ category: "top", subCategory: "衬衫", colorName: "白色" });
    assert.equal(duplicates.length, 1);
    assert.equal(duplicates[0].item.id, item.id);
    assert.equal((await wardrobe.findDuplicates({ category: "top", subCategory: "衬衫", colorName: "黑色" })).length, 0);
    const advice = await recommendations.createRecommendations(target.code, 19);
    assert.ok(advice.recommendations.some((value) => value.itemIds.includes(item.id)));
    const saved = await outfits.saveOutfit([item.id], "服务集成搭配", target.id);
    assert.equal((await outfits.listOutfits()).items[0].name, "服务集成搭配");
    await outfits.updateOutfit(saved.id, { name: "更新后的搭配", itemIds: [item.id] });
    assert.equal((await outfits.getOutfit(saved.id)).name, "更新后的搭配");
    const detail = await outfits.getOutfit(saved.id);
    assert.equal(detail.items?.length, 1);
    assert.equal(detail.items?.[0].snapshot.subCategory, "衬衫");
    assert.equal((await wardrobe.listItemOutfits(item.id)).total, 1);
    assert.equal((await wardrobe.listItems(1, 50, { unused: true })).total, 0, "已加入搭配的衣物不算「还没搭配过」");
    assert.equal((await wardrobe.listItems()).items[0].outfitCount, 1);
    await assert.rejects(() => wardrobe.archiveItem(item.id), /搭配/);
    await auth.signUp("正式账号", "frontend@example.test", "test-password-1234");
    assert.equal((await auth.currentUser()).isAnonymous, false);
    assert.equal((await wardrobe.listItems()).total, 1);
    const previousCookie = cookie;
    cookie = "";
    await auth.guestLogin();
    assert.equal((await wardrobe.listItems()).total, 0);
    await assert.rejects(() => outfits.saveOutfit([item.id], "不能引用他人衣物"), /衣物不存在/);
    cookie = previousCookie;
    await outfits.removeOutfit(saved.id);
    await wardrobe.archiveItem(item.id);
    assert.equal((await wardrobe.listItems()).total, 0);
    assert.equal((await wardrobe.listItems(1, 50, { status: "archived" })).total, 1);
    await assert.rejects(() => wardrobe.deleteItemPermanently(item.id + 1), /不存在/);
    await wardrobe.restoreItem(item.id);
    assert.equal((await wardrobe.listItems()).total, 1);
    const batch = await wardrobe.batchItems("archive", [item.id]);
    assert.deepEqual(batch.succeeded, [item.id]);
    await wardrobe.deleteItemPermanently(item.id);
    assert.equal((await wardrobe.listItems(1, 50, { status: "archived" })).total, 0);
  } finally {
    globalThis.fetch = originalFetch;
    (globalThis as any).uni = originalUni;
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    closeDatabase?.();
    await rm(directory, { recursive: true, force: true });
  }
});

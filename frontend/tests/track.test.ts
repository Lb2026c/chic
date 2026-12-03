import assert from "node:assert/strict";
import { test } from "node:test";
import { FEATURES } from "../src/utils/features";
import { SHARE_IMAGE, shareMessage } from "../src/utils/share";
import { cleanParams, EVENTS, track, type EventName } from "../src/utils/track";

test("埋点：只留事件允许的参数，数字取整、布尔变 0/1、字符串截到 16 个字，别的丢掉", () => {
  assert.deepEqual(cleanParams("daily_shown", { source: "wardrobe", extra: "不该带" }), { source: "wardrobe" });
  assert.deepEqual(cleanParams("item_added", { count: 3.7 }), { count: 4 });
  assert.deepEqual(cleanParams("cutout_check", { ok: true }), { ok: 1 });
  assert.deepEqual(cleanParams("cutout_check", { ok: false }), { ok: 0 });
  assert.deepEqual(cleanParams("daily_worn", { source: "一二三四五六七八九十一二三四五六七八九十" }), { source: "一二三四五六七八九十一二三四五六" });
  assert.deepEqual(cleanParams("item_added", { count: Number.NaN }), {}, "无效数字不发");
  assert.deepEqual(cleanParams("daily_shown", { source: { nested: 1 } }), {}, "对象不发");
  assert.deepEqual(cleanParams("daily_shown", { source: "" }), {}, "空字符串不发");
  assert.deepEqual(cleanParams("figure_body_saved", { heightCm: 170, weightKg: 60 }), {}, "身高体重这类个人数据绝不外发");
  assert.deepEqual(cleanParams("daily_shown"), {});
});

test("埋点：事件名固定，参数名里没有任何个人信息的字眼；track 在没有微信环境时不会出错", () => {
  assert.ok(Object.keys(EVENTS).length >= 5);
  for (const params of Object.values(EVENTS)) for (const name of params as readonly string[]) assert.doesNotMatch(name, /height|weight|name|phone|openid|user|item|color|image/i);
  assert.doesNotThrow(() => track("daily_shown", { source: "generic" }));
  assert.doesNotThrow(() => track("not_an_event" as EventName));
});

test("分享：带本地封面图，标题限长，路径去掉开头的斜杠，没标题时用默认的", () => {
  const message = shareMessage("今天 8° 穿什么", "/pages/home/index");
  assert.deepEqual(message, { title: "今天 8° 穿什么", path: "pages/home/index", imageUrl: SHARE_IMAGE });
  assert.ok(SHARE_IMAGE.startsWith("/static/"), "必须是小程序包内的静态图");
  assert.equal(shareMessage("字".repeat(60), "pages/x").title.length, 28);
  assert.equal(shareMessage("   ", "pages/x").title, "一橱晴好：今天穿什么");
});

test("功能开关：共享衣橱和衣物价值上线初期先关着", () => {
  assert.equal(FEATURES.share, false);
  assert.equal(FEATURES.value, false);
});

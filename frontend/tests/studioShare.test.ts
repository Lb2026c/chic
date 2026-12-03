import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeLook, encodeLook, sharePath } from "../src/utils/studioShare";

test("转发链接：编码再解码得到同一套", () => {
  const look = { top: { type: "衬衫", color: "白色" }, bottom: { type: "西裤", color: "黑色" }, shoes: { type: "皮鞋", color: "黑色" } };
  assert.deepEqual(decodeLook(encodeLook(look)), look);
  assert.deepEqual(decodeLook(encodeURIComponent(encodeLook(look))), look, "被 URL 编码过的也认得");
  assert.equal(encodeLook({}), "");
});

test("转发链接：只款式或只颜色也保留；没有内容的件不出现", () => {
  const text = encodeLook({ top: { type: "衬衫", color: "" }, bottom: { type: "", color: "黑色" }, shoes: { type: "", color: "" } });
  assert.equal(text, "top~衬衫~|bottom~~黑色");
  assert.deepEqual(decodeLook(text), { top: { type: "衬衫", color: "" }, bottom: { type: "", color: "黑色" } });
});

test("转发链接：不认识的类别、款式、颜色一律丢掉，不会变成别的东西", () => {
  assert.deepEqual(decodeLook("hat~礼帽~黑色"), {});
  assert.deepEqual(decodeLook("top~<script>~白色"), { top: { type: "", color: "白色" } });
  assert.deepEqual(decodeLook("top~衬衫~不存在的颜色"), { top: { type: "衬衫", color: "" } });
  assert.deepEqual(decodeLook("top~~"), {});
  assert.deepEqual(decodeLook("%E0%A4%A"), {}, "坏掉的编码不抛错");
  assert.deepEqual(decodeLook(""), {});
  assert.deepEqual(decodeLook("x".repeat(5000)), {}, "太长直接不要");
  assert.deepEqual(decodeLook(undefined as unknown as string), {});
});

test("转发链接：连衣裙和上装下装二选一；一次最多五件", () => {
  const mixed = decodeLook("top~衬衫~白色|bottom~西裤~黑色|dress~连衣裙~米色");
  assert.deepEqual(Object.keys(mixed), ["dress"]);
  const many = decodeLook(Array.from({ length: 20 }, () => "top~衬衫~白色").join("|"));
  assert.deepEqual(Object.keys(many), ["top"]);
});

test("转发路径：带上场合；没选场合就不带；中文会被编码", () => {
  const path = sharePath({ top: { type: "衬衫", color: "白色" } }, "interview_finance");
  assert.ok(path.startsWith("pages/studio/index?look="));
  assert.ok(path.includes("&scene=interview_finance"));
  assert.ok(!/[\u4e00-\u9fff]/.test(path), "路径里不应有没编码的中文");
  assert.ok(!sharePath({}, "").includes("scene="));
});

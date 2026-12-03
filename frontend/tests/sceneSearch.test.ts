import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Scene } from "../src/types/api";
import { FALLBACK_SCENES, SCENE_ALIAS_CODES, SCENE_GROUPS, searchScenes } from "../src/utils/sceneSearch";

const seeds = JSON.parse(readFileSync(new URL("../../backend/src/db/seeds/scenes.json", import.meta.url), "utf8")) as Array<Record<string, unknown>>;
const scenes = seeds.map((seed, index) => ({ id: index + 1, questions: [], taboos: [], ...seed })) as unknown as Scene[];
const first = (query: string) => searchScenes(scenes, query)[0]?.code;

test("场合搜索：没有关键词时原样返回全部", () => {
  assert.deepEqual(searchScenes(scenes, "").map((scene) => scene.code), scenes.map((scene) => scene.code));
  assert.equal(searchScenes(scenes, "   ").length, scenes.length);
});

test("场合搜索：常见说法能找到对应场合", () => {
  assert.equal(first("相亲"), "blind_date");
  assert.equal(first("海边"), "beach_vacation");
  assert.equal(first("下雨"), "rainy_day");
  assert.equal(first("露营"), "camping");
  assert.equal(first("见家长"), "meet_parents");
  assert.equal(first("年会"), "annual_party");
  assert.equal(first("滑雪"), "ski_trip");
  assert.ok(searchScenes(scenes, "面试").slice(0, 3).some((scene) => scene.code.startsWith("interview")));
});

test("场合搜索：输入一整句话也能找到最接近的", () => {
  assert.equal(first("我要去海边玩"), "beach_vacation");
  assert.equal(first("明天下雨怎么穿"), "rainy_day");
  assert.ok(searchScenes(scenes, "周末去看展").slice(0, 2).some((scene) => scene.code === "museum_cafe"), "周末和看展都沾边，前两个里要有看展");
});

test("场合搜索：搜不到的返回空，备选场合都存在", () => {
  assert.deepEqual(searchScenes(scenes, "zzzzqqq"), []);
  for (const code of FALLBACK_SCENES) assert.ok(scenes.some((scene) => scene.code === code), `备选场合 ${code} 不存在`);
});

test("场合：数量够多，分类都在分组里，每个都写了同义词，名称不重复，搜名称一定找得到自己", () => {
  assert.ok(scenes.length >= 40, `只有 ${scenes.length} 个`);
  const groups = new Set<string>(SCENE_GROUPS.map((group) => group.key));
  for (const scene of scenes) {
    assert.ok(groups.has(scene.category), `${scene.code} 的分类 ${scene.category} 不在分组里`);
    assert.ok(SCENE_ALIAS_CODES.includes(scene.code), `${scene.code} 没有写同义词`);
    assert.ok(searchScenes(scenes, scene.name).some((entry) => entry.code === scene.code), `搜「${scene.name}」找不到自己`);
  }
  assert.equal(new Set(scenes.map((scene) => scene.name)).size, scenes.length);
  assert.deepEqual(SCENE_ALIAS_CODES.filter((code) => !scenes.some((scene) => scene.code === code)), [], "同义词里有不存在的场合");
});

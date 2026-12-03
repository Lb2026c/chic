import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bmiOf, bodyTips, buildLabelOf, clampBody, DEFAULT_BODY, figureBuild, headTopRatio, heightScaleOf, lookTips, summaryOf, widthScaleOf,
  type BodyProfile,
} from "../src/utils/bodyProfile";
import { figureSvg, type Look } from "../src/utils/mannequin";

const person = (heightCm: number, weightKg: number, gender: BodyProfile["gender"] = "any"): BodyProfile => ({ heightCm, weightKg, gender });

test("体型：输入都会被收进范围，不是数字就用默认值", () => {
  assert.deepEqual(clampBody(undefined), DEFAULT_BODY);
  assert.deepEqual(clampBody(null), DEFAULT_BODY);
  assert.deepEqual(clampBody({ heightCm: 300, weightKg: 5, gender: "female" }), person(200, 35, "female"));
  assert.deepEqual(clampBody({ heightCm: Number.NaN, weightKg: "70" as unknown as number, gender: "x" as never }), DEFAULT_BODY);
  assert.deepEqual(clampBody({ heightCm: 170.6, weightKg: 62.4 }), person(171, 62));
});

test("体型：BMI、人台宽度、身高缩放", () => {
  assert.ok(Math.abs(bmiOf(person(170, 62.4)) - 21.59) < 0.02);
  assert.equal(widthScaleOf(10), 0.8);
  assert.equal(widthScaleOf(60), 1.68);
  assert.ok(Math.abs(widthScaleOf(21.5) - 1) < 0.001);
  let previous = 0;
  for (let bmi = 14; bmi <= 45; bmi += 0.5) {
    const width = widthScaleOf(bmi);
    assert.ok(width >= previous, `BMI ${bmi} 处不是递增的`);
    previous = width;
  }
  assert.equal(heightScaleOf(140), 0.74);
  assert.equal(heightScaleOf(200), 1);
  assert.equal(heightScaleOf(100), 0.74);
  assert.equal(heightScaleOf(250), 1);
  assert.ok(heightScaleOf(150) < heightScaleOf(180));
});

test("体型：figureBuild——女性略窄、男性略宽，性别会传给人台", () => {
  const any = figureBuild(person(165, 55));
  const female = figureBuild(person(165, 55, "female"));
  const male = figureBuild(person(165, 55, "male"));
  assert.ok(any.heightScale > 0.74 && any.heightScale < 1);
  assert.ok(female.widthScale < any.widthScale && any.widthScale < male.widthScale);
  assert.equal(female.gender, "female");
});

test("体型：同样的人，高矮胖瘦的差别要大到能看出来", () => {
  const short = figureBuild(person(150, 45, "female"));
  const tall = figureBuild(person(185, 85, "male"));
  assert.ok(tall.heightScale - short.heightScale >= 0.12, "高矮差距太小");
  assert.ok(tall.widthScale - short.widthScale >= 0.25, "胖瘦差距太小");
  // 180cm / 80kg 和默认的 165cm / 55kg 比，宽度至少差 10%
  assert.ok(figureBuild(person(180, 80)).widthScale / figureBuild(person(165, 55)).widthScale >= 1.1);
  // 身高线在头顶：越高，线越靠上
  assert.ok(headTopRatio(1) < headTopRatio(0.74));
  assert.ok(headTopRatio(1) >= 0 && headTopRatio(0.74) < 0.5);
});

test("体型：体型分类和摘要", () => {
  assert.equal(buildLabelOf(person(170, 50)), "slim");
  assert.equal(buildLabelOf(person(170, 62)), "balanced");
  assert.equal(buildLabelOf(person(170, 75)), "sturdy");
  assert.equal(buildLabelOf(person(170, 90)), "full");
  assert.equal(summaryOf(person(165, 55)), "165 cm · 55 kg");
});

test("体型：通用建议——每个身高体重都有 2 到 4 条，不重复，没有评价式的词", () => {
  for (const height of [140, 157, 158, 165, 171, 172, 200]) {
    for (const weight of [35, 45, 55, 70, 90, 130]) {
      const tips = bodyTips(person(height, weight));
      assert.ok(tips.length >= 2 && tips.length <= 4, `${height}/${weight}：${tips.length} 条`);
      assert.equal(new Set(tips).size, tips.length);
      assert.ok(tips.every((text) => text.length > 6 && !/胖|丑|肥|难看/.test(text)), `${height}/${weight} 有不合适的用词`);
    }
  }
  assert.ok(bodyTips(person(150, 45)).some((text) => text.includes("娇小")));
  assert.ok(bodyTips(person(180, 70)).some((text) => text.includes("高挑")));
});

test("体型：针对这身搭配的提示——有可说的才说，最多两条", () => {
  const short = person(152, 48, "female");
  assert.ok(lookTips({ outerwear: { type: "大衣" } }, short).some((text) => text.includes("偏长")));
  assert.ok(lookTips({ bottom: { type: "阔腿裤" } }, short).some((text) => text.includes("高腰")));
  assert.ok(lookTips({ dress: { type: "长裙" } }, short).some((text) => text.includes("不拖地")));
  assert.deepEqual(lookTips({}, short), []);
  assert.deepEqual(lookTips({ outerwear: { type: "大衣" } }, person(175, 62)), []);
  assert.deepEqual(lookTips({ outerwear: { color: "黑色" } }, short), [], "只选了颜色、没选款式时不说款式相关的话");
  const everything: Look = { outerwear: { type: "大衣" }, bottom: { type: "阔腿裤" }, dress: { type: "长裙" } };
  assert.ok(lookTips(everything, short).length <= 2);
});

test("体型：传给人台后，不同身高体重画出来不一样，而且都是合法的 SVG", () => {
  const look: Look = { top: { type: "T恤", color: "白色" }, bottom: { type: "牛仔裤", color: "蓝色" }, shoes: { type: "板鞋" } };
  const drawn = [person(150, 42, "female"), person(165, 55), person(185, 100, "male"), person(200, 130, "male"), person(140, 35, "female")].map((body) => figureSvg(look, figureBuild(body)));
  assert.equal(new Set(drawn).size, drawn.length);
  for (const svg of drawn) {
    assert.equal((svg.match(/<g[ >]/g) ?? []).length, (svg.match(/<\/g>/g) ?? []).length);
    assert.ok(!/NaN|undefined|Infinity/.test(svg));
    assert.ok([...svg].every((char) => char.charCodeAt(0) < 128));
    assert.ok(svg.includes('data-g="top:tee"'));
  }
});

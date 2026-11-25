// 面料保养提示：按已填的面料/名称里的关键词匹配，只给常识性建议，不联网。
export interface CareTip { name: string; wash: string; dry: string; store: string }

const tips: Array<{ match: RegExp; tip: CareTip }> = [
  { match: /羊绒|开司米|羊毛|毛呢|呢子|大衣/, tip: { name: "羊毛 / 羊绒", wash: "冷水手洗或干洗，用中性洗涤剂，不要拧", dry: "平铺阴干，不要吊挂（会变形）", store: "叠放，放防虫剂，不要压重物" } },
  { match: /真丝|丝绸|桑蚕丝|缎/, tip: { name: "真丝", wash: "冷水轻柔手洗或干洗，不要用漂白剂", dry: "阴凉处晾干，避免暴晒和拧干", store: "用透气防尘袋吊挂，别放樟脑丸" } },
  { match: /羽绒|鹅绒|鸭绒/, tip: { name: "羽绒", wash: "少洗；脏了局部清洁，整件洗用专用洗涤剂", dry: "阴干后拍打蓬松，或低温烘干加干净网球", store: "季末洗净晾透，宽松挂放，不要长期压缩" } },
  { match: /皮革|真皮|皮衣|麂皮|羊皮|牛皮/, tip: { name: "皮革", wash: "不要水洗，用专用护理剂和软布擦拭", dry: "自然风干，远离暖气和暴晒", store: "挂在宽肩衣架上，用透气布罩，避免潮湿" } },
  { match: /牛仔|丹宁/, tip: { name: "牛仔", wash: "翻面洗，少洗，深色单独洗以防掉色", dry: "翻面阴干，避免暴晒褪色", store: "可吊挂或叠放，没有特殊要求" } },
  { match: /亚麻|麻/, tip: { name: "亚麻", wash: "冷水或温水洗，易皱属正常", dry: "半干时抚平，阴干", store: "叠放或吊挂都可以，收纳前要完全干燥" } },
  { match: /针织|毛衣|毛线/, tip: { name: "针织", wash: "翻面冷水手洗或洗衣机轻柔档，装进洗衣袋", dry: "平铺晾干，不要吊挂以免拉长", store: "叠放，不要吊挂；放防虫剂" } },
  { match: /雪纺|纱|蕾丝/, tip: { name: "雪纺 / 蕾丝", wash: "装洗衣袋冷水轻柔洗，不要用力搓", dry: "阴凉处晾干", store: "吊挂或叠放，避免勾丝" } },
  { match: /涤纶|聚酯|尼龙|锦纶|氨纶|化纤|冲锋/, tip: { name: "化纤", wash: "常规洗涤，水温不超过 40℃", dry: "易干，晾干即可，别高温烘", store: "无特殊要求" } },
  { match: /棉|T恤|卫衣/, tip: { name: "棉", wash: "常规洗涤，浅色和深色分开", dry: "晾干，注意暴晒会褪色和发硬", store: "叠放或吊挂，收纳前保持干燥" } },
];

/** 按「面料 + 名称」找保养提示，找不到返回 null。 */
export function careTip(material: string | null | undefined, name?: string | null): CareTip | null {
  const text = `${material ?? ""} ${name ?? ""}`;
  if (!text.trim()) return null;
  return tips.find((entry) => entry.match.test(text))?.tip ?? null;
}

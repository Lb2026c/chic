// 试搭页里让用户点选的款式和颜色。和后端 services/rating.ts 里的候选保持一致（后端有测试会核对）。
export type Slot = "top" | "bottom" | "dress" | "outerwear" | "shoes";
export const SLOTS: Array<{ key: Slot; label: string }> = [
  { key: "top", label: "上装" }, { key: "bottom", label: "下装" }, { key: "dress", label: "连衣裙" }, { key: "outerwear", label: "外套" }, { key: "shoes", label: "鞋" },
];
export const TYPES: Record<Slot, string[]> = {
  top: ["衬衫", "T恤", "针织衫", "卫衣", "毛衣", "POLO衫", "背心"],
  bottom: ["休闲裤", "牛仔裤", "西裤", "阔腿裤", "半裙", "短裤"],
  dress: ["连衣裙", "针织连衣裙", "衬衫裙"],
  outerwear: ["风衣", "西装外套", "夹克", "大衣", "羽绒服", "开衫"],
  shoes: ["板鞋", "皮鞋", "乐福鞋", "运动鞋", "平底鞋", "短靴", "凉鞋"],
};
export const COLORS: string[] = ["黑色", "白色", "灰色", "米色", "藏青", "卡其", "棕色", "浅蓝", "蓝色", "酒红", "红色", "粉色", "绿色", "墨绿", "黄色", "橙色", "紫色"];

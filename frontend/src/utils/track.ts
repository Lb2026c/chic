// 轻量埋点：只记“用户走到了哪一步”，不带任何个人信息和衣物内容。
// 微信的“自定义分析”要先在公众平台（统计 → 自定义分析）里建好同名事件，没建好时调用会被忽略，不会报错。
// 事件名和参数名见《上线清单.md》；这里只允许下面几个，别的一律丢弃，免得不小心把别的东西发出去。
export const EVENTS = {
  daily_shown: ["source"],        // 今日一搭出来了：wardrobe / generic
  daily_worn: ["source"],         // 点了“就穿这套”
  item_added: ["count"],          // 录入了一件衣服：这次已录第几件
  cutout_check: ["ok"],           // 上传照片后抠图检查：1 成功 / 0 失败
  guest_keep_tap: ["level"],      // 点了“登录保留”：gentle / strong
  figure_body_saved: [],          // 设置了身高体重
} as const;
export type EventName = keyof typeof EVENTS;

type Param = string | number;
/** 只留允许的参数，值只收短字符串和有限数字，其余丢掉。 */
export function cleanParams(name: EventName, params: Record<string, unknown> = {}): Record<string, Param> {
  const out: Record<string, Param> = {};
  for (const key of EVENTS[name] as readonly string[]) {
    const value = params[key];
    if (typeof value === "number" && Number.isFinite(value)) out[key] = Math.round(value);
    else if (typeof value === "boolean") out[key] = value ? 1 : 0;
    else if (typeof value === "string" && value.length > 0) out[key] = value.slice(0, 16);
  }
  return out;
}

export function track(name: EventName, params: Record<string, unknown> = {}): void {
  if (!(name in EVENTS)) return;
  try {
    // #ifdef MP-WEIXIN
    const api = (uni as unknown as { reportEvent?: (event: string, data: Record<string, Param>) => void }).reportEvent;
    const wxApi = (globalThis as unknown as { wx?: { reportEvent?: (event: string, data: Record<string, Param>) => void } }).wx?.reportEvent;
    (typeof api === "function" ? api : wxApi)?.(name, cleanParams(name, params));
    // #endif
  } catch { /* 统计出错不能影响使用 */ }
}

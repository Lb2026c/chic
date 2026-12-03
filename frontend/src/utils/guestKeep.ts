// 游客账号的衣橱只绑在这台设备的登录状态上：两个月以上没打开会被清理，换手机也带不走。
// 衣服录到一定数量就提醒“登录保留”；只数自己录的，示例衣橱不算。纯函数，不碰存储，方便测试。

export const SAMPLE_TAG = "示例";
/** 自己录了这么多件就开始提醒。 */
export const NUDGE_FROM = 5;
/** 录了这么多件还没保留，提醒更明确。 */
export const STRONG_FROM = 15;
const DAY = 86_400_000;

export type GuestKeepLevel = "none" | "gentle" | "strong";
export interface GuestKeepInput { isGuest: boolean; own: number | null; snoozedUntil: number; now: number }

/** 自己录的件数 = 总数 - 带“示例”标签的。读不到数字返回 null（不提醒，宁可晚一点）。 */
export function ownCount(total: number | null | undefined, styles: ReadonlyArray<{ name: string; count: number }> | null | undefined): number | null {
  if (total == null || !Number.isFinite(total)) return null;
  if (!styles) return null;
  const sample = styles.find((entry) => entry.name === SAMPLE_TAG)?.count ?? 0;
  return Math.max(0, total - sample);
}

export function guestKeepLevel(input: GuestKeepInput): GuestKeepLevel {
  if (!input.isGuest || input.own === null || input.own < NUDGE_FROM) return "none";
  if (input.now < input.snoozedUntil) return "none";
  return input.own >= STRONG_FROM ? "strong" : "gentle";
}

/** 点“先不用”之后隔多久再提醒：温和的 3 天，明确的 1 天。 */
export const snoozeFor = (level: GuestKeepLevel): number => (level === "strong" ? DAY : level === "gentle" ? 3 * DAY : 0);

export function guestKeepText(level: GuestKeepLevel, own: number): { title: string; body: string } {
  if (level === "strong") {
    return { title: `你已经录了 ${own} 件，现在只存在这台设备上`, body: "临时账号的衣橱两个月不打开就会被清理，换手机也带不走。登录一下，这些衣服就留住了。" };
  }
  return { title: `已经录了 ${own} 件了，登录保留一下`, body: "临时账号的衣橱只在这台设备上，久不打开会被清理。登录后换手机也能找回来。" };
}

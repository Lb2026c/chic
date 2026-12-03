// 举报与屏蔽的常量，以及“尝试次数”限制器。纯逻辑，不依赖 env / db。
export const REPORT_REASONS = ["spam", "abuse", "sexual", "illegal", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_LABELS: Readonly<Record<ReportReason, string>> = {
  spam: "垃圾信息或广告", abuse: "辱骂或骚扰", sexual: "色情低俗", illegal: "违法违规", other: "其他",
};
export const MAX_REPORTS_PER_DAY = 20;
export const MAX_BLOCKS = 200;

/**
 * 同一个键在一个时间窗口里失败太多次就先拦住。用在邀请码上：6 位码被穷举要试很多次，
 * 按用户计失败，换 IP 也躲不掉。进程内计数，重启清零。
 */
export function createAttemptLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  const entries = new Map<string, { count: number; resetAt: number }>();
  const MAX_KEYS = 10_000;
  const live = (key: string) => {
    const entry = entries.get(key);
    if (entry && now() >= entry.resetAt) { entries.delete(key); return undefined; }
    return entry;
  };
  return {
    isBlocked(key: string): boolean { return (live(key)?.count ?? 0) >= limit; },
    recordFailure(key: string): void {
      const entry = live(key);
      if (entry) { entry.count++; return; }
      if (entries.size >= MAX_KEYS) {
        for (const [k, v] of entries) if (now() >= v.resetAt) entries.delete(k);
        while (entries.size >= MAX_KEYS) entries.delete(entries.keys().next().value as string);
      }
      entries.set(key, { count: 1, resetAt: now() + windowMs });
    },
    clear(key: string): void { entries.delete(key); },
    retryAfterSeconds(key: string): number { const entry = live(key); return entry ? Math.max(1, Math.ceil((entry.resetAt - now()) / 1000)) : 0; },
  };
}

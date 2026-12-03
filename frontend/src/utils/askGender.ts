// 首页上“你平时更常穿男装还是女装”的一行小问题：先把今日一搭给用户看，再顺手问，不再一上来就填四步表单。
export const DISMISS_DAYS = 14;
const DAY = 86_400_000;

/** 登录了、偏好还没设置过、没点过“先不用”（或点过但已经过了两周）才问。 */
export function shouldAskGender(input: { signedIn: boolean; prefsSet: boolean | null; dismissedAt: number; now: number }): boolean {
  if (!input.signedIn || input.prefsSet !== false) return false;
  return !(input.dismissedAt > 0 && input.now - input.dismissedAt < DISMISS_DAYS * DAY);
}

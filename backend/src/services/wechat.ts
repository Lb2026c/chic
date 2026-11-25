// 微信开放接口：登录换 openid、发订阅消息。只做网络调用，不碰数据库；fetch 可替换，方便测试。
type Fetch = typeof fetch;

export interface WechatConfig { appid: string; secret: string }

export class WechatError extends Error {
  constructor(message: string, readonly errcode?: number) {
    super(message);
    this.name = "WechatError";
  }
}

// 错误信息里不要带上 URL：URL 里有 secret / access_token
async function callJson(url: string, init: RequestInit | undefined, fetchImpl: Fetch): Promise<Record<string, unknown>> {
  let response: Response;
  try { response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(8_000) }); }
  catch { throw new WechatError("无法连接微信服务"); }
  try {
    const body = await response.json() as unknown;
    if (body && typeof body === "object") return body as Record<string, unknown>;
  } catch { /* 下面统一报错 */ }
  throw new WechatError("微信服务返回了无法识别的内容");
}

const codeOf = (body: Record<string, unknown>) => (typeof body.errcode === "number" ? body.errcode : 0);
const messageOf = (body: Record<string, unknown>) => (typeof body.errmsg === "string" ? body.errmsg : "未知错误");

/** wx.login 拿到的 code 换 openid。code 只能用一次，5 分钟内有效。 */
export async function code2Session(config: WechatConfig, code: string, fetchImpl: Fetch = fetch): Promise<{ openid: string }> {
  const query = new URLSearchParams({ appid: config.appid, secret: config.secret, js_code: code, grant_type: "authorization_code" });
  const body = await callJson(`https://api.weixin.qq.com/sns/jscode2session?${query.toString()}`, undefined, fetchImpl);
  const openid = body.openid;
  if (typeof openid !== "string" || !openid) throw new WechatError(`微信登录失败：${messageOf(body)}`, codeOf(body) || undefined);
  return { openid };
}

/** access_token 缓存到过期前 5 分钟；并发时共用同一次请求。 */
export function createTokenProvider(config: WechatConfig, fetchImpl: Fetch = fetch, now: () => number = Date.now) {
  let cached: { token: string; expiresAt: number } | null = null;
  let inflight: Promise<string> | null = null;
  return async function getToken(): Promise<string> {
    if (cached && cached.expiresAt > now()) return cached.token;
    inflight ??= (async () => {
      const query = new URLSearchParams({ grant_type: "client_credential", appid: config.appid, secret: config.secret });
      const body = await callJson(`https://api.weixin.qq.com/cgi-bin/token?${query.toString()}`, undefined, fetchImpl);
      const token = body.access_token;
      if (typeof token !== "string" || !token) throw new WechatError(`获取微信凭证失败：${messageOf(body)}`, codeOf(body) || undefined);
      const seconds = typeof body.expires_in === "number" ? body.expires_in : 7200;
      cached = { token, expiresAt: now() + Math.max(60, seconds - 300) * 1000 };
      return token;
    })().finally(() => { inflight = null; });
    return inflight;
  };
}

export interface SubscribeMessage {
  openid: string;
  templateId: string;
  page: string;
  data: Record<string, { value: string }>;
}

export function createSubscribeSender(getToken: () => Promise<string>, fetchImpl: Fetch = fetch) {
  return async function send(message: SubscribeMessage): Promise<void> {
    const token = await getToken();
    const body = await callJson(
      `https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ touser: message.openid, template_id: message.templateId, page: message.page, data: message.data, miniprogram_state: "formal", lang: "zh_CN" }),
      },
      fetchImpl,
    );
    const code = codeOf(body);
    if (code !== 0) throw new WechatError(`发送订阅消息失败：${messageOf(body)}`, code);
  };
}

// 用户没有授权（或授权次数用完）：以后不用再重试
export const NO_QUOTA_CODES: readonly number[] = [43101, 43102];

// 内容安全：调用微信的文字和图片检测。只做网络调用，fetch 可替换，方便测试。
// 检测服务本身出错（网络、额度、凭证）时不拦截用户，只返回 "error"，由调用方记录；明确判定有风险才拦截。
type Fetch = typeof fetch;

export type Verdict = "pass" | "risky" | "error";
export const RISKY_CODE = 87014;

export interface ContentChecker {
  text(args: { openid: string; scene: 1 | 2 | 3 | 4; content: string }): Promise<Verdict>;
  image(data: Buffer): Promise<Verdict>;
}

async function json(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body = await response.json() as unknown;
    return body && typeof body === "object" ? body as Record<string, unknown> : null;
  } catch { return null; }
}

export function createContentChecker(getToken: () => Promise<string>, fetchImpl: Fetch = fetch): ContentChecker {
  return {
    // msgSecCheck 2.0：需要 openid，且该用户 2 小时内用过小程序。内容最长 2500 字。
    async text({ openid, scene, content }) {
      const text = content.slice(0, 2500);
      if (!text.trim()) return "pass";
      try {
        const token = await getToken();
        const response = await fetchImpl(`https://api.weixin.qq.com/wxa/msg_sec_check?access_token=${encodeURIComponent(token)}`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: text, version: 2, scene, openid }), signal: AbortSignal.timeout(5_000),
        });
        const body = await json(response);
        if (!body) return "error";
        const code = typeof body.errcode === "number" ? body.errcode : 0;
        if (code === RISKY_CODE) return "risky";
        if (code !== 0) return "error";
        const result = body.result as { suggest?: unknown } | undefined;
        return result?.suggest === "risky" ? "risky" : "pass";
      } catch { return "error"; }
    },
    // img_sec_check：微信已标记为不推荐，但它是唯一能直接上传图片的同步接口（新接口要求公网地址，我们的图片是私有的）。
    // 要求图片不超过 1MB、尺寸不超过 750x850，调用方负责先缩小。
    async image(data) {
      try {
        const token = await getToken();
        const form = new FormData();
        form.append("media", new Blob([new Uint8Array(data)], { type: "image/jpeg" }), "image.jpg");
        const response = await fetchImpl(`https://api.weixin.qq.com/wxa/img_sec_check?access_token=${encodeURIComponent(token)}`, {
          method: "POST", body: form, signal: AbortSignal.timeout(8_000),
        });
        const body = await json(response);
        if (!body) return "error";
        const code = typeof body.errcode === "number" ? body.errcode : 0;
        if (code === RISKY_CODE) return "risky";
        return code === 0 ? "pass" : "error";
      } catch { return "error"; }
    },
  };
}

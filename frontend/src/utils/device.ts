// 本机的随机编号，只在后端没有配置微信密钥、本地调试登录时用来区分设备。
const KEY = "chic.device";
export function deviceId(): string {
  const saved = uni.getStorageSync(KEY);
  if (typeof saved === "string" && /^[\w-]{8,64}$/.test(saved)) return saved;
  const made = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  uni.setStorageSync(KEY, made);
  return made;
}

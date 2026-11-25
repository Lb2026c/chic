<script setup lang="ts">
import { onShow } from "@dcloudio/uni-app";
import { computed, ref, watch } from "vue";
import { getComfort, type Comfort } from "../../services/activity";
import { useSessionStore } from "../../stores/session";
import { toast } from "../../utils/navigation";
import { wechatAvailable } from "../../services/auth";
import ReminderCard from "../../components/ReminderCard.vue";

const session = useSessionStore();
const comfort = ref<Comfort | null>(null);
const comfortText = computed(() => {
  const value = comfort.value;
  if (!value) return "";
  if (value.samples < value.needed) return `在“搭配”里记下“今天穿这套”，第二天告诉我冷不冷、热不热。再记 ${value.needed - value.samples} 次，推荐就会按你的冷热感觉调整。`;
  if (value.offset === 0) return `已根据你最近 ${value.samples} 次的反馈校准：你的冷热感觉和天气预报基本一致。`;
  return `已根据你最近 ${value.samples} 次的反馈校准：你比较${value.offset < 0 ? "怕冷" : "怕热"}，推荐时会把温度按 ${value.offset > 0 ? "+" : ""}${value.offset}° 来算。`;
});
async function loadComfort() {
  if (!session.user) { comfort.value = null; return; }
  try { comfort.value = await getComfort(); } catch { comfort.value = null; }
}
onShow(() => { void loadComfort(); });
const canWechat = wechatAvailable();
const mode = ref<"login" | "register">("login");
const name = ref("");
const email = ref("");
const password = ref("");
const sending = ref(false);
const action = ref<"submit" | "guest" | "logout" | "wechat" | null>(null);
const authForm = ref(false);
const formError = ref("");
const isSignedIn = computed(() => !!session.user);
const pending = computed(() => sending.value || session.loading);
const isGuest = computed(() => !!session.user?.isAnonymous);
const displayName = computed(() => isGuest.value ? "游客" : session.user?.name || "用户");
// 微信登录的账号没有真实邮箱，后台用的是占位地址，不要显示出来
const displayEmail = computed(() => (isGuest.value || /@wechat\.invalid$/.test(session.user?.email ?? "") ? "" : session.user?.email || ""));
function friendlyError(value: unknown) {
  const message = value instanceof Error ? value.message : typeof value === "string" ? value : "";
  if (/invalid email or password|invalid.*(password|credential)|incorrect.*(password|credential)|user not found|wrong password|invalid_credentials/i.test(message)) return "邮箱或密码不正确，请检查后重试";
  if (/already.*(exist|registered)|email.*(taken|in use)|user_already_exists/i.test(message)) return "这个邮箱已注册，可以切换到登录";
  if (/password.*(short|least|weak)|password_too_short/i.test(message)) return "密码至少需要 8 位，请重新填写";
  if (/invalid.*email|email.*invalid/i.test(message)) return "邮箱格式不正确，请检查后重试";
  if (/too many|rate.?limit|429/i.test(message)) return "操作有些频繁，请稍后再试";
  if (/network|fetch|timeout|connection|request:fail/i.test(message)) return "网络连接不稳定，请稍后重试";
  if (/verify|verified/i.test(message)) return "请先完成邮箱验证，再尝试登录";
  return /[\u4e00-\u9fff]/.test(message) ? message : "暂时无法完成操作，请稍后重试";
}
watch(mode, () => { formError.value = ""; });
watch(() => session.user?.id, () => { password.value = ""; formError.value = ""; authForm.value = false; void loadComfort(); });
function openAuth(nextMode: "login" | "register") {
  if (pending.value) return;
  mode.value = nextMode; authForm.value = true; formError.value = "";
}
async function wechat() {
  if (pending.value) return;
  sending.value = true; action.value = "wechat"; formError.value = "";
  try { await session.loginWithWechat(); toast("已用微信登录"); }
  catch (e) { formError.value = friendlyError(e); }
  finally { sending.value = false; action.value = null; }
}
async function guest() {
  if (pending.value) return;
  sending.value = true; action.value = "guest"; formError.value = "";
  try { await session.asGuest(); toast("已进入游客衣橱"); }
  catch (e) { formError.value = friendlyError(e); }
  finally { sending.value = false; action.value = null; }
}
async function submit() {
  if (pending.value) return;
  formError.value = "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) { formError.value = "请填写有效的邮箱地址"; return; }
  if (password.value.length < 8) { formError.value = "密码至少需要 8 位"; return; }
  if (mode.value === "register" && !name.value.trim()) { formError.value = "请填写昵称"; return; }
  const submittedMode = mode.value;
  sending.value = true; action.value = "submit";
  try {
    if (submittedMode === "login") await session.login(email.value.trim(), password.value);
    else await session.register(name.value.trim(), email.value.trim(), password.value);
    toast(submittedMode === "login" ? "登录成功" : "注册成功");
    mode.value = "login"; authForm.value = false; password.value = "";
  } catch (e) { formError.value = friendlyError(e); }
  finally { sending.value = false; action.value = null; }
}
async function logout() {
  if (pending.value) return;
  sending.value = true; action.value = "logout";
  try { await session.logout(); toast("已退出登录"); }
  catch (e) { toast(friendlyError(e)); }
  finally { sending.value = false; action.value = null; }
}
</script>

<template>
  <view class="screen account-screen">
    <template v-if="isSignedIn && !authForm">
      <view class="editorial-heading"><text class="editorial-title" role="heading" aria-level="1">账号</text></view>
      <view class="profile-card">
        <view class="profile-top"><view class="avatar" aria-hidden="true">{{ displayName.slice(0, 1) }}</view><view class="profile-copy"><text class="profile-name">{{ displayName }}</text><text class="account-type">{{ isGuest ? '游客账号' : '已登录' }}</text></view></view>
        <text v-if="displayEmail" class="account-email">{{ displayEmail }}</text>
      </view>
      <view v-if="comfort" class="comfort"><text class="comfort-title">冷热感觉</text><text class="comfort-text">{{ comfortText }}</text></view>
      <view v-if="isGuest" class="upgrade-card"><text class="section-title">保存游客衣橱</text><text class="section-sub">登录或注册，将当前游客的衣物、图片和已保存搭配转入账号</text><button v-if="canWechat" class="primary-button" :disabled="pending" :loading="action === 'wechat'" @tap="wechat">{{ action === 'wechat' ? '正在登录…' : '用微信登录并保存' }}</button><button :class="canWechat ? 'secondary-button' : 'primary-button'" :disabled="pending" @tap="openAuth('login')">登录已有账号</button><button class="secondary-button" :disabled="pending" @tap="openAuth('register')">注册账号</button></view>
      <ReminderCard v-if="!isGuest" />
      <button class="secondary-button logout-button" :disabled="pending" :loading="action === 'logout'" @tap="logout">{{ action === 'logout' ? '正在退出…' : '退出登录' }}</button>
    </template>
    <template v-else>
      <view class="editorial-heading"><text class="editorial-title" role="heading" aria-level="1">{{ isGuest ? '保存游客衣橱' : '衣橱账号' }}</text></view>
      <view class="auth-panel">
        <view class="mode-switch"><button :class="{ active: mode === 'login' }" :aria-pressed="mode === 'login'" :disabled="pending" @tap="mode = 'login'">登录</button><button :class="{ active: mode === 'register' }" :aria-pressed="mode === 'register'" :disabled="pending" @tap="mode = 'register'">注册</button></view>
        <text v-if="isGuest" class="switch-note">当前游客的衣物、图片和已保存搭配会转入登录或注册的账号</text>
        <view v-if="mode === 'register'" class="form-field"><label for="account-name" class="field-label">昵称</label><input id="account-name" v-model="name" class="auth-input" aria-label="昵称" placeholder="填写昵称" maxlength="40" :disabled="pending" /></view>
        <view class="form-field"><label for="account-email" class="field-label">邮箱</label><input id="account-email" v-model="email" class="auth-input" type="text" inputmode="email" aria-label="邮箱地址" placeholder="填写邮箱地址" maxlength="254" :disabled="pending" /></view>
        <view class="form-field"><label for="account-password" class="field-label">密码</label><input id="account-password" v-model="password" class="auth-input" password aria-label="密码，至少 8 位，区分大小写" placeholder="至少 8 位，区分大小写" maxlength="128" :disabled="pending" confirm-type="done" @confirm="submit" /></view>
        <text v-if="formError" class="error-message" role="alert">{{ formError }}</text>
        <button class="primary-button" :disabled="pending" :loading="action === 'submit'" @tap="submit">{{ action === 'submit' ? mode === 'login' ? '正在登录…' : '正在注册…' : mode === 'login' ? '登录' : '注册账号' }}</button>
      </view>
      <template v-if="!session.user"><button v-if="canWechat" class="primary-button wechat-button" :disabled="pending" :loading="action === 'wechat'" @tap="wechat">{{ action === 'wechat' ? '正在登录…' : '微信一键登录' }}</button><button class="guest-button" :disabled="pending" :loading="action === 'guest'" @tap="guest">{{ action === 'guest' ? '正在进入…' : '使用游客衣橱' }}</button><text class="privacy-note">可录入衣物、保存搭配，之后登录或注册可转入账号</text></template>
      <button v-else class="text-button" :disabled="pending" @tap="authForm = false; formError = ''; password = ''">返回账号</button>
    </template>
  </view>
</template>

<style scoped>
.account-screen {
  max-width: 584px;
  padding-top: 24px;
  padding-bottom: calc(32px + env(safe-area-inset-bottom));
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 15px;
}
.profile-card, .auth-panel, .upgrade-card { padding: 24px; border: 1px solid var(--line); border-radius: var(--radius, 12px); background: var(--surface); }
.profile-top { display: flex; align-items: center; gap: 12px; }
.avatar { flex-shrink: 0; width: 44px; height: 44px; display: flex; justify-content: center; align-items: center; border-radius: var(--radius-sm, 8px); background: var(--canvas); color: var(--brand); font-size: 16px; font-weight: 500; }
.profile-copy { min-width: 0; }
.profile-name { display: block; font-size: 16px; font-weight: 500; overflow-wrap: anywhere; }
.account-type { display: block; margin-top: 4px; color: var(--muted); font-size: 12px; line-height: 20px; }
.account-email { display: block; margin-top: 12px; color: var(--muted); font-size: 15px; overflow-wrap: anywhere; }
.upgrade-card { margin-top: 12px; }
.section-title { display: block; font-size: 16px; font-weight: 500; line-height: 24px; }
.section-sub { display: block; margin-top: 8px; color: var(--muted); font-size: 14px; line-height: 24px; }
button { margin: 0; box-sizing: border-box; font-family: inherit; letter-spacing: 0; }
button::after { border: 0; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--brand); outline-offset: 4px; }
.mode-switch { display: flex; gap: 16px; border-bottom: 1px solid var(--line); }
.mode-switch button { flex: 1; min-height: 44px; padding: 8px; display: flex; align-items: center; justify-content: center; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--muted); font-size: 15px; line-height: 24px; font-weight: 400; }
.mode-switch button.active { border-bottom-color: var(--brand); color: var(--brand); font-weight: 500; }
.form-field { margin-top: 20px; }
.field-label { display: block; margin-bottom: 8px; font-size: 14px; font-weight: 500; line-height: 20px; }
.auth-input { box-sizing: border-box; width: 100%; height: 48px; padding: 0 12px; border: 1px solid var(--line); border-radius: var(--radius-sm, 8px); background: var(--surface); color: var(--ink); font-family: inherit; font-size: 16px; }
.primary-button, .secondary-button, .guest-button { display: flex; justify-content: center; align-items: center; width: 100%; min-height: 48px; margin-top: 16px; padding: 12px; border-radius: var(--radius-sm, 8px); background: var(--brand); color: #fff; font-size: 15px; font-weight: 500; line-height: 24px; }
.secondary-button { border: 1px solid var(--line); background: var(--surface); color: var(--ink); }
.guest-button { background: var(--brand-soft); border: 1px solid var(--line); color: var(--brand); }
.primary-button[disabled] { background: var(--brand); color: #fff; }
button[disabled] { opacity: .6; }
.text-button { display: flex; justify-content: center; align-items: center; min-height: 44px; margin: 12px auto 0; padding: 8px 12px; color: var(--brand); background: transparent; font-size: 15px; line-height: 24px; }
.logout-button { min-height: 44px; margin-top: 20px; padding: 8px 12px; color: var(--muted); }
.error-message { display: block; margin-top: 12px; padding: 12px; border-radius: var(--radius-sm, 8px); background: #fff1ed; color: #8c3e29; font-size: 14px; line-height: 24px; }
.switch-note { display: block; margin-top: 16px; color: var(--muted); font-size: 14px; line-height: 24px; }
.privacy-note { display: block; margin-top: 12px; color: var(--muted); font-size: 12px; line-height: 20px; }
.comfort { margin-top: 12px; padding: 16px 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.comfort-title { display: block; font-size: 16px; font-weight: 600; line-height: 24px; }
.comfort-text { display: block; margin-top: 4px; color: var(--secondary); font-size: 14px; line-height: 22px; }
.wechat-button { margin-top: 12px; }
</style>

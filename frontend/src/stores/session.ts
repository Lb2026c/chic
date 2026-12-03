import { defineStore } from "pinia";
import { ref } from "vue";
import type { User } from "../types/api";
import { currentUser, guestLogin, signIn, signOut, signUp, wechatAvailable, wechatLogin } from "../services/auth";
import { deleteMyAccount } from "../services/account";
import { setCacheOwner } from "../services/offline";
import { clearCookies, isWebPlatform, setToken } from "../services/http";

// 用户主动退出后，不再自动用微信登录，直到他自己再点登录
const LOGGED_OUT = "chic.loggedOut";
const WELCOME = "chic.welcome";

export const useSessionStore = defineStore("session", () => {
  const user = ref<User | null>(null);
  const loading = ref(false);
  const ready = ref(false);
  const error = ref("");
  let restoring: Promise<void> | undefined;
  let silent: Promise<boolean> | undefined;
  let silentAt = 0;
  let authGeneration = 0;

  // 网页版没有静默登录，也不用本地存储记这些标记
  const optedOut = () => !isWebPlatform() && Boolean(uni.getStorageSync(LOGGED_OUT));
  const rememberLogin = () => { if (!isWebPlatform()) uni.removeStorageSync(LOGGED_OUT); };
  const markLoggedOut = () => { if (!isWebPlatform()) uni.setStorageSync(LOGGED_OUT, "1"); };

  /**
   * 小程序里静默用微信登录：没登录就直接登录；还是游客的，就把游客的衣橱并入微信账号。
   * 失败（网络、服务没配好）不报错，保持原样；同一时间只会有一次，失败后 30 秒内不重复尝试（成功后不限制）。
   */
  function silentWechat(): Promise<boolean> {
    if (!wechatAvailable() || optedOut()) return Promise.resolve(false);
    if (silent) return silent;
    if (Date.now() - silentAt < 30_000) return Promise.resolve(false);
    const request = authGeneration;
    silent = (async () => {
      try {
        const result = await wechatLogin();
        if (request !== authGeneration) return false;
        clearCookies(); setToken(result.token); user.value = result.user; setCacheOwner(user.value.id); return true;
      } catch { if (request === authGeneration) silentAt = Date.now(); return false; } // 只有失败才计时：成功之后令牌过期，要能立刻重新登录
    })().finally(() => { silent = undefined; });
    return silent;
  }
  // 登录过期：先试着悄悄重新登录，成功了页面会自己刷新（它们在看 user 的变化）
  uni.$on("chic:unauthorized", () => {
    authGeneration++; user.value = null; ready.value = true; loading.value = false;
    void silentWechat();
  });

  function restore(): Promise<void> {
    if (restoring) return restoring;
    const request = authGeneration;
    restoring = (async () => {
      loading.value = true;
      try {
        try {
          const restored = await currentUser();
          if (request !== authGeneration) return;
          user.value = restored; setCacheOwner(restored.id);
        } catch { if (request === authGeneration) user.value = null; }
        if (request === authGeneration && (!user.value || user.value.isAnonymous)) await silentWechat();
      } finally { if (request === authGeneration) { ready.value = true; loading.value = false; } }
    })().finally(() => { restoring = undefined; });
    return restoring;
  }
  async function asGuest() {
    const request = ++authGeneration; loading.value = true; error.value = "";
    try {
      if (silent) await silent;
      if (request !== authGeneration) return user.value;
      const result = await guestLogin();
      if (request !== authGeneration) return user.value;
      user.value = result; setCacheOwner(result.id); rememberLogin(); return result;
    } catch (e) { if (request === authGeneration) error.value = e instanceof Error ? e.message : "登录失败"; throw e; }
    finally { if (request === authGeneration) { loading.value = false; ready.value = true; } }
  }
  async function login(email: string, password: string) {
    const request = ++authGeneration; loading.value = true; error.value = "";
    try {
      if (silent) await silent;
      if (request !== authGeneration) return user.value;
      const result = await signIn(email, password);
      if (request !== authGeneration) return user.value;
      user.value = result; setCacheOwner(result.id); rememberLogin(); return result;
    } catch (e) { if (request === authGeneration) error.value = e instanceof Error ? e.message : "登录失败"; throw e; }
    finally { if (request === authGeneration) { loading.value = false; ready.value = true; } }
  }
  async function register(name: string, email: string, password: string) {
    const request = ++authGeneration; loading.value = true; error.value = "";
    try {
      if (silent) await silent;
      if (request !== authGeneration) return user.value;
      const result = await signUp(name, email, password);
      if (request !== authGeneration) return user.value;
      user.value = result; setCacheOwner(result.id); rememberLogin(); return result;
    } catch (e) { if (request === authGeneration) error.value = e instanceof Error ? e.message : "注册失败"; throw e; }
    finally { if (request === authGeneration) { loading.value = false; ready.value = true; } }
  }
  async function loginWithWechat() {
    const request = ++authGeneration; loading.value = true; error.value = "";
    try {
      if (silent) await silent;
      if (request !== authGeneration) return user.value;
      const result = await wechatLogin();
      if (request !== authGeneration) return user.value;
      clearCookies(); setToken(result.token); user.value = result.user; setCacheOwner(result.user.id); rememberLogin(); return result.user;
    } catch (e) { if (request === authGeneration) error.value = e instanceof Error ? e.message : "微信登录失败"; throw e; }
    finally { if (request === authGeneration) { loading.value = false; ready.value = true; } }
  }
  async function logout() {
    authGeneration++; loading.value = true;
    try {
      // 服务端没退成（比如断网）也要先在本地退出，不能让用户卡在“退不出去”
      try { await signOut(); } catch { /* 忽略，下面照常清理本地 */ }
      authGeneration++; clearCookies(); setCacheOwner(""); user.value = null; markLoggedOut();
    } finally { loading.value = false; }
  }
  // 注销：服务端删除账号和全部数据成功后，本地也清干净；之后不会自动重新登录
  async function deleteAccount() {
    authGeneration++; loading.value = true;
    const deletedId = user.value?.id;
    try {
      await deleteMyAccount();
      authGeneration++; clearCookies(); setCacheOwner(""); user.value = null;
      markLoggedOut();
      if (!isWebPlatform()) { uni.removeStorageSync(WELCOME); if (deletedId) uni.removeStorageSync(`${WELCOME}.${deletedId}`); }
    } finally { loading.value = false; }
  }
  return { user, loading, ready, error, restore, asGuest, login, register, loginWithWechat, logout, deleteAccount };
});

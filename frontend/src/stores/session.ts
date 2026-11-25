import { defineStore } from "pinia";
import { ref } from "vue";
import type { User } from "../types/api";
import { currentUser, guestLogin, signIn, signOut, signUp, wechatLogin } from "../services/auth";
import { setCacheOwner } from "../services/offline";
import { clearCookies } from "../services/http";

export const useSessionStore = defineStore("session", () => {
  const user = ref<User | null>(null);
  const loading = ref(false);
  const ready = ref(false);
  const error = ref("");
  let restoring: Promise<void> | undefined;
  uni.$on("chic:unauthorized", () => { user.value = null; });

  function restore(): Promise<void> {
    if (restoring) return restoring;
    restoring = (async () => {
      loading.value = true;
      try { user.value = await currentUser(); setCacheOwner(user.value.id); }
      catch { user.value = null; }
      finally { ready.value = true; loading.value = false; }
    })().finally(() => { restoring = undefined; });
    return restoring;
  }
  async function asGuest() {
    loading.value = true; error.value = "";
    try { user.value = await guestLogin(); setCacheOwner(user.value.id); return user.value; }
    catch (e) { error.value = e instanceof Error ? e.message : "游客登录失败"; throw e; }
    finally { loading.value = false; ready.value = true; }
  }
  async function login(email: string, password: string) {
    loading.value = true; error.value = "";
    try { user.value = await signIn(email, password); setCacheOwner(user.value.id); return user.value; }
    catch (e) { error.value = e instanceof Error ? e.message : "登录失败"; throw e; }
    finally { loading.value = false; ready.value = true; }
  }
  async function register(name: string, email: string, password: string) {
    loading.value = true; error.value = "";
    try { user.value = await signUp(name, email, password); setCacheOwner(user.value.id); return user.value; }
    catch (e) { error.value = e instanceof Error ? e.message : "注册失败"; throw e; }
    finally { loading.value = false; ready.value = true; }
  }
  async function loginWithWechat() {
    loading.value = true; error.value = "";
    try { user.value = await wechatLogin(); setCacheOwner(user.value.id); return user.value; }
    catch (e) { error.value = e instanceof Error ? e.message : "微信登录失败"; throw e; }
    finally { loading.value = false; ready.value = true; }
  }
  async function logout() {
    loading.value = true;
    try { await signOut(); clearCookies(); setCacheOwner(""); user.value = null; }
    finally { loading.value = false; }
  }
  return { user, loading, ready, error, restore, asGuest, login, register, loginWithWechat, logout };
});

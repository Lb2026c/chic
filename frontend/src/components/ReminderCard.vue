<script setup lang="ts">
import { onMounted, ref } from "vue";
import { getReminder, reportGranted, requestSubscribe, saveReminder, type ReminderState } from "../services/reminder";
import { toast } from "../utils/navigation";

// 早晨提醒：微信订阅消息。每授权一次只能收到一条，所以要让用户知道「还剩几条」，用完再点一下。
const state = ref<ReminderState | null>(null);
const busy = ref(false);
const version = ref(0); // 授权被拒绝时开关要弹回去：换 key 强制重画
const times = ["06:30", "07:00", "07:30", "08:00", "08:30", "09:00"];

async function load() {
  try { state.value = await getReminder(); } catch { state.value = null; }
}
onMounted(load);

async function run(task: () => Promise<ReminderState | undefined>) {
  if (busy.value) return;
  busy.value = true;
  try { const next = await task(); if (next) state.value = next; }
  catch (e) { toast(e instanceof Error ? e.message : "操作失败，请重试"); }
  finally { busy.value = false; version.value++; }
}
// 订阅授权必须在点击事件里直接发起，中间不能先 await 别的请求
async function authorize(): Promise<ReminderState | undefined> {
  const current = state.value;
  if (!current) return undefined;
  const accepted = await requestSubscribe(current.templateId);
  if (!accepted) { toast("没有允许订阅，就收不到提醒"); return undefined; }
  return reportGranted();
}
function toggle() {
  const current = state.value;
  if (!current) return;
  if (!current.enabled) {
    void run(async () => {
      // 先授权拿到一条额度，再打开开关；用户拒绝就不开
      const granted = current.quota > 0 ? current : await authorize();
      if (!granted) return undefined;
      return saveReminder({ enabled: true });
    });
  } else void run(() => saveReminder({ enabled: false }));
}
const more = () => run(authorize);
const setTime = (time: string) => run(() => saveReminder({ enabled: state.value?.enabled ?? false, time }));
</script>

<template>
  <view v-if="state && !state.configured" class="card">
    <text class="title">别忘了每天看一眼</text>
    <text class="sub">暂时没有开通消息提醒。把小程序加进微信的「我的小程序」，在微信首页往下拉就能找到它，每天早上点开就是今天的搭配。</text>
  </view>
  <view v-else-if="state && !state.bound" class="card">
    <text class="title">早晨提醒</text>
    <text class="sub">用微信登录后，可以每天早上收到今天的天气和一套建议。临时账号没有绑定微信，收不到。</text>
  </view>
  <view v-else-if="state" class="card">
    <view class="head">
      <view class="copy"><text class="title">早晨提醒</text><text class="sub">每天早上告诉你今天的天气，和一套建议</text></view>
      <switch :key="version" :checked="state.enabled" :disabled="busy" color="#15171a" @change="toggle" />
    </view>
    <template v-if="state.enabled">
      <text class="label">提醒时间</text>
      <view class="times"><button v-for="time in times" :key="time" class="time" :class="{ on: state.time === time }" :disabled="busy" @tap="setTime(time)">{{ time }}</button></view>
      <view class="quota">
        <text class="quota-text">{{ state.quota > 0 ? `还能收到 ${state.quota} 次` : '没有可用的提醒次数了' }}</text>
        <button class="more" :disabled="busy" @tap="more">{{ state.quota > 0 ? '再加一次' : '允许再收一次' }}</button>
      </view>
      <text class="note">微信规定，每点一次“允许”只能收到一条。次数用完后，点上面的按钮再允许一次就行。</text>
      <text v-if="state.city" class="note">提醒里的天气按“{{ state.city }}”预报，不是你当前所在的位置。</text>
    </template>
  </view>
</template>

<style scoped>
.card { margin-top:12px; padding:20px 24px; border:1px solid var(--line); border-radius:var(--radius, 12px); background:var(--surface); }
.head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.copy { min-width:0; flex:1; }
.title { display:block; font-size:16px; font-weight:500; line-height:24px; }
.sub { display:block; margin-top:2px; font-size:13px; line-height:20px; color:var(--muted); }
.label { display:block; margin-top:16px; font-size:13px; color:var(--muted); }
.times { display:flex; flex-wrap:wrap; gap:8px; margin-top:8px; }
.time { width:auto; min-height:36px; margin:0; padding:0 14px; border:1px solid var(--line-strong); border-radius:var(--radius-sm); background:transparent; color:var(--ink); font-size:14px; line-height:34px; }
.time.on { background:var(--ink); border-color:var(--ink); color:var(--surface); }
.quota { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:16px; }
.quota-text { font-size:14px; }
.more { width:auto; min-height:36px; margin:0; padding:0 14px; border:1px solid var(--ink); border-radius:var(--radius-sm); background:transparent; color:var(--ink); font-size:13px; line-height:34px; }
.note { display:block; margin-top:12px; font-size:12px; line-height:18px; color:var(--muted); }
</style>

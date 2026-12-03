<script lang="ts">
import type { ShareOverview as CachedOverview, Suggestion as CachedSuggestion } from "../../services/share";
// 模块级缓存：组件被销毁再创建时仍然保留。按用户 id 区分，换账号后不会用到别人的数据。
const shared: { value: { overview: CachedOverview; inbox: CachedSuggestion[]; sent: CachedSuggestion[]; owner: string } | null } = { value: null };
</script>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import {
  acceptSuggestion, blockShare, createInvite, getShare, joinShare, leaveShare, listBlocks, listSharedItems, listSuggestions, REPORT_REASONS,
  removeSuggestion, reportShare, reportSuggestion, sendSuggestion, unblock,
  type BlockedPerson, type ReportReason, type ShareItem, type ShareOverview, type Suggestion,
} from "../../services/share";
import { useSessionStore } from "../../stores/session";
import { toast } from "../../utils/navigation";
import ItemThumb from "../ItemThumb.vue";

const emit = defineEmits<{ (event: "accepted"): void }>();
// 切换小类会重新创建这个组件：把上次的数据留在模块里，重新进来时先直接显示，再在后台悄悄刷新，
// 这样不会每次都先闪一下“正在读取…”。
const session = useSessionStore();
const cache = shared.value && shared.value.owner === session.user?.id ? shared.value : null;
const overview = ref<ShareOverview | null>(cache?.overview ?? null);
const inbox = ref<Suggestion[]>(cache?.inbox ?? []);
const sent = ref<Suggestion[]>(cache?.sent ?? []);
const blocks = ref<BlockedPerson[]>([]);
const loading = ref(!cache);
const busy = ref(false);
const error = ref("");
const code = ref("");
// 正在看别人的衣橱
const viewing = ref<{ id: number; owner: string; items: ShareItem[] } | null>(null);
const picked = ref<number[]>([]);
const message = ref("");

const newInbox = computed(() => inbox.value.filter((entry) => entry.status === 0));

let loadSeq = 0;
async function load() {
  // 后台刷新和刚做完操作后的刷新可能交叉：只认最后发出的那一次，慢的旧结果不要盖掉新的
  const seq = ++loadSeq;
  try {
    const [summary, received, outgoing, blocked] = await Promise.all([getShare(), listSuggestions("inbox"), listSuggestions("sent"), listBlocks().catch(() => null)]);
    if (seq !== loadSeq) return;
    if (blocked && JSON.stringify(blocks.value) !== JSON.stringify(blocked)) blocks.value = blocked;
    // 没变化就不动，避免整块重新渲染带来的闪动；图片缩略图也不会因此重新载入
    if (JSON.stringify(overview.value) !== JSON.stringify(summary)) overview.value = summary;
    if (JSON.stringify(inbox.value) !== JSON.stringify(received)) inbox.value = received;
    if (JSON.stringify(sent.value) !== JSON.stringify(outgoing)) sent.value = outgoing;
    error.value = "";
    if (session.user) shared.value = { overview: summary, inbox: received, sent: outgoing, owner: session.user.id };
  } catch (e) {
    // 已经有内容时，后台刷新失败不把页面换成报错，保持原样
    if (seq === loadSeq && !overview.value) error.value = e instanceof Error ? e.message : "读取失败，请重试";
  } finally { if (seq === loadSeq) loading.value = false; }
}
onMounted(load);
function retry() { error.value = ""; loading.value = true; void load(); }

async function run(task: () => Promise<unknown>, done?: string) {
  if (busy.value) return;
  busy.value = true;
  try { await task(); if (done) toast(done); await load(); }
  catch (e) { toast(e instanceof Error ? e.message : "操作失败"); }
  finally { busy.value = false; }
}
const invite = () => run(() => createInvite());
const join = () => {
  const value = code.value.trim();
  if (!value) { toast("请输入邀请码"); return; }
  return run(async () => { const joined = await joinShare(value); code.value = ""; toast(`已加入${joined.name}的衣橱`); });
};
// 移除好友、退出别人的衣橱都不能撤销（要重新要邀请码），先确认一下
async function leave(id: number, asOwner: boolean) {
  if (busy.value) return;
  const sure = await ask(asOwner ? "移除这位好友？" : "退出这个衣橱？", asOwner ? "移除后，对方就看不到你的衣橱了。" : "退出后就看不到对方的衣橱了，要再看需要对方给新的邀请码。", "确定", "取消");
  if (sure) await run(() => leaveShare(id), asOwner ? "已移除" : "已退出");
}
function copy(value: string) { uni.setClipboardData({ data: value, success: () => toast("邀请码已复制") }); }
function expiry(at: number) { const days = Math.max(1, Math.ceil((at - Date.now()) / 86_400_000)); return `${days} 天内有效，只能用一次`; }

async function open(id: number) {
  if (busy.value) return;
  busy.value = true;
  try { const data = await listSharedItems(id); viewing.value = { id, owner: data.owner, items: data.items }; picked.value = []; message.value = ""; }
  catch (e) { toast(e instanceof Error ? e.message : "读取失败"); }
  finally { busy.value = false; }
}
function toggle(id: number) {
  if (picked.value.includes(id)) picked.value = picked.value.filter((value) => value !== id);
  else if (picked.value.length < 8) picked.value = [...picked.value, id];
  else toast("一次最多 8 件");
}
async function send() {
  const current = viewing.value;
  if (!current || !picked.value.length || busy.value) return;
  busy.value = true;
  try { await sendSuggestion(current.id, picked.value, message.value.trim() || undefined); toast("已发送"); viewing.value = null; await load(); }
  catch (e) { toast(e instanceof Error ? e.message : "发送失败"); }
  finally { busy.value = false; }
}
const accept = (entry: Suggestion) => run(async () => { await acceptSuggestion(entry.id); emit("accepted"); }, "已存入你的搭配");
const dismiss = (entry: Suggestion) => run(() => removeSuggestion(entry.id));

// ---- 举报和屏蔽 ----
function ask(title: string, content: string, confirmText: string, cancelText: string): Promise<boolean> {
  return new Promise((resolve) => uni.showModal({ title, content, confirmText, cancelText, success: (result) => resolve(result.confirm), fail: () => resolve(false) }));
}
function pickReason(): Promise<ReportReason | null> {
  return new Promise((resolve) => uni.showActionSheet({
    itemList: REPORT_REASONS.map((reason) => reason.label),
    success: ({ tapIndex }) => resolve(REPORT_REASONS[tapIndex]?.key ?? null),
    fail: () => resolve(null),
  }));
}
// 先选原因，再问要不要同时屏蔽；屏蔽后对方看不到你的衣橱，也不会知道是被屏蔽了
async function reportWith(file: (reason: ReportReason, block: boolean) => Promise<unknown>, name: string) {
  if (busy.value) return;
  const reason = await pickReason();
  if (!reason) return;
  const block = await ask("同时屏蔽吗？", `屏蔽后，${name}看不到你的衣橱，也不能再加入或给你发建议。`, "同时屏蔽", "只举报");
  await run(() => file(reason, block), block ? "已举报并屏蔽" : "已举报，我们会查看");
}
const reportEntry = (entry: Suggestion) => reportWith((reason, block) => reportSuggestion(entry.id, reason, block), entry.fromName);
function more(shareId: number, name: string) {
  if (busy.value) return;
  uni.showActionSheet({
    itemList: ["举报 TA", "屏蔽 TA"],
    success: async ({ tapIndex }) => {
      if (tapIndex === 0) await reportWith((reason, block) => reportShare(shareId, reason, block), name);
      else if (await ask("屏蔽这个人？", `屏蔽后，${name}看不到你的衣橱，也不能再加入或给你发建议，对方不会收到通知。`, "屏蔽", "取消")) await run(() => blockShare(shareId), "已屏蔽");
    },
  });
}
const unblockPerson = (id: number) => run(() => unblock(id), "已取消屏蔽");
</script>

<template>
  <view :class="{ locked: busy }">
    <view v-if="loading" class="fx-note" role="status">正在读取…</view>
    <view v-else-if="error" class="fx-empty"><text class="fx-error" role="alert">{{ error }}</text><button class="fx-btn small" @tap="retry">重试</button></view>

    <!-- 查看别人的衣橱，挑几件发搭配建议 -->
    <template v-else-if="viewing">
      <view class="head"><text class="fx-title">{{ viewing.owner }}的衣橱</text><button class="fx-text-btn" @tap="viewing = null">返回</button></view>
      <text class="fx-note">选几件，帮 TA 搭一套（最多 8 件）。你只能看，不能改动对方的衣橱。</text>
      <view v-if="!viewing.items.length" class="fx-empty"><text>对方的衣橱里还没有衣物。</text></view>
      <view v-else class="fx-grid">
        <view v-for="item in viewing.items" :key="item.id" class="cell" :class="{ on: picked.includes(item.id) }" @tap="toggle(item.id)">
          <ItemThumb :item="item" :width="72" />
          <text class="cell-name">{{ item.name }}</text>
        </view>
      </view>
      <input v-model="message" class="fx-input msg" placeholder="想对 TA 说的话（选填）" maxlength="80" />
      <button class="fx-btn block" :disabled="!picked.length" @tap="send">发送搭配建议{{ picked.length ? `（${picked.length} 件）` : '' }}</button>
    </template>

    <template v-else-if="overview">
      <view v-if="newInbox.length" class="fx-section first">
        <text class="fx-title">收到的搭配建议</text>
        <view v-for="entry in newInbox" :key="entry.id" class="card">
          <text class="from">{{ entry.fromName }} 给你搭了一套</text>
          <text v-if="entry.message" class="fx-note">“{{ entry.message }}”</text>
          <view class="thumbs"><ItemThumb v-for="item in entry.items" :key="item.id" :item="item" :width="56" /></view>
          <view class="actions"><button class="fx-btn small" @tap="accept(entry)">收下</button><button class="fx-text-btn" @tap="dismiss(entry)">忽略</button><button class="fx-text-btn" @tap="reportEntry(entry)">举报</button></view>
        </view>
      </view>

      <view class="fx-section" :class="{ first: !newInbox.length }">
        <text class="fx-title">邀请家人或朋友</text>
        <text class="fx-note">对方输入邀请码后，可以看你的衣橱并给你搭配建议。只能看在用的衣物的缩略图，看不到你设为“不共享”的衣物，改不了任何东西，你随时可以移除或屏蔽。</text>
        <view v-if="overview.pending" class="code-box">
          <text class="code">{{ overview.pending.code }}</text>
          <view class="code-side"><text class="fx-note">{{ expiry(overview.pending.expiresAt) }}</text><button class="fx-btn ghost small" @tap="copy(overview.pending.code)">复制</button></view>
        </view>
        <button class="fx-btn block gap" :class="{ ghost: !!overview.pending }" @tap="invite">{{ overview.pending ? '重新生成' : '生成邀请码' }}</button>
        <view v-if="overview.viewers.length" class="fx-list">
          <view v-for="viewer in overview.viewers" :key="viewer.id" class="fx-row"><text class="grow">{{ viewer.name }} 在看你的衣橱</text><button class="fx-text-btn" @tap="leave(viewer.id, true)">移除</button><button class="fx-text-btn" @tap="more(viewer.id, viewer.name)">更多</button></view>
        </view>
      </view>

      <view class="fx-section">
        <text class="fx-title">加入对方的衣橱</text>
        <view class="join"><input v-model="code" class="fx-input" placeholder="输入 6 位邀请码" maxlength="12" confirm-type="done" @confirm="join" /><button class="fx-btn" @tap="join">加入</button></view>
        <view v-if="overview.following.length" class="fx-list">
          <view v-for="owner in overview.following" :key="owner.id" class="fx-row"><text class="grow">{{ owner.name }}的衣橱</text><button class="fx-btn ghost small" @tap="open(owner.id)">去看看</button><button class="fx-text-btn" @tap="leave(owner.id, false)">退出</button><button class="fx-text-btn" @tap="more(owner.id, owner.name)">更多</button></view>
        </view>
      </view>

      <view v-if="sent.length" class="fx-section">
        <text class="fx-title">我发出的建议</text>
        <view class="fx-list">
          <view v-for="entry in sent.slice(0, 5)" :key="entry.id" class="fx-row"><text class="grow">给 {{ entry.toName }}：{{ entry.items.map((item) => item.name).join('、') }}</text><text class="state" :class="{ done: entry.status === 1 }">{{ entry.status === 1 ? '已收下' : '待查看' }}</text><button class="fx-text-btn" @tap="dismiss(entry)">撤回</button></view>
        </view>
      </view>

      <view v-if="blocks.length" class="fx-section">
        <text class="fx-title">已屏蔽</text>
        <view class="fx-list">
          <view v-for="entry in blocks" :key="entry.id" class="fx-row"><text class="grow">{{ entry.name }}</text><button class="fx-text-btn" @tap="unblockPerson(entry.id)">取消屏蔽</button></view>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
/* 请求进行中：只挡住重复点击，不改变按钮的外观，所以不会闪 */
.locked { pointer-events:none; }
.first { margin-top:0; }
.head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.grow { min-width:0; flex:1; overflow-wrap:anywhere; }
.cell { width:72px; padding:4px; margin:-4px; border-radius:8px; border:2px solid transparent; transition:border-color 200ms var(--ease-out); }
.cell.on { border-color:var(--ink); }
.cell-name { display:block; margin-top:6px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:12px; line-height:18px; }
.msg { margin:20px 0 12px; }
.card { margin-top:12px; padding:16px 0; border-top:1px solid var(--line); }
.from { display:block; font-size:15px; font-weight:500; line-height:22px; }
.thumbs { display:flex; gap:8px; margin-top:12px; }
.actions { display:flex; align-items:center; gap:8px; margin-top:12px; }
.code-box { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:16px; padding:16px; border:1px solid var(--line-strong); border-radius:var(--radius-sm); background:var(--surface); }
.code { font-family:var(--display-font); font-size:32px; line-height:40px; letter-spacing:.2em; font-weight:500; }
.code-side { display:flex; flex-direction:column; align-items:flex-end; gap:4px; }
.gap { margin-top:12px; }
.join { display:flex; gap:8px; margin-top:12px; }
.join .fx-input { flex:1; width:auto; letter-spacing:.1em; }
.state { flex:none; font-size:12px; color:var(--muted); }
.state.done { color:var(--ink); }
</style>

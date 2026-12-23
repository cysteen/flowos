<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { CloseOutlined } from '@ant-design/icons-vue';

const props = defineProps<{ title: string; context?: string; protectClose?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const sheet = ref<HTMLDialogElement>();
const panel = ref<HTMLElement>();
const body = ref<HTMLElement>();
const offset = ref(0);
const dismissing = ref(false);
const dragging = ref(false);
let pointer: { id: number; x: number; y: number; time: number } | undefined;
let closeTimer: ReturnType<typeof setTimeout> | undefined;

function resetDrag() {
  pointer = undefined;
  dragging.value = false;
  offset.value = 0;
}

function requestClose() {
  if (dismissing.value) return;
  resetDrag();
  // 有草稿时由父组件在原面板内确认，避免先退场再弹回。
  if (props.protectClose || !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) {
    emit('close');
    return;
  }
  dismissing.value = true;
  closeTimer = setTimeout(() => emit('close'), 180);
}

// 只有抓手和标题响应下拉。正文、输入框和关闭按钮均在捕获区域之外。
function startDrag(e: PointerEvent) {
  if (!e.isPrimary || e.button !== 0 || dismissing.value) return;
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp };
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}

function moveDrag(e: PointerEvent) {
  if (pointer?.id !== e.pointerId) return;
  const dy = e.clientY - pointer.y;
  if (!dragging.value) {
    const dx = Math.abs(e.clientX - pointer.x);
    if (Math.max(dx, Math.abs(dy)) < 6) return;
    if (dy <= dx) return resetDrag();
    dragging.value = true;
  }
  offset.value = Math.max(0, dy);
}

function finishDrag(e: PointerEvent) {
  if (pointer?.id !== e.pointerId) return;
  const distance = Math.max(0, e.clientY - pointer.y);
  const threshold = Math.min(100, Math.max(52, (panel.value?.offsetHeight ?? 0) * 0.24));
  const flick = distance > 32 && distance / Math.max(1, e.timeStamp - pointer.time) > 0.65;
  if (dragging.value && (distance >= threshold || flick)) requestClose();
  else resetDrag();
}

watch(() => props.title, () => {
  resetDrag();
  if (body.value) body.value.scrollTop = 0;
}, { flush: 'post' });

// 先按面板自己的关闭规则处理，保留当前路由和阅读位置。
function closeBeforeNavigation() {
  // 全屏编辑器有自己的路由守卫，返回时只关闭最上层弹窗。
  if (sheet.value?.querySelector('dialog[open]')) return;
  requestClose();
  return false;
}
onBeforeRouteLeave(closeBeforeNavigation);
onBeforeRouteUpdate(closeBeforeNavigation);

// 限制在软键盘上方的可见区域，短屏仍可滚动到末尾的操作按钮。
const viewport = window.visualViewport;
function fitViewport() {
  if (!viewport || !sheet.value) return;
  sheet.value.style.top = viewport.offsetTop + 'px';
  sheet.value.style.height = viewport.height + 'px';
}

onMounted(() => {
  fitViewport();
  viewport?.addEventListener('resize', fitViewport);
  viewport?.addEventListener('scroll', fitViewport);
  // 原生模态框隔离背景交互，关闭时将焦点交回触发控件。
  sheet.value?.showModal();
});
onBeforeUnmount(() => {
  clearTimeout(closeTimer);
  viewport?.removeEventListener('resize', fitViewport);
  viewport?.removeEventListener('scroll', fitViewport);
  sheet.value?.close();
});
</script>

<template>
  <dialog
    ref="sheet" class="mw-sheet" :class="{ dismissing }" :aria-label="title"
    @cancel.prevent="requestClose" @click.self="requestClose"
  >
    <div ref="panel" class="panel" :class="{ dragging }" :style="{ '--drag': offset + 'px' }">
      <header>
        <div
          class="drag-zone"
          @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="finishDrag"
          @pointercancel="resetDrag" @lostpointercapture="resetDrag"
        >
          <span class="handle" aria-hidden="true" />
          <h2>{{ title }}</h2>
        </div>
        <button type="button" aria-label="关闭" @click="requestClose"><CloseOutlined aria-hidden="true" /></button>
      </header>
      <div ref="body" class="body">
        <p v-if="context" class="context">{{ context }}</p>
        <slot />
      </div>
      <slot name="footer" />
    </div>
  </dialog>
</template>

<style scoped>
.mw-sheet {
  font-size: var(--mw-font-body);
  font-weight: 400;
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: calc(8px + env(safe-area-inset-top, 0px)) env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px);
  border: 0;
  color: inherit;
  background: transparent;
  overflow: hidden;
  overscroll-behavior: none;
}
.mw-sheet[open] { display: flex; align-items: flex-end; justify-content: center; }
.mw-sheet::backdrop { background: rgb(12 30 58 / 30%); }
.mw-sheet.dismissing::backdrop { opacity: 0; }
.panel {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 480px;
  max-height: 100%;
  padding-bottom: env(safe-area-inset-bottom, 0px);
  background: white;
  border-radius: 20px 20px 0 0;
  overflow: hidden;
  box-shadow: 0 -8px 36px rgb(25 45 80 / 8%);
  transform: translateY(var(--drag, 0px));
}
.dismissing .panel { transform: translateY(100%); pointer-events: none; }
header {
  flex: none;
  position: relative;
  background: linear-gradient(#f6faff, white);
}
.drag-zone {
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  cursor: grab;
  text-align: center;
  padding: 9px 52px 10px;
}
.dragging .drag-zone { cursor: grabbing; }
.handle { display: block; width: 36px; height: 4px; margin: 0 auto 10px; border-radius: 2px; background: #ccd5e1; }
h2 { margin: 0; color: var(--mw-text); font-size: var(--mw-font-title); font-weight: 600; line-height: 24px; }
header button {
  position: absolute;
  right: 8px;
  bottom: 0;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  color: #5b6b82;
}
header button .anticon { font-size: 14px; padding: 7px; background: #edf1f7; border-radius: 50%; }
header button:active .anticon { background: #dfe7f2; }
.body {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding-block: 12px 24px;
  padding: 12px 16px 16px;
}
.context { margin: 0 0 14px; color: var(--mw-muted); font-size: var(--mw-font-meta); line-height: 20px; white-space: pre-line; }
.body :deep(button:active) { opacity: .78; }
.body :deep(.mw-primary), .body :deep(.mw-secondary) { border-radius: 12px; min-height: 46px; }
@media (prefers-reduced-motion: no-preference) {
  .mw-sheet[open]::backdrop { animation: sheet-fade .2s ease-out; transition: opacity .18s; }
  .panel { transition: transform .18s ease-out; }
  .panel.dragging { transition: none; }
  .mw-sheet[open] .panel { animation: sheet-rise .26s cubic-bezier(.2,.78,.25,1); }
  .dismissing .panel { transition-timing-function: ease-in; }
  header button, .body :deep(button) { transition: transform .14s ease, opacity .14s ease; }
  header button:active, .body :deep(button:active) { transform: scale(.98); }
}
@keyframes sheet-rise { from { translate: 0 100%; } }
@keyframes sheet-fade { from { opacity: 0; } }
</style>

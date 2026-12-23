<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { LeftOutlined, VerticalAlignBottomOutlined, VerticalAlignTopOutlined } from '@ant-design/icons-vue';

const props = defineProps<{ label: string; value: string; limit: number; startAtEnd: boolean }>();
const countId = useId();
const emit = defineEmits<{ change: [value: string]; close: [] }>();
const dialog = ref<HTMLDialogElement>();
const editor = ref<HTMLTextAreaElement>();
const longText = ref(false);
let observer: ResizeObserver | undefined;
let viewport: VisualViewport | null;

function measure() {
  const el = editor.value;
  longText.value = !!el && el.scrollHeight > el.clientHeight + 1;
}

function fitViewport() {
  if (dialog.value && viewport) {
    dialog.value.style.top = viewport.offsetTop + 'px';
    dialog.value.style.height = viewport.height + 'px';
  }
}

function jump(end: boolean) {
  const el = editor.value;
  if (!el) return;
  const at = end ? el.value.length : 0;
  el.setSelectionRange(at, at);
  el.scrollTop = end ? el.scrollHeight : 0;
}

function close() {
  editor.value?.blur();
  emit('close');
}

// 返回只关闭编辑器。字段已随输入同步，整单仍由详情页处理。
function closeBeforeNavigation() {
  close();
  return false;
}
onBeforeRouteLeave(closeBeforeNavigation);
onBeforeRouteUpdate(closeBeforeNavigation);
watch(() => props.value, measure, { flush: 'post' });

onMounted(() => {
  viewport = window.visualViewport;
  fitViewport();
  viewport?.addEventListener('resize', fitViewport);
  viewport?.addEventListener('scroll', fitViewport);
  dialog.value?.showModal();
  const el = editor.value;
  if (!el) return;
  // 首次打开仅滚动正文，焦点留给返回按钮，避免唤起软键盘。
  el.scrollTop = props.startAtEnd ? el.scrollHeight : 0;
  measure();
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure);
    observer.observe(el);
  }
});
onBeforeUnmount(() => {
  observer?.disconnect();
  viewport?.removeEventListener('resize', fitViewport);
  viewport?.removeEventListener('scroll', fitViewport);
  dialog.value?.close();
});
</script>

<template>
  <dialog ref="dialog" class="mw-sheet text-editor" :aria-label="label" @cancel.prevent="close">
    <header>
      <button type="button" autofocus aria-label="返回" @click="close"><LeftOutlined /></button>
      <div class="heading">
        <h2>{{ label }}</h2>
        <small :id="countId">{{ value.length }}/{{ limit }}字</small>
      </div>
      <button type="button" class="done" @click="close">完成</button>
    </header>
    <textarea
      ref="editor" :aria-label="label" :aria-describedby="countId" :value="value" :maxlength="limit" :placeholder="'填写' + label"
      @input="emit('change', ($event.target as HTMLTextAreaElement).value)"
    />
    <footer v-if="longText">
      <button type="button" @mousedown.prevent @click="jump(false)"><VerticalAlignTopOutlined />开头</button>
      <button type="button" @mousedown.prevent @click="jump(true)"><VerticalAlignBottomOutlined />末尾</button>
    </footer>
  </dialog>
</template>

<style scoped>
.text-editor {
  position: fixed;
  inset: 0 0 auto;
  width: 100%;
  max-width: 480px;
  height: 100vh;
  height: 100dvh;
  max-height: none;
  margin: 0 auto;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px);
  border: 0;
  overflow: hidden;
  color: var(--mw-text);
  background: #f4f8ff;
}
.text-editor[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }
.text-editor::backdrop { background: rgb(12 30 58 / 30%); }
header {
  display: grid;
  grid-template-columns: 60px minmax(0, 1fr) 60px;
  align-items: center;
  min-height: 52px;
  background: linear-gradient(#f4f8ff, white);
}
.heading { text-align: center; padding-block: 6px; }
h2 { margin: 0; font-size: var(--mw-font-title); font-weight: 600; line-height: 1.35; }
.heading small {
  display: block;
  color: var(--mw-muted);
  font-size: var(--mw-font-meta);
  line-height: 18px;
  font-variant-numeric: tabular-nums;
}
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 44px;
  min-width: 44px;
  color: var(--mw-blue);
  font-size: var(--mw-font-body);
}
button:active { opacity: .58; }
header .anticon { font-size: 16px; }
.done { font-weight: 500; }
textarea {
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: 10px 16px max(18px, env(safe-area-inset-bottom, 0px));
  border: 0;
  outline: none;
  resize: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: white;
  color: var(--mw-value-color);
  caret-color: var(--mw-blue);
  font-size: var(--mw-font-edit);
  font-weight: 400;
  line-height: 1.75;
}
footer {
  display: flex;
  align-items: center;
  padding: 0 16px max(4px, env(safe-area-inset-bottom, 0px)) 8px;
  background: var(--mw-bg);
}
footer button { padding: 0 10px; font-size: var(--mw-font-compact); font-weight: 400; }
footer .anticon { font-size: 14px; }
</style>

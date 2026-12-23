<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { DownOutlined, UpOutlined } from '@ant-design/icons-vue';
import { maskText } from './model';

const props = defineProps<{ text: string }>();
const id = useId();
const body = ref<HTMLElement>();
const expanded = ref(false);
const overflow = ref(false);
let observer: ResizeObserver | undefined;

function measure() {
  const el = body.value;
  if (el && !expanded.value) overflow.value = el.scrollHeight > el.clientHeight;
}

async function toggle() {
  expanded.value = !expanded.value;
  if (expanded.value) return;
  await nextTick();
  body.value?.closest('section, article')?.scrollIntoView({ block: 'start' });
}

onMounted(() => {
  if (!body.value) return;
  measure();
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure);
    observer.observe(body.value);
  }
});
onBeforeUnmount(() => observer?.disconnect());
watch(() => props.text, () => { expanded.value = false; });
watch([() => props.text, expanded], measure, { flush: 'post' });
</script>

<template>
  <div>
    <p :id="id" ref="body" :class="{ folded: !expanded }">{{ maskText(text) }}</p>
    <button v-if="overflow" type="button" :aria-controls="id" :aria-expanded="expanded" @click="toggle">
      {{ expanded ? '收起' : '展开全文' }}
      <UpOutlined v-if="expanded" /><DownOutlined v-else />
    </button>
  </div>
</template>

<style scoped>
p {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--mw-value-color);
  font-size: var(--mw-font-body);
  line-height: 23px;
}
.folded {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  overflow: hidden;
}
button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 44px;
  min-height: 44px;
  margin: 0 -4px -8px auto;
  padding: 0 4px;
  background: none;
  border: 0;
  color: var(--mw-blue);
  font-size: var(--mw-font-compact);
  font-weight: 400;
}
button:active { opacity: .6; }
button .anticon { font-size: 12px; }
@media (prefers-reduced-motion: no-preference) {
  button { transition: opacity .14s ease; }
}
@media (max-width: 359px), (max-height: 600px) {
  p { line-height: 22px; }
}
</style>

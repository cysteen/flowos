<script setup lang="ts">
import { ref } from 'vue';
import { CopyOutlined } from '@ant-design/icons-vue';
import { maskText, useMobileWork, type MobileTicket } from './model';

const props = withDefaults(defineProps<{
  ticket: MobileTicket;
  part?: 'number' | 'created' | 'all';
}>(), { part: 'all' });
const work = useMobileWork();
const number = ref<HTMLElement>();

async function copyNumber() {
  const no = props.ticket.no;
  try {
    await navigator.clipboard.writeText(no);
    work.notice('已复制工单号');
  } catch {
    if (!number.value) return;
    const range = document.createRange();
    range.selectNodeContents(number.value);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    work.notice('请长按单号复制');
  }
}
</script>

<template>
  <div class="origin" :class="'origin-' + part">
    <div v-if="part !== 'number'" class="created">
      <span>建单人<span class="info">{{ maskText(ticket.builderShort || '—') }}</span></span>
      <span>建单时间<time class="info">{{ ticket.createdAt || '—' }}</time></span>
    </div>
    <button v-if="part === 'number'" type="button" class="copy-number" :aria-label="'复制工单号 ' + ticket.no" @click.stop="copyNumber">
      <span class="serial"><span ref="number" class="info">{{ ticket.no }}</span></span>
      <CopyOutlined aria-hidden="true" />
    </button>
    <template v-else-if="part === 'all'">
      <div class="serial">
        单号<span ref="number" class="info">{{ ticket.no }}</span>
      </div>
      <button type="button" aria-label="复制工单号" @click.stop="copyNumber">
        <CopyOutlined aria-hidden="true" />
      </button>
    </template>
  </div>
</template>

<style scoped>
.origin {
  align-items: center;
  color: var(--mw-muted);
  font-size: var(--mw-font-meta);
  line-height: 20px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
.origin-all {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 44px;
  margin-right: -8px;
}
.origin-created { min-width: 0; line-height: 18px; }
.origin-number {
  container-type: inline-size;
  min-width: 0;
  text-align: left;
  font-size: var(--mw-font-body);
  font-weight: 500;
  line-height: 18px;
}
.origin-number .serial { min-width: 0; }
.origin-number .info {
  margin-left: 0;
  color: var(--mw-text);
  white-space: normal;
  overflow-wrap: anywhere;
}
.created, .serial { grid-column: 1; display: flex; flex-wrap: wrap; align-items: center; }
.created { column-gap: 14px; }
.created > span { display: inline-flex; align-items: baseline; max-width: 100%; }
.info { margin-left: 5px; color: #485972; }
.created span.info, .serial .info { font-size: var(--mw-font-body); }
.serial .info { user-select: text; min-width: 0; overflow-wrap: anywhere; }
.origin-all button {
  grid-column: 2;
  grid-row: 1 / 3;
  position: relative;
  z-index: 2;
  width: 44px;
  height: 44px;
  color: #627795;
  font-size: 16px;
  border-radius: 10px;
}
.origin-number .copy-number {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 44px;
  max-width: 100%;
  font-size: var(--mw-font-body);
  text-align: left;
}
.copy-number .anticon { flex: none; color: #627795; font-size: 15px; }
@container (max-width: 170px) {
  .copy-number { gap: 5px; }
  .copy-number .anticon { font-size: 14px; }
}
.origin button:active { color: var(--mw-blue); background: #eef5ff; }
@media (max-width: 389px) {
  .created { column-gap: 8px; }
  .info { margin-left: 4px; }
}
</style>

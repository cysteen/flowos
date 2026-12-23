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
      <span class="mw-pair builder">
        <span class="mw-key">建单人</span>
        <span class="mw-value">{{ maskText(ticket.builderShort || '—') }}</span>
      </span>
      <span class="mw-pair created-at">
        <span class="mw-key">建单时间</span>
        <time class="mw-meta-value">{{ ticket.createdAt || '—' }}</time>
      </span>
    </div>
    <button v-if="part === 'number'" type="button" class="copy-number" :aria-label="'复制工单号 ' + ticket.no" @click.stop="copyNumber">
      <span ref="number" class="serial mw-meta-value">{{ ticket.no }}</span>
      <CopyOutlined aria-hidden="true" />
    </button>
    <template v-else-if="part === 'all'">
      <div class="serial mw-pair">
        <span class="mw-key">单号</span>
        <span ref="number" class="info mw-meta-value">{{ ticket.no }}</span>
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
  line-height: 20px;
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
  line-height: 18px;
}
.origin-number .serial { min-width: 0; overflow-wrap: anywhere; }
.created, .serial { grid-column: 1; }
.created { display: flex; align-items: baseline; column-gap: var(--mw-pair-gap); }
.origin-all .created { flex-wrap: wrap; }
.builder { max-width: 100%; }
.builder .mw-value { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.created-at { flex: none; }
.created-at time { white-space: nowrap; }
.serial .info { user-select: text; }
.origin-all button {
  grid-column: 2;
  grid-row: 1 / 3;
  position: relative;
  z-index: 2;
  width: 44px;
  height: 44px;
  color: #627795;
  border-radius: 10px;
}
.origin-all .anticon { font-size: 16px; }
.origin-number .copy-number {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 44px;
  min-height: 44px;
  max-width: 100%;
  text-align: left;
}
.copy-number .anticon { flex: none; color: #627795; font-size: 15px; }
@container (max-width: 170px) {
  .copy-number { gap: 5px; }
  .copy-number .anticon { font-size: 14px; }
}
.origin button:active { color: var(--mw-blue); background-color: #eef5ff; }
/* 窄卡给完整时间和复制热区留位，空间仍不足时整组换行。 */
@container (max-width: 310px) {
  .origin-all time { letter-spacing: -.03em; }
}
</style>

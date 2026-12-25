<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { message } from 'ant-design-vue';
import { SwapOutlined } from '@ant-design/icons-vue';
import { returnToService, type TransferOrder } from '@/stores/aftersaleTransfers';
import { useUserStore } from '@/stores/user';
import { localAftersaleOrders } from '@/stores/creationLedger';
import OpActionModal from '@/views/tickets/components/operation/OpActionModal.vue';

const props = defineProps<{ order: TransferOrder }>();
const emit = defineEmits<{ close: [] }>();
const user = useUserStore();
const local = computed(() => localAftersaleOrders.value.find((o) => o.no === props.order.no));

const incoming = computed(() => {
  // 只看本次转交，不能向前查找有备注的旧记录。
  const latest = props.order.history[0];
  return latest?.direction === '客服转售后' && latest.note?.trim() ? latest : null;
});

const returnOpen = ref(false);
const note = ref('');
const error = ref('');

function setReturnOpen(open: boolean) {
  note.value = '';
  error.value = '';
  returnOpen.value = open;
}

watch([
  () => props.order.canReturn, () => props.order.ticketNo, () => props.order.settled,
  () => user.canAccess('aftersale'), () => user.name,
], () => setReturnOpen(false));

function submitReturn() {
  if (!returnOpen.value || !props.order.canReturn) return;
  try {
    const ticketNo = returnToService(props.order.no, note.value.trim(), user.name);
    setReturnOpen(false);
    message.success(`已转回客服单 ${ticketNo}`);
  } catch (err) {
    error.value = err instanceof Error && err.message ? err.message : '转回客服失败，请重试';
  }
}
</script>

<template>
  <a-modal open centered title="售后工单详情" :width="680" @cancel="emit('close')">
    <div class="transfer-detail">
      <a-descriptions size="small" :column="2">
        <a-descriptions-item label="售后工单号"><strong>{{ order.no }}</strong></a-descriptions-item>
        <a-descriptions-item label="关联客服单号"><strong>{{ order.ticketNo }}</strong></a-descriptions-item>
        <a-descriptions-item label="客服工单" :span="2">{{ order.ticketTitle }}</a-descriptions-item>
        <a-descriptions-item label="产品">{{ order.product }}</a-descriptions-item>
        <a-descriptions-item label="客户">{{ order.customer }}</a-descriptions-item>
        <a-descriptions-item label="服务类型">{{ order.serviceType }}</a-descriptions-item>
        <a-descriptions-item label="状态">
          <span class="status" :style="{ color: order.statusColor, background: order.statusBg }">{{ order.status }}</span>
        </a-descriptions-item>
        <template v-if="local">
          <a-descriptions-item label="联系电话">{{ local.phone }}</a-descriptions-item>
          <a-descriptions-item label="设备 SN">{{ local.payload.sn || '—' }}</a-descriptions-item>
          <a-descriptions-item label="服务方式">{{ local.payload.serviceMethod }}</a-descriptions-item>
          <a-descriptions-item label="地址">{{ local.address || '—' }}</a-descriptions-item>
          <a-descriptions-item label="故障描述" :span="2">{{ local.payload.fault }}</a-descriptions-item>
        </template>
      </a-descriptions>

      <section v-if="incoming" class="op-tip op-tip-info">
        <div class="entry-header">
          <strong>本次转交备注</strong>
          <span>{{ incoming.operator }}</span>
          <time>{{ incoming.at }}</time>
        </div>
        <div class="note">{{ incoming.note }}</div>
      </section>

      <h4>处理履历</h4>
      <a-timeline v-if="order.history.length" class="history">
        <a-timeline-item
          v-for="(entry, index) in order.history"
          :key="index"
          :color="index === 0 ? 'blue' : 'gray'"
        >
          <div class="entry-header">
            <strong>{{ entry.direction }}</strong>
            <span>{{ entry.operator }}</span>
            <time>{{ entry.at }}</time>
          </div>
          <div v-if="entry.note?.trim()" class="note">转交备注：{{ entry.note }}</div>
        </a-timeline-item>
      </a-timeline>
      <div v-else class="op-hint">暂无处理履历</div>
    </div>
    <template #footer>
      <a-button @click="emit('close')">关闭</a-button>
      <a-button v-if="order.canReturn && user.canAccess('aftersale')" type="primary" @click="setReturnOpen(true)">转回客服</a-button>
    </template>
  </a-modal>

  <OpActionModal
    v-if="order.canReturn && user.canAccess('aftersale')"
    :open="returnOpen"
    title="转回客服"
    :icon="SwapOutlined"
    ok-text="确认转回"
    @update:open="setReturnOpen"
    @ok="submitReturn"
  >
    <div class="op-form return-form">
      <div class="op-confirm" v-if="order.settled">关联客服单 <strong>{{ order.ticketNo }}</strong> 已结束，转回后由新咨询单承接。</div>
      <div class="op-confirm" v-else>确认转回关联客服单 <strong>{{ order.ticketNo }}</strong>？</div>
      <label class="op-field">
        <span class="op-label">转交备注（选填）</span>
        <a-textarea v-model:value="note" :rows="3" placeholder="请填写本次需要客服跟进的事项" />
      </label>
      <div v-if="error" class="error" role="alert">{{ error }}</div>
    </div>
  </OpActionModal>
</template>

<style scoped>
.transfer-detail, .return-form { overflow-wrap: anywhere; font-size: 13px; }
.transfer-detail { max-height: 65vh; overflow-y: auto; padding: 6px 8px 0 0; }
.transfer-detail :deep(.ant-descriptions-item-label) { font-size: 13px; color: var(--flowos-text-secondary); }
.transfer-detail :deep(.ant-descriptions-item-content) { font-size: 13px; min-width: 0; overflow-wrap: anywhere; }
.status { padding: 1px 8px; border-radius: 3px; font-size: 12px; font-weight: 600; }
.entry-header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; font-size: 12px; }
.entry-header strong { font-size: 13px; }
.entry-header time { margin-left: auto; font-variant-numeric: tabular-nums; }
.note { margin-top: 4px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; color: var(--flowos-text); }
h4 { margin: 14px 0 18px; padding-top: 12px; border-top: 1px solid #e5e7eb; font-size: 14px; }
.history .entry-header { color: var(--flowos-text-secondary); }
.history strong { color: #111827; }
.history :deep(.ant-timeline-item) { padding-bottom: 14px; }
.history :deep(.ant-timeline-item-last) { padding-bottom: 0; }
.history :deep(.ant-timeline-item-last > .ant-timeline-item-content) { min-height: 0; }
.error { color: #dc2626; }
</style>

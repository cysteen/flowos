<script setup lang="ts">
import { computed } from 'vue';
import { RightOutlined } from '@ant-design/icons-vue';
import { ticketListSourceLabel } from '@/views/tickets/types/createTicket';
import { maskText, type MobileTicket } from './model';
import TicketOrigin from './TicketOrigin.vue';
import WorkFinalContact from './WorkFinalContact.vue';

const props = defineProps<{ ticket: MobileTicket }>();
const issues = computed(() => [props.ticket.problemL1, props.ticket.problemL2, props.ticket.problemL3]
  .map(value => value?.trim()).filter((value): value is string => !!value && value !== '—'));
const address = computed(() => [props.ticket.customerRegion, props.ticket.customerAddress]
  .filter(value => value && value !== '—').join(' '));
</script>

<template>
  <div class="facts">
    <p v-if="ticket.customerGender && ticket.customerGender !== '—'" class="mw-pair gender">
      <span class="mw-key">客户性别</span><span class="mw-value">{{ ticket.customerGender }}</span>
    </p>
    <p v-if="address" class="address mw-value">{{ maskText(address) }}</p>
    <TicketOrigin :ticket="ticket" part="created" />
    <WorkFinalContact :ticket="ticket" />
    <dl class="attributes">
      <div><dt class="mw-key">业务类型</dt><dd class="mw-value">{{ ticket.businessType || '—' }}</dd></div>
      <div><dt class="mw-key">业务线</dt><dd class="mw-value">{{ ticket.businessLine || '—' }}</dd></div>
      <div><dt class="mw-key">产品分类</dt><dd class="mw-value">{{ ticket.productCategory || '—' }}</dd></div>
      <div><dt class="mw-key">工单来源</dt><dd class="mw-value">{{ ticketListSourceLabel(ticket) }}</dd></div>
      <div class="wide"><dt class="mw-key">产品名称</dt><dd class="mw-value">{{ maskText(ticket.product) || '—' }}</dd></div>
      <div class="wide">
        <dt class="mw-key">问题标签</dt>
        <dd v-if="issues.length" class="issues mw-value">
          <span v-for="(label, i) in issues" :key="i"><RightOutlined v-if="i" aria-hidden="true" />{{ maskText(label) }}</span>
        </dd>
        <dd v-else class="mw-value">—</dd>
      </div>
      <div class="wide"><dt class="mw-key">设备 SN</dt><dd class="mw-value">{{ ticket.sn || '—' }}</dd></div>
    </dl>
  </div>
</template>

<style scoped>
.facts { min-width: 0; overflow-wrap: anywhere; }
.gender, .address { margin-bottom: 6px; }
.attributes {
  display: grid;
  line-height: 20px;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr);
  gap: 4px var(--mw-pair-gap);
  margin: 6px 0 0;
  padding: 8px 10px;
  background: #f6f8fc;
  border-radius: 8px;
}
.attributes > div {
  display: grid;
  grid-template-columns: calc(4 * var(--mw-font-meta)) minmax(0, 1fr);
  align-items: baseline;
  column-gap: var(--mw-kv-gap);
  min-width: 0;
}
.wide { grid-column: 1 / -1; }
dd { min-width: 0; margin: 0; }
.issues { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 4px; }
.issues span { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
.issues .anticon { flex: none; font-size: 10px; color: #8292ab; }
@media (max-width: 359px) {
  .attributes {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.22fr);
    padding: 7px 8px;
    row-gap: 3px;
  }
}
</style>

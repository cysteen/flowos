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
    <p v-if="ticket.customerGender && ticket.customerGender !== '—'" class="address">客户性别 {{ ticket.customerGender }}</p>
    <p v-if="address" class="address">{{ maskText(address) }}</p>
    <TicketOrigin :ticket="ticket" part="created" />
    <WorkFinalContact :ticket="ticket" />
    <dl class="attributes">
      <div><dt>业务类型</dt><dd>{{ ticket.businessType || '—' }}</dd></div>
      <div><dt>业务线</dt><dd>{{ ticket.businessLine || '—' }}</dd></div>
      <div><dt>产品分类</dt><dd>{{ ticket.productCategory || '—' }}</dd></div>
      <div><dt>工单来源</dt><dd>{{ ticketListSourceLabel(ticket) }}</dd></div>
      <div class="wide"><dt>产品名称</dt><dd>{{ maskText(ticket.product) || '—' }}</dd></div>
      <div class="wide">
        <dt>问题标签</dt>
        <dd v-if="issues.length" class="issues">
          <span v-for="(label, i) in issues" :key="i"><RightOutlined v-if="i" aria-hidden="true" />{{ maskText(label) }}</span>
        </dd>
        <dd v-else>—</dd>
      </div>
      <div class="wide"><dt>设备 SN</dt><dd>{{ ticket.sn || '—' }}</dd></div>
    </dl>
  </div>
</template>

<style scoped>
.facts { color: #354761; font-size: var(--mw-font-body); line-height: 20px; }
.issues { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 6px; }
.address { margin-bottom: 6px; }
.attributes {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr);
  gap: 4px 10px;
  margin: 6px 0 0;
  padding: 8px 10px;
  background: #f6f8fc;
  border-radius: 8px;
}
.attributes > div { min-width: 0; display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: 7px; }
.wide { grid-column: 1 / -1; }
dt, .address { color: var(--mw-muted); font-size: var(--mw-font-meta); }
dd { margin: 0; }
.issues { gap: 2px 4px; }
.issues span { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
.issues .anticon { font-size: 10px; color: #8292ab; }
@media (max-width: 359px) {
  .attributes { padding: 7px 8px; gap: 3px 6px; }
  .attributes > div { gap: 4px; }
}
</style>

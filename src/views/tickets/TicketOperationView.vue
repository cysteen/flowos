<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDerivedTicketStore } from '@/stores/derivedTickets';
import { useFlashStore } from '@/stores/flash';
import { useRefundStore } from '@/stores/refund';
import { useXiaozhiStore } from '@/stores/xiaozhi';
import { TICKETS } from '@/mock/tickets';
import { refundMonitorExamples } from '@/mock/refund/seedTickets';
import { creationRevision, hydrateCreationRows } from '@/stores/creationLedger';
import { useUserStore } from '@/stores/user';
import { canViewTicketDetail } from './types/ticketAccess';

// Keep all existing standard-ticket behavior isolated from the business-form editor.
defineOptions({ name: 'TicketOperationView' });
const StandardTicketOperationView = defineAsyncComponent(() => import('./StandardTicketOperationView.vue'));
const route = useRoute();
const router = useRouter();
const derivedTickets = useDerivedTicketStore();
const user = useUserStore();
// These are the same persisted sources restored by the standard detail view.
// Restore them before deciding whether a direct ticket link is still valid.
const flash = useFlashStore();
const refund = useRefundStore();
const xiaozhi = useXiaozhiStore();
xiaozhi.hydrate();
hydrateCreationRows();
const ticketNo = computed(() => String(route.params.ticketNo ?? ''));
const sourceTicket = computed(() => {
  creationRevision.value;
  flash.revisionOf(ticketNo.value);
  refund.revisionOf(ticketNo.value);
  xiaozhi.revisionOf(ticketNo.value);
  return TICKETS.find((ticket) => ticket.no === ticketNo.value) ?? derivedTickets.find(ticketNo.value)
    ?? refundMonitorExamples.find(ticket => ticket.no === ticketNo.value);
});
const knownTicket = computed(() => {
  const ticket = sourceTicket.value;
  return !!ticket && canViewTicketDetail(ticket, {
    roleKey: user.roleKey,
    userName: user.name,
    groups: user.groups,
    canUseTickets: user.canAccess('tickets'),
    canUseQueryCenter: user.canAccess('query-center'),
    readonlyTickets: user.role.readonlyTickets,
  });
});
</script>

<template>
  <a-result v-if="!knownTicket" status="404" title="未找到工单或无查看权限">
    <template #extra><a-button type="primary" @click="router.push('/tickets')">返回工作台</a-button></template>
  </a-result>
  <StandardTicketOperationView v-else />
</template>

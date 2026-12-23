<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { type MobileTicket, useMobileWork } from './model';
import { claimState, claimTicket } from './mobileClaim';

const props = defineProps<{ ticket: MobileTicket; compact?: boolean }>();
const emit = defineEmits<{ claimed: [] }>();
const work = useMobileWork();
const route = useRoute();
const fromApproval = computed(() => route.query.from === 'approvals' || route.query.source === 'approvals');
const state = computed(() => claimState(work, props.ticket, fromApproval.value));
const claimLabel = computed(() => work.roleKey === 'complaint-handler' ? '领取' : '领取并处理');

function claim() {
  if (state.value === 'hidden') return;
  if (!claimTicket(work, props.ticket, fromApproval.value)) {
    work.notice('领取条件已变化，请重新查看工单');
    return;
  }
  work.notice(props.compact ? '已领取，工单已移入我的任务' : work.canEdit(props.ticket) ? '已领取，可在本页处理' : '已领取');
  emit('claimed');
}
</script>

<template>
  <template v-if="state === 'claimable'">
    <button v-if="compact" type="button" class="mw-row-action" @click.stop="claim">领取</button>
    <footer v-else class="claim">
      <button type="button" class="mw-primary" @click="claim">{{ claimLabel }}</button>
    </footer>
  </template>
</template>

<style scoped>
.claim {
  flex: none;
  padding: 8px 12px calc(8px + env(safe-area-inset-bottom, 0px));
  background: #fff;
  box-shadow: 0 -1px rgb(32 60 105 / 6%), 0 -5px 20px rgb(41 71 121 / 4%);
}
.claim button { width: 100%; min-height: 48px; border-radius: 12px; }
</style>

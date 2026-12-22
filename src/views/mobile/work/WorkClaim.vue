<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { useRoute } from 'vue-router';
import { type MobileTicket, useMobileWork } from './model';
import { claimState, claimTicket } from './mobileClaim';
import SignSheet from './SignSheet.vue';

const props = defineProps<{ ticket: MobileTicket; compact?: boolean }>();
const emit = defineEmits<{ claimed: [] }>();
const work = useMobileWork();
const route = useRoute();
const signing = ref(false);
const hintId = useId();
const fromApproval = computed(() => route.query.from === 'approvals');
const state = computed(() => claimState(work, props.ticket, fromApproval.value));

function claim() {
  if (signing.value || state.value === 'hidden') return;
  if (state.value === 'sign-in') {
    signing.value = true;
    return;
  }
  if (!claimTicket(work, props.ticket, fromApproval.value)) {
    work.notice('领取条件已变化，请重新查看工单');
    return;
  }
  work.notice(props.compact ? '已领取，工单已移入我的任务' : '已领取，可在本页处理');
  emit('claimed');
}
</script>

<template>
  <template v-if="state !== 'hidden'">
    <button
      v-if="compact" type="button" class="mw-row-action" :disabled="signing"
      :aria-haspopup="state === 'sign-in' ? 'dialog' : undefined"
      @click.stop="claim"
    >领取</button>
    <footer v-else class="claim">
      <p v-if="state === 'sign-in'" :id="hintId">请先签入话务，签入后再次点击领取</p>
      <button
        type="button" class="mw-primary" :disabled="signing"
        :aria-describedby="state === 'sign-in' ? hintId : undefined"
        :aria-haspopup="state === 'sign-in' ? 'dialog' : undefined"
        @click="claim"
      >领取并处理</button>
    </footer>
    <SignSheet
      v-if="signing" @close="signing = false"
      @signed="work.notice(compact ? '已签入，请再次点击领取' : '已签入，请点击「领取并处理」')"
    />
  </template>
</template>

<style scoped>
.claim {
  flex: none;
  padding: 8px 12px calc(8px + env(safe-area-inset-bottom, 0px));
  background: #fff;
  box-shadow: 0 -1px rgb(32 60 105 / 6%), 0 -5px 20px rgb(41 71 121 / 4%);
}
.claim p { margin: 0 0 6px; text-align: center; color: var(--mw-muted); font-size: var(--mw-font-meta); line-height: 18px; }
.claim button { width: 100%; min-height: 48px; border-radius: 12px; font-size: var(--mw-font-title); }
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { SMS_TEMPLATES, SMS_TEMPLATE_KIND_LABEL, fillTemplate } from '@/mock/notifyTemplates';
import type { Ticket } from '@/views/tickets/types/ticket';
import { maskText, useMobileWork } from './model';
import { useWorkContacts, type ContactTarget } from './workContacts';
import WorkFlowSelect from './WorkFlowSelect.vue';
import WorkProcessText from './WorkProcessText.vue';
import WorkSheet from './WorkSheet.vue';

const props = withDefaults(defineProps<{ ticket: Ticket; target?: ContactTarget }>(), { target: 'customer' });
const emit = defineEmits<{ close: [] }>();
const work = useMobileWork();
const contacts = useWorkContacts();
const recipient = computed(() => contacts.recipient(props.ticket, props.target));
const phone = computed(() => recipient.value.phone);
const labels = SMS_TEMPLATES.map(t => t.kind === 'plain' ? t.name : t.name + ' · ' + SMS_TEMPLATE_KIND_LABEL[t.kind]);
const selected = ref(labels[0]);
const template = computed(() => SMS_TEMPLATES[labels.indexOf(selected.value)]);
const content = ref('');
const segments = computed(() => Math.max(1, Math.ceil(content.value.length / 67)));
const changedRecipient = ref(false);
const canSend = computed(() => !changedRecipient.value && phone.value !== '—' && !!content.value.trim() && work.canHandle(props.ticket));

watch(recipient, () => { changedRecipient.value = true; }, { flush: 'sync' });
watch(() => props.ticket.no, () => { selected.value = labels[0]; });
watch([() => props.ticket.no, template], () => {
  const { no, product } = props.ticket;
  content.value = fillTemplate(template.value.content, {
    no, name: recipient.value.name, product: maskText(product || ''), agent: work.name,
  });
}, { immediate: true });

function send() {
  if (canSend.value && contacts.sendSms(props.ticket, template.value.name, content.value.trim(), props.target)) emit('close');
}
</script>

<template>
  <WorkSheet title="发送短信" @close="emit('close')">
    <div class="sms">
      <div class="recipient">
        <span>{{ recipient.label }} {{ recipient.name }}</span>
        <strong>{{ phone === '—' ? '暂无可用号码' : phone }}</strong>
      </div>
      <WorkFlowSelect v-model="selected" name="smsTemplate" label="短信模板" :options="labels" />
      <div>
        <WorkProcessText
          label="短信内容" required :value="content" placeholder="填写短信内容"
          @change="content = $event"
        />
        <div class="meta">
          <span>{{ content.includes('【科大讯飞】') ? '已含签名【科大讯飞】' : '未含签名' }}</span>
          <span>{{ content.length }} 字 · 约 {{ segments }} 条</span>
        </div>
      </div>
    </div>
    <template #footer>
      <div class="actions">
        <p v-if="changedRecipient" role="alert">联系信息已变化，请关闭后重新选择。</p>
        <p v-else>仅模拟发送，对方不会收到短信。</p>
        <button type="button" class="mw-secondary" @click="emit('close')">取消</button>
        <button type="button" class="mw-primary" :disabled="!canSend" @click="send">模拟发送</button>
      </div>
    </template>
  </WorkSheet>
</template>

<style scoped>
.sms { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.recipient, .meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; }
.recipient { font-size: var(--mw-font-body); }
.recipient strong { font-weight: 600; font-variant-numeric: tabular-nums; }
.meta, .actions p { color: var(--mw-muted); font-size: var(--mw-font-meta); }
.meta { justify-content: space-between; margin-top: 6px; }
.actions {
  flex: none;
  display: grid;
  grid-template-columns: 1fr 2fr;
  gap: 10px;
  padding: 0 16px 12px;
}
.actions p { grid-column: 1 / -1; text-align: center; }
.actions button { border-radius: 12px; }
.actions .mw-secondary { font-size: var(--mw-font-compact); }
.actions .mw-primary { font-size: var(--mw-font-title); }
</style>

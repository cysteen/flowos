<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import { EditOutlined, MessageOutlined, PhoneOutlined } from '@ant-design/icons-vue';
import type { Ticket } from '@/views/tickets/types/ticket';
import { useMobileWork } from './model';
import { openContactKey, useWorkContacts } from './workContacts';
import WorkSheet from './WorkSheet.vue';

const props = defineProps<{ ticket: Ticket }>();
const work = useMobileWork();
const contacts = useWorkContacts();
const openContact = inject(openContactKey);
const to = computed(() => contacts.recipient(props.ticket, 'final'));
const editable = computed(() => work.canEdit(props.ticket));
const open = ref(false);
const name = ref('');
const phone = ref('');
const clear = ref(false);
const error = ref('');
const changed = computed(() => !!(name.value.trim() || phone.value.trim() || clear.value));
const discarding = ref(false);

function close() {
  if (discarding.value) discarding.value = false;
  else if (changed.value) discarding.value = true;
  else reset();
}

function reset() {
  open.value = discarding.value = clear.value = false;
  name.value = phone.value = error.value = '';
}

function save() {
  error.value = contacts.save(props.ticket, name.value, phone.value, clear.value);
  if (!error.value) reset();
}
</script>

<template>
  <div v-if="editable || to.final" class="contact" role="group" aria-label="最终联系人">
    <div class="info">
      <span class="mw-key">最终联系人</span>
      <div v-if="to.final" class="details">
        <span class="mw-value">{{ to.name }}</span>
        <span class="phone">
          <span class="mw-value">{{ to.phone }}</span>
          <button v-if="editable" type="button" class="edit" aria-label="编辑最终联系人" title="编辑最终联系人" aria-haspopup="dialog" @click="open = true">
            <EditOutlined aria-hidden="true" />
          </button>
        </span>
      </div>
    </div>
    <div v-if="to.final && to.phone !== '—' && work.canHandle(ticket) && openContact" class="contact-actions">
      <button type="button" aria-label="拨打最终联系人电话" aria-haspopup="dialog" @click="openContact('final', 'phone')">
        <PhoneOutlined aria-hidden="true" />
      </button>
      <button type="button" aria-label="向最终联系人发送短信" aria-haspopup="dialog" @click="openContact('final', 'sms')">
        <MessageOutlined aria-hidden="true" />
      </button>
    </div>
    <button v-if="editable && !to.final" type="button" class="setup" aria-label="设置最终联系人" aria-haspopup="dialog" @click="open = true">设置</button>
  </div>
  <WorkSheet v-if="open" :title="discarding ? '放弃修改？' : '最终联系人'" :protect-close="changed" @close="close">
    <div v-if="discarding" class="buttons">
      <button type="button" class="mw-secondary" @click="reset">放弃修改</button>
      <button type="button" class="mw-primary" @click="close">继续编辑</button>
    </div>
    <form v-else class="editor" autocomplete="off" @submit.prevent="save" @input="error = ''">
      <p>仅用于本工单，可分别向客户和最终联系人拨打电话、发送短信。</p>
      <label v-if="to.final" class="clear">
        <input v-model="clear" type="checkbox" />清除最终联系人
      </label>
      <template v-if="!clear">
        <p v-if="to.final">只需填写要修改的项目，留空保留原值。</p>
        <label class="mw-field-row">
          <span class="mw-key">联系人姓名</span>
          <input v-model="name" class="mw-field-input" type="text" :placeholder="to.final ? to.name : '请输入姓名'" enterkeyhint="next" />
        </label>
        <label class="mw-field-row">
          <span class="mw-key">联系人手机号</span>
          <input v-model="phone" class="mw-field-input" type="tel" inputmode="tel" :placeholder="to.final ? to.phone : '请输入 11 位手机号'" enterkeyhint="done" />
        </label>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="buttons">
        <button type="button" class="mw-secondary" @click="close">取消</button>
        <button type="submit" class="mw-primary" :disabled="to.final && !changed">{{ clear ? '确认清除' : '保存' }}</button>
      </div>
    </form>
  </WorkSheet>
</template>

<style scoped>
.contact { display: flex; align-items: center; gap: 4px; padding-block: 4px; }
.info, .details { display: flex; align-items: center; flex-wrap: wrap; min-width: 0; column-gap: var(--mw-kv-gap); }
.info { flex: 1; }
.phone { display: inline-flex; align-items: center; min-width: 0; font-variant-numeric: tabular-nums; }
.phone .mw-value { min-width: 0; overflow-wrap: anywhere; }
.edit, .setup { flex: none; min-width: 44px; min-height: 44px; color: var(--mw-blue); }
.edit { display: grid; place-items: center; border-radius: 50%; }
.edit .anticon { font-size: 16px; }
.edit:active { background: #eff5ff; }
.setup { text-align: right; font-size: var(--mw-font-compact); }
.editor { display: grid; gap: 12px; font-size: var(--mw-font-body); color: var(--mw-text); }
.editor p { color: var(--mw-muted); font-size: var(--mw-font-meta); }
.editor [role="alert"] { color: #c5303f; }
.editor .mw-field-input { min-height: 46px; }
.editor input:focus { outline: 1px solid var(--mw-blue); }
.clear { min-height: 44px; display: flex; gap: 8px; align-items: center; }
.clear input { width: 18px; height: 18px; accent-color: var(--mw-blue); }
.buttons { display: grid; grid-template-columns: 1fr 1.6fr; gap: 10px; }
.buttons :disabled { opacity: .5; }
</style>

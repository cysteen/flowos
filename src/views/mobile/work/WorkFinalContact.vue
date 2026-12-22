<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import { MessageOutlined, PhoneOutlined } from '@ant-design/icons-vue';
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
      <span>最终联系人</span>
      <div v-if="to.final" class="details">
        <strong>{{ to.name }}</strong>
        <span>{{ to.phone }}</span>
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
    <button v-if="editable" type="button" class="edit" :aria-label="to.final ? '编辑最终联系人' : '设置最终联系人'" aria-haspopup="dialog" @click="open = true">
      {{ to.final ? '编辑' : '设置' }}
    </button>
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
        <label>联系人姓名
          <input v-model="name" type="text" :placeholder="to.final ? to.name : '请输入姓名'" enterkeyhint="next" />
        </label>
        <label>联系人手机号
          <input v-model="phone" type="tel" inputmode="tel" :placeholder="to.final ? to.phone : '请输入 11 位手机号'" enterkeyhint="done" />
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
.contact { display: flex; align-items: center; gap: 4px; padding-block: 4px; color: var(--mw-muted); font-size: var(--mw-font-body); }
.info { flex: 1; min-width: 0; display: flex; align-items: baseline; flex-wrap: wrap; gap: 0 8px; }
.details { display: flex; flex-wrap: wrap; gap: 0 6px; white-space: nowrap; color: #53647c; font-variant-numeric: tabular-nums; }
.contact strong { font-weight: 500; color: var(--mw-text); }
.edit { flex: none; min-width: 44px; min-height: 44px; text-align: right; color: var(--mw-blue); font-size: var(--mw-font-compact); }
.editor { display: grid; gap: 12px; font-size: var(--mw-font-body); color: var(--mw-text); }
.editor p { color: var(--mw-muted); font-size: var(--mw-font-meta); }
.editor [role="alert"] { color: #c5303f; }
.editor input:not([type="checkbox"]) {
  display: block; width: 100%; min-height: 46px; margin-top: 5px; padding: 8px 10px;
  border: 0; border-radius: 10px; background: var(--mw-bg); color: inherit; font-size: var(--mw-font-edit);
}
.editor input:focus { outline: 1px solid var(--mw-blue); }
.clear { min-height: 44px; display: flex; gap: 8px; align-items: center; }
.clear input { width: 18px; height: 18px; accent-color: var(--mw-blue); }
.buttons { display: grid; grid-template-columns: 1fr 1.6fr; gap: 10px; }
.buttons .mw-primary { font-size: var(--mw-font-title); }
.buttons .mw-secondary { font-size: var(--mw-font-compact); }
.buttons :disabled { opacity: .5; }
</style>

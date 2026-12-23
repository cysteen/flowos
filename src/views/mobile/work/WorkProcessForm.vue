<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { sendErrors, type SendErrors } from './mobileProcess';
import { isKeChuangProduct } from '@/mock/ticketDetail';
import type { Ticket } from '@/views/tickets/types/ticket';
import {
  LEAD_CATEGORY_OPTIONS, LEAD_STAGE_OPTIONS, LOGISTICS_FIELDS, PROCESS_SERVICE_TYPE_OPTIONS,
  RESOLUTION_CONCLUSION_OPTIONS, SERVICE_SOLUTION_CONCLUSION, SERVICE_SOLUTION_OPTIONS,
  SERVICE_TYPE_TO_METHODS, type ProcessFormDraft,
} from '@/views/tickets/types/operation';
import WorkProcessSelect from './WorkProcessSelect.vue';
import WorkProcessText from './WorkProcessText.vue';
import { RESULT_LIMIT } from './mobileText';
import WorkProcessComplaint from './WorkProcessComplaint.vue';
import WorkReadField from './WorkReadField.vue';

const props = defineProps<{ ticket: Ticket; modelValue: ProcessFormDraft; readonly?: boolean; resultMeta?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: ProcessFormDraft] }>();
const form = computed(() => props.modelValue);
const complaint = computed(() => props.ticket.type === '投诉');
const consult = computed(() => props.ticket.type === '咨询');
const methods = computed(() => SERVICE_TYPE_TO_METHODS[form.value.serviceType] ?? []);
const fields = ref<HTMLElement>();

const checked = ref(false);
const errors = computed<SendErrors>(() => checked.value ? sendErrors(props.ticket, form.value) : {});
watch(() => props.ticket.no, () => { checked.value = false; });

async function focusFirstError() {
  await nextTick();
  const root = fields.value;
  if (!root) return;
  for (const section of root.querySelectorAll('details')) {
    if (section.querySelector('[aria-invalid="true"]')) section.open = true;
  }
  const first = root.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!first) return;
  const control = first.querySelector('button') ?? first;
  control.focus({ preventScroll: true });
  const main = first.closest<HTMLElement>('main.reading');
  if (main) main.scrollTop += first.getBoundingClientRect().top - main.getBoundingClientRect().top - 50;
}

function validateSend() {
  checked.value = true;
  if (!Object.keys(errors.value).length) return true;
  void focusFirstError();
  return false;
}

defineExpose({ validateSend });

function patch(fields: Partial<ProcessFormDraft>) {
  if (props.readonly) return;
  emit('update:modelValue', { ...form.value, ...fields });
}

function chooseService(serviceType: string) {
  const options = SERVICE_TYPE_TO_METHODS[serviceType] ?? [];
  const current = form.value.serviceMethod;
  patch({ serviceType, serviceMethod: options.includes(current) ? current : options[0] ?? '' });
}

function chooseConclusion(conclusion: string) {
  patch({
    conclusion,
    serviceSolution: complaint.value && conclusion === SERVICE_SOLUTION_CONCLUSION ? form.value.serviceSolution : '',
  });
}
</script>

<template>
  <div ref="fields" :key="ticket.no" class="process-fields">
    <section>
      <h3 class="mw-section-title">处理记录</h3>
      <WorkProcessText :readonly="readonly"
        v-if="consult || complaint" data-field="cause" label="问题原因" required :value="form.problemCause"
        placeholder="描述问题原因" :files="form.problemCauseAttachments" :missing="!!errors.problemCause"
        @change="patch({ problemCause: $event })" @files="patch({ problemCauseAttachments: $event })"
      />
      <WorkProcessText :readonly="readonly"
        data-field="result" :meta="resultMeta" start-at-end label="处理结果" required :value="form.processResult" :limit="RESULT_LIMIT"
        placeholder="填写本次处理进展和后续安排" :files="form.processResultAttachments" :missing="!!errors.processResult"
        @change="patch({ processResult: $event })" @files="patch({ processResultAttachments: $event })"
      />
    </section>
    <section data-field="service">
      <h3 class="mw-section-title">服务与结论</h3>
      <WorkProcessSelect :readonly="readonly || !(consult || complaint)"
        label="服务类型" required :value="form.serviceType" :options="PROCESS_SERVICE_TYPE_OPTIONS"
        :missing="!!errors.serviceType" @change="chooseService"
      />
      <WorkProcessSelect :readonly="readonly || !(consult || complaint)"
        label="服务方式" required :value="form.serviceMethod" :options="methods"
        :missing="!!errors.serviceMethod && !!form.serviceType"
        :placeholder="form.serviceType ? '请选择' : '先选服务类型'" @change="patch({ serviceMethod: $event })"
      />
      <template v-if="ticket.type === '商机'">
        <WorkProcessSelect :readonly="readonly"
          label="商机分类" required :value="form.leadCategory" :options="LEAD_CATEGORY_OPTIONS"
          :missing="!!errors.leadCategory" @change="patch({ leadCategory: $event })"
        />
        <WorkProcessSelect :readonly="readonly"
          label="商机解决结论" required :value="form.leadStage" :options="LEAD_STAGE_OPTIONS"
          :missing="!!errors.leadStage" @change="patch({ leadStage: $event as ProcessFormDraft['leadStage'] })"
        />
        <WorkReadField v-if="readonly" label="商机编号" :value="form.leadNo" />
        <label v-else class="mw-field-row"><span>商机编号</span>
          <input class="mw-field-input"
            :value="form.leadNo" maxlength="64" placeholder="CRM 商机单号（选填）"
            @input="patch({ leadNo: ($event.target as HTMLInputElement).value })"
          />
        </label>
      </template>
      <template v-else>
        <WorkProcessSelect :readonly="readonly"
          label="问题解决结论" required :value="form.conclusion" :options="RESOLUTION_CONCLUSION_OPTIONS"
          :missing="!!errors.conclusion" @change="chooseConclusion"
        />
        <WorkProcessSelect :readonly="readonly"
          v-if="complaint && form.conclusion === SERVICE_SOLUTION_CONCLUSION"
          label="退让方案" required :value="form.serviceSolution" :options="SERVICE_SOLUTION_OPTIONS"
          :missing="!!errors.serviceSolution" @change="patch({ serviceSolution: $event })"
        />
        <WorkReadField v-if="ticket.type === '建议' && readonly" label="是否采纳"
          :value="form.suggestAccepted == null ? '' : form.suggestAccepted ? '是' : '否'" />
        <div v-else-if="ticket.type === '建议'" class="mw-field-row" role="group" aria-label="是否采纳">
          <span>是否采纳</span>
          <div class="accept">
            <button
              v-for="v in [true, false]" :key="String(v)" type="button" :aria-pressed="form.suggestAccepted === v"
              @click="patch({ suggestAccepted: v })"
            >{{ v ? '是' : '否' }}</button>
          </div>
        </div>
      </template>
    </section>
    <section v-if="consult && isKeChuangProduct(ticket.businessLine)">
      <h3 class="mw-section-title">物流信息</h3>
      <template v-for="{ key, label } in LOGISTICS_FIELDS" :key="key">
        <WorkReadField v-if="readonly" :label="label" :value="form[key]" />
        <label v-else class="mw-field-row"><span>{{ label }}</span>
          <input class="mw-field-input" :value="form[key]" :placeholder="'请输入' + label" @input="patch({ [key]: ($event.target as HTMLInputElement).value })" />
        </label>
      </template>
    </section>
    <WorkProcessComplaint :readonly="readonly" v-if="complaint" :form="form" :ticket="ticket" :errors="errors" @patch="patch" />
  </div>
</template>

<style scoped>
.process-fields, section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; min-width: 0; font-size: var(--mw-font-body); font-weight: 400; }
section:first-child { gap: 8px; }
section + section { border-top: 1px solid var(--mw-line); padding-top: 10px; }
.accept { display: flex; gap: 8px; align-items: center; }
.mw-field-row > .mw-field-input, .accept button { font-size: var(--mw-font-body); font-weight: 400; }
.accept button { min-width: 44px; min-height: 44px; flex: 1; background: var(--mw-bg); border-radius: 10px; }
.accept [aria-pressed="true"] { color: var(--mw-blue); background: #eaf2ff; }
@media (max-width: 359px), (max-height: 650px) {
  .process-fields, section { gap: 8px; }
  section + section { padding-top: 8px; }
}
</style>

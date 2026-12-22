<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { isKeChuangProduct } from '@/mock/ticketDetail';
import type { Ticket } from '@/views/tickets/types/ticket';
import {
  LEAD_CATEGORY_OPTIONS, LEAD_STAGE_OPTIONS, LOGISTICS_FIELDS, PROCESS_SERVICE_TYPE_OPTIONS,
  RESOLUTION_CONCLUSION_OPTIONS, SERVICE_SOLUTION_CONCLUSION, SERVICE_SOLUTION_OPTIONS,
  SERVICE_TYPE_TO_METHODS, type ProcessFormDraft,
} from '@/views/tickets/types/operation';
import WorkProcessSelect from './WorkProcessSelect.vue';
import WorkProcessText from './WorkProcessText.vue';
import WorkProcessComplaint from './WorkProcessComplaint.vue';

const props = defineProps<{ ticket: Ticket; modelValue: ProcessFormDraft }>();
const emit = defineEmits<{ 'update:modelValue': [value: ProcessFormDraft] }>();
const form = computed(() => props.modelValue);
const complaint = computed(() => props.ticket.type === '投诉');
const consult = computed(() => props.ticket.type === '咨询');
const methods = computed(() => SERVICE_TYPE_TO_METHODS[form.value.serviceType] ?? []);
const fields = ref<HTMLElement>();

async function focusField(name: 'cause' | 'result' | 'service') {
  await nextTick();
  const root = fields.value;
  if (!root) return;
  let control: HTMLTextAreaElement | HTMLSelectElement | null;
  if (name === 'service') {
    // 建议、商机的服务信息只读，定位到该区第一个可选项。
    const section = root.querySelector('[data-field="service"]');
    const choices = (section?.querySelector('.pair') ?? section)?.querySelectorAll<HTMLSelectElement>('select:enabled');
    control = choices ? Array.from(choices).find(el => !el.value) ?? choices[0] : null;
  } else {
    control = root.querySelector<HTMLTextAreaElement>(`[data-field="${name}"] textarea`)
      ?? root.querySelector<HTMLTextAreaElement>('[data-field="result"] textarea');
  }
  if (!control) return;
  control.focus({ preventScroll: true });
  const main = control.closest<HTMLElement>('main.reading');
  if (!main) return;
  // 给字段名和附件入口留出空间，不滚动外层页面。
  main.scrollTop += control.getBoundingClientRect().top - main.getBoundingClientRect().top - 48;
}

defineExpose({ focusField });

function patch(fields: Partial<ProcessFormDraft>) {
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
      <WorkProcessText
        v-if="consult || complaint" data-field="cause" label="问题原因" required :value="form.problemCause"
        placeholder="描述问题原因" :files="form.problemCauseAttachments"
        @change="patch({ problemCause: $event })" @files="patch({ problemCauseAttachments: $event })"
      />
      <WorkProcessText
        data-field="result" start-at-end label="处理结果" required :value="form.processResult"
        placeholder="填写本次处理进展和后续安排" :files="form.processResultAttachments"
        @change="patch({ processResult: $event })" @files="patch({ processResultAttachments: $event })"
      />
    </section>
    <section data-field="service">
      <h3 class="mw-section-title">服务与结论</h3>
      <div v-if="consult || complaint" class="pair">
        <WorkProcessSelect
          label="服务类型" required :value="form.serviceType" :options="PROCESS_SERVICE_TYPE_OPTIONS"
          @change="chooseService"
        />
        <WorkProcessSelect
          label="服务方式" required :value="form.serviceMethod" :options="methods"
          :placeholder="form.serviceType ? '请选择' : '先选服务类型'" @change="patch({ serviceMethod: $event })"
        />
      </div>
      <dl v-else>
        <dt>服务类型</dt><dd>{{ form.serviceType }}</dd>
        <dt>服务方式</dt><dd>{{ form.serviceMethod }}</dd>
      </dl>
      <template v-if="ticket.type === '商机'">
        <WorkProcessSelect
          label="商机分类" required :value="form.leadCategory" :options="LEAD_CATEGORY_OPTIONS"
          @change="patch({ leadCategory: $event })"
        />
        <WorkProcessSelect
          label="商机解决结论" required :value="form.leadStage" :options="LEAD_STAGE_OPTIONS"
          @change="patch({ leadStage: $event as ProcessFormDraft['leadStage'] })"
        />
        <label>商机编号
          <input
            :value="form.leadNo" maxlength="64" placeholder="CRM 商机单号（选填）"
            @input="patch({ leadNo: ($event.target as HTMLInputElement).value })"
          />
        </label>
      </template>
      <template v-else>
        <WorkProcessSelect
          label="问题解决结论" required :value="form.conclusion" :options="RESOLUTION_CONCLUSION_OPTIONS"
          @change="chooseConclusion"
        />
        <WorkProcessSelect
          v-if="complaint && form.conclusion === SERVICE_SOLUTION_CONCLUSION"
          label="退让方案" required :value="form.serviceSolution" :options="SERVICE_SOLUTION_OPTIONS"
          @change="patch({ serviceSolution: $event })"
        />
        <div v-if="ticket.type === '建议'" class="accept" role="group" aria-label="是否采纳">
          是否采纳
          <button
            v-for="v in [true, false]" :key="String(v)" type="button" :aria-pressed="form.suggestAccepted === v"
            @click="patch({ suggestAccepted: v })"
          >{{ v ? '是' : '否' }}</button>
        </div>
      </template>
    </section>
    <section v-if="consult && isKeChuangProduct(ticket.businessLine)">
      <h3 class="mw-section-title">物流信息</h3>
      <label v-for="{ key, label } in LOGISTICS_FIELDS" :key="key">{{ label }}
        <input :value="form[key]" :placeholder="'请输入' + label" @input="patch({ [key]: ($event.target as HTMLInputElement).value })" />
      </label>
    </section>
    <WorkProcessComplaint v-if="complaint" :form="form" :ticket="ticket" @patch="patch" />
  </div>
</template>

<style scoped>
.process-fields, section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; min-width: 0; font-size: var(--mw-font-body); }
section:first-child { gap: 8px; }
section + section { border-top: 1px solid var(--mw-line); padding-top: 10px; }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 8px; }
dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 12px; margin: 0; }
dt { color: var(--mw-muted); }
dd { margin: 0; font-weight: 500; }
input {
  display: block; margin-top: 4px; width: 100%; min-height: 44px; border: 0;
  background: var(--mw-bg); border-radius: 10px; padding: 8px 10px; font-size: var(--mw-font-edit);
}
input:focus { outline: 1px solid var(--mw-blue); background: white; }
.accept { display: flex; gap: 8px; align-items: center; }
.accept button { min-height: 44px; flex: 1; background: var(--mw-bg); border-radius: 10px; }
.accept button:first-child { margin-left: 10px; }
.accept [aria-pressed="true"] { color: var(--mw-blue); background: #eaf2ff; font-weight: 600; }
@media (max-width: 359px), (max-height: 650px) {
  .process-fields, section { gap: 8px; }
  section + section { padding-top: 8px; }
}
</style>

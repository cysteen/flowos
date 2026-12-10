<script setup lang="ts">
// 批量设置画像（PRD 6.5）：每维另加「不修改」，默认「不修改」；保存后逐人写入并记审计
import { ref, watch } from 'vue';
import { message } from 'ant-design-vue';
import { TeamOutlined } from '@ant-design/icons-vue';
import OpActionModal from '@/views/tickets/components/operation/OpActionModal.vue';
import { useDispatchStore } from '@/stores/dispatch';
import { PROFICIENCIES, type Proficiency } from '@/views/tickets/types/dispatch';

const props = defineProps<{ open: boolean; names: string[] }>();
const emit = defineEmits<{ 'update:open': [v: boolean]; done: [] }>();
const store = useDispatchStore();

const proficiency = ref<Proficiency | 'keep'>('keep');
const personalSwitch = ref<'keep' | 'on' | 'off'>('keep');
watch(() => props.open, (v) => {
  if (v) {
    proficiency.value = 'keep';
    personalSwitch.value = 'keep';
  }
});

function submit() {
  const profilePatch = {};
  const hasProfileChange = proficiency.value !== 'keep';
  const hasSwitchChange = personalSwitch.value !== 'keep';
  if (!hasProfileChange && !hasSwitchChange) {
    message.warning('请选择需要批量修改的内容');
    return;
  }

  if (hasProfileChange) {
    const result = store.batchSetProfile(
      props.names,
      profilePatch,
      proficiency.value === 'keep' ? undefined : proficiency.value,
    );
    if (!result.ok) { message.error(result.message); return; }
  }
  if (hasSwitchChange) {
    const on = personalSwitch.value === 'on';
    for (const name of props.names) {
      const switchResult = store.setPersonalSwitch(name, on);
      if (!switchResult.ok) {
        message.error(switchResult.message || `${name}的接收派单开关设置失败`);
        return;
      }
    }
  }
  const changes = [
    hasProfileChange ? '熟练度' : '',
    hasSwitchChange ? `接收派单已${personalSwitch.value === 'on' ? '开启' : '关闭'}` : '',
  ].filter(Boolean).join('、');
  message.success(`已为 ${props.names.length} 名坐席更新：${changes}`);
  emit('update:open', false);
  emit('done');
}
</script>

<template>
  <OpActionModal
    :open="open"
    title="批量设置"
    :subtitle="`已选 ${names.length} 名坐席`"
    :icon="TeamOutlined"
    ok-text="保存"
    :width="520"
    @update:open="emit('update:open', $event)"
    @ok="submit"
  >
    <div class="op-form bp-form">
      <div class="bp-row">
        <span class="bp-k">熟练度</span>
        <a-radio-group v-model:value="proficiency" class="bp-options bp-options-four" option-type="button" button-style="solid">
          <a-radio-button value="keep">不修改</a-radio-button>
          <a-radio-button v-for="p in PROFICIENCIES" :key="p" :value="p">{{ p }}</a-radio-button>
        </a-radio-group>
      </div>
      <div class="bp-row">
        <span class="bp-k">接收派单</span>
        <div class="bp-control">
          <a-radio-group v-model:value="personalSwitch" class="bp-options" option-type="button" button-style="solid">
            <a-radio-button value="keep">不修改</a-radio-button>
            <a-radio-button value="on">开启</a-radio-button>
            <a-radio-button value="off">关闭</a-radio-button>
          </a-radio-group>
          <span class="bp-tip">关闭后不再参与系统自动选人，已分派工单不受影响</span>
        </div>
      </div>
    </div>
  </OpActionModal>
</template>

<style scoped>
.bp-form { display: flex; flex-direction: column; gap: 12px; padding-top: 4px; }
.bp-row { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid #e8edf3; border-radius: 8px; background: #fafbfc; }
.bp-k { color: #1f2937; font-size: 13px; font-weight: 600; }
.bp-control { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.bp-options { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); width: 100%; }
.bp-options-four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.bp-options :deep(.ant-radio-button-wrapper) { text-align: center; padding-inline: 8px; height: 32px; line-height: 30px; font-size: 13px; }
.bp-tip { color: #86909c; font-size: 12px; line-height: 18px; }
</style>
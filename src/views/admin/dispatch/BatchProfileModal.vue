<script setup lang="ts">
// 批量派单设置：技能、熟练度与接收派单默认不修改。
import { ref, watch } from 'vue';
import { message } from 'ant-design-vue';
import { TeamOutlined } from '@ant-design/icons-vue';
import OpActionModal from '@/views/tickets/components/operation/OpActionModal.vue';
import { useDispatchStore } from '@/stores/dispatch';
import PersonalSkillsEditor from './PersonalSkillsEditor.vue';
import { PROFICIENCIES, type AgentProfile, type Proficiency } from '@/views/tickets/types/dispatch';

const props = defineProps<{ open: boolean; names: string[] }>();
const emit = defineEmits<{ 'update:open': [v: boolean]; done: [] }>();
const store = useDispatchStore();

const skillMode = ref<'keep' | 'edit'>('keep');
const defaultSkillProfile = (): AgentProfile => ({ businessTypes: 'any', ticketTypes: 'any', products: 'any', problems: 'any', customerTypes: 'any', skills: 'any' });
const skillProfile = ref<AgentProfile>(defaultSkillProfile());
const proficiency = ref<Proficiency | 'keep'>('keep');
const personalSwitch = ref<'keep' | 'on' | 'off'>('keep');
watch(() => props.open, (v) => {
  if (v) {
    skillMode.value = 'keep';
    skillProfile.value = defaultSkillProfile();
    proficiency.value = 'keep';
    personalSwitch.value = 'keep';
  }
});

function submit() {
  const skillChanged = skillMode.value === 'edit';
  if (skillChanged && Array.isArray(skillProfile.value.skills) && !skillProfile.value.skills.length) {
    message.warning('请添加个人技能，或选择不限制');
    return;
  }
  const profilePatch: Partial<AgentProfile> = skillChanged ? { skills: skillProfile.value.skills } : {};
  const hasProfileChange = skillChanged || proficiency.value !== 'keep';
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
    skillChanged ? '个人技能' : '',
    proficiency.value !== 'keep' ? '熟练度' : '',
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
        <span class="bp-k">个人技能</span>
        <a-radio-group v-model:value="skillMode" class="bp-options bp-options-two">
          <a-radio value="keep">不修改</a-radio><a-radio value="edit">修改技能</a-radio>
        </a-radio-group>
        <template v-if="skillMode === 'edit'">
          <PersonalSkillsEditor v-model="skillProfile" />
          <span class="bp-tip">保存后统一替换所选坐席的个人技能。</span>
        </template>
      </div>
      <div class="bp-row">
        <span class="bp-k">熟练度</span>
        <a-radio-group v-model:value="proficiency" class="bp-options bp-options-four">
          <a-radio value="keep">不修改</a-radio>
          <a-radio v-for="p in PROFICIENCIES" :key="p" :value="p">{{ p }}</a-radio>
        </a-radio-group>
      </div>
      <div class="bp-row">
        <span class="bp-k">接收派单</span>
        <div class="bp-control">
          <a-radio-group v-model:value="personalSwitch" class="bp-options">
            <a-radio value="keep">不修改</a-radio>
            <a-radio value="on">开启</a-radio>
            <a-radio value="off">关闭</a-radio>
          </a-radio-group>
          <span class="bp-tip">关闭后不再参与系统自动选人，已分派工单不受影响</span>
        </div>
      </div>
    </div>
  </OpActionModal>
</template>

<style scoped>
.bp-form { display: flex; flex-direction: column; gap: 0; padding: 4px 0; }
.bp-row { display: grid; grid-template-columns: 70px minmax(0, 1fr); align-items: baseline; gap: 10px 12px; padding: 14px 0; }
.bp-row + .bp-row { border-top: 1px solid #eef0f3; }
.bp-k { color: #475569; font-size: 13px; line-height: 28px; }
.bp-control { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.bp-options { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; min-height: 28px; }
.bp-options :deep(.ant-radio-wrapper) { margin: 0; font-size: 13px; line-height: 28px; }
.bp-row > :deep(.personal-skills), .bp-row > .bp-tip { grid-column: 2; }
.bp-row > :deep(.personal-skills) { padding: 10px 12px; border-radius: 6px; border: 1px solid #e8edf3; background: #fafbfc; }
.bp-tip { color: #86909c; font-size: 12px; line-height: 18px; }
</style>
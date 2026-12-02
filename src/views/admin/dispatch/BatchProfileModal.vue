<script setup lang="ts">
// 批量设置画像（PRD 6.5）：每维另加「不修改」，默认「不修改」；保存后逐人写入并记审计
import { computed, ref, watch } from 'vue';
import { message } from 'ant-design-vue';
import { TeamOutlined } from '@ant-design/icons-vue';
import OpActionModal from '@/views/tickets/components/operation/OpActionModal.vue';
import { useDispatchStore } from '@/stores/dispatch';
import { PROFICIENCIES, type Proficiency } from '@/views/tickets/types/dispatch';
import ProfileDimEditor from './ProfileDimEditor.vue';
import { keepDraft, patchFromDraft, type ProfileDraft } from './profileDraft';

const props = defineProps<{ open: boolean; names: string[] }>();
const emit = defineEmits<{ 'update:open': [v: boolean]; done: [] }>();
const store = useDispatchStore();

/** 所选坐席所属组的并集：问题分类「指定」范围取这些组在问题分类管理中处理的分类 */
const groupIds = computed(() => [...new Set(props.names.flatMap((n) => store.agentOf(n)?.groupIds ?? []))]);
const draft = ref<ProfileDraft>(keepDraft());
const proficiency = ref<Proficiency | 'keep'>('keep');
const personalSwitch = ref<'keep' | 'on' | 'off'>('keep');
watch(() => props.open, (v) => {
  if (v) {
    draft.value = keepDraft();
    proficiency.value = 'keep';
    personalSwitch.value = 'keep';
  }
});

function submit() {
  const profilePatch = patchFromDraft(draft.value);
  const hasProfileChange = Object.keys(profilePatch).length > 0 || proficiency.value !== 'keep';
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
    hasProfileChange ? '人员画像' : '',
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
    title="批量设置画像"
    :subtitle="`已选 ${names.length} 名坐席`"
    :icon="TeamOutlined"
    ok-text="保存"
    :width="680"
    @update:open="emit('update:open', $event)"
    @ok="submit"
  >
    <div class="op-form">
      <ProfileDimEditor v-model="draft" allow-keep :group-ids="groupIds" />
      <div class="bp-row">
        <span class="bp-k">熟练度</span>
        <a-radio-group v-model:value="proficiency">
          <a-radio value="keep">不修改</a-radio>
          <a-radio v-for="p in PROFICIENCIES" :key="p" :value="p">{{ p }}</a-radio>
        </a-radio-group>
      </div>
      <div class="bp-row">
        <span class="bp-k">接收派单</span>
        <div class="bp-control">
          <a-radio-group v-model:value="personalSwitch">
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
.bp-row { display: flex; align-items: flex-start; gap: 10px; }
.bp-row + .bp-row { margin-top: 16px; }
.bp-k { width: 64px; flex: none; color: #374151; font-size: 13px; }
.bp-control { display: flex; flex: 1; flex-direction: column; gap: 6px; min-width: 0; }
.bp-tip { color: #86909c; font-size: 12px; line-height: 18px; }
</style>

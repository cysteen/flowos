<script setup lang="ts">
// 坐席画像 ·「去编辑」派单设置抽屉：所属组只读，维护个人技能、熟练度、个人上限和个人开关。
import { computed, ref, watch } from 'vue';
import { message, Modal } from 'ant-design-vue';
import { useDispatchStore } from '@/stores/dispatch';
import { DEFAULT_PROFICIENCY, PROFICIENCIES, normalizeProficiency, type AgentProfile, type Proficiency } from '@/views/tickets/types/dispatch';
import { BUSINESS_TYPES } from '@/views/tickets/types/createTicket';
import { dispatchSkillCategories } from '@/mock/dispatchSkills';
import './dispatchAgentDrawer.css';

const props = defineProps<{ open: boolean; name: string | null }>();
const emit = defineEmits<{ 'update:open': [v: boolean]; saved: [] }>();
const store = useDispatchStore();

const agent = computed(() => store.agentOf(props.name));
const proficiency = ref<Proficiency>(DEFAULT_PROFICIENCY);
const capValue = ref<number | undefined>(undefined);
const personal = ref(true);
// 单独保留指定技能草稿，切换单选项时不清空；只有保存时才按所选模式写入。
const skillMode = ref<'any' | 'specific' | 'none'>('any');
const skillPaths = ref<string[][]>([]);
const beforePicking = ref<string[][] | null>(null);
const skillOptions = BUSINESS_TYPES.map((business) => ({
  value: business, label: business,
  children: dispatchSkillCategories(business).map((category) => ({ value: category, label: category })),
}));

function cancelPicking() {
  if (beforePicking.value) skillPaths.value = beforePicking.value;
  beforePicking.value = null;
}

watch(() => [props.open, props.name] as const, ([open]) => {
  const a = agent.value;
  if (!open || !a) return;
  const skills = a.profile.skills ?? 'any';
  skillMode.value = skills === 'any' ? 'any' : skills.length ? 'specific' : 'none';
  skillPaths.value = skills === 'any' ? [] : skills.map(({ businessType, productCategory }) => [businessType, productCategory]);
  beforePicking.value = null;
  proficiency.value = normalizeProficiency(a.proficiency);
  capValue.value = a.capOverride ?? undefined;
  personal.value = a.personalSwitch;
}, { immediate: true });

const title = computed(() => (agent.value ? `派单设置 · ${agent.value.name}（${agent.value.staffNo}）` : '派单设置'));
const groupsText = computed(() => (agent.value?.groupIds ?? []).map((g) => store.groupOf(g)?.label ?? g).join('、') || '—');
const view = computed(() => (agent.value ? store.agentView(agent.value.name) : undefined));

/** 默认值随所选熟练度实时换算：「N（角色基准 B × 熟练度 系数）」 */
const defaultCapText = computed(() => {
  const a = agent.value;
  if (!a) return '—';
  return store.defaultCapTextFor(a.name, proficiency.value);
});

const latestUpdate = computed(() => [...store.audits].reverse().find((record) => record.target === props.name && ['个人技能', '人员画像', '熟练度', '个人上限', '个人开关'].includes(record.kind)));
const drawerBodyStyle = { padding: '12px 16px 16px', background: '#fff' };

function close() { emit('update:open', false); }

function save() {
  const a = agent.value;
  if (!a) return;
  if (skillMode.value === 'specific' && !skillPaths.value.length) {
    message.warning('请至少添加一项技能。如需清空，请选择“无技能”。');
    return;
  }
  const profile: AgentProfile = {
    ...a.profile,
    skills: skillMode.value === 'any' ? 'any' : skillMode.value === 'none' ? []
      : skillPaths.value.map(([businessType, productCategory]) => ({ businessType, productCategory })),
  };
  const profileError = store.validateProfile(profile);
  if (profileError) { message.error(profileError); return; }
  const capNext = capValue.value ?? null;
  if (capNext !== null && (!Number.isInteger(capNext) || capNext < 1 || capNext > 50)) {
    message.error('请输入 1–50 的整数');
    return;
  }
  const capChanged = capNext !== a.capOverride;
  const commit = (force: boolean) => {
    const msgs: string[] = [];
    if (capChanged) {
      const r = store.setCapOverride(a.name, capNext, { force });
      if (r.needConfirm) {
        Modal.confirm({
          title: '调整个人上限',
          content: r.needConfirm,
          okText: '仍要保存',
          cancelText: '取消',
          onOk: () => commit(true),
        });
        return;
      }
      if (!r.ok) { message.error(r.message); return; }
      msgs.push(r.message);
    }
    if (JSON.stringify(profile) !== JSON.stringify(a.profile)) {
      const r = store.setProfile(a.name, profile, proficiency.value);
      if (!r.ok) { message.error(r.message); return; }
      msgs.push(r.message);
    } else if (proficiency.value !== a.proficiency) {
      const r = store.setProficiency(a.name, proficiency.value);
      if (r.message) msgs.push(r.message);
    }
    if (personal.value !== a.personalSwitch) {
      const r = store.setPersonalSwitch(a.name, personal.value);
      if (r.message) msgs.push(r.message);
    }
    [...new Set(msgs)].filter(Boolean).forEach((m) => message.success(m));
    emit('saved');
    close();
  };
  commit(false);
}
</script>

<template>
  <a-drawer
    :open="open"
    :title="title"
    width="min(460px, 100vw)"
    placement="right"
    :body-style="drawerBodyStyle"
    @update:open="emit('update:open', $event)"
  >
    <div v-if="agent" class="da-shell">
      <section class="da-block da-block-compact">
        <div class="da-inline-meta">
          <span class="k">所属组</span>
          <span class="v">{{ groupsText }}</span>
        </div>
      </section>

      <section class="da-block">
        <h4 class="da-block-hd">个人技能</h4>
        <div class="da-radio-line">
          <a-radio-group v-model:value="skillMode" class="da-radio-line" @change="cancelPicking">
            <a-radio value="any">全部技能</a-radio>
            <a-radio value="none">无技能</a-radio>
            <a-radio value="specific">指定技能</a-radio>
          </a-radio-group>
          <a-button
            v-if="skillMode === 'specific' && !beforePicking" type="dashed" size="small"
            class="skill-trigger" @click="beforePicking = skillPaths.slice()"
          >+ 添加技能</a-button>
        </div>
        <p v-if="skillMode === 'any'" class="skill-hint">匹配所有业务类型和产品分类，其他派单条件仍然有效。</p>
        <p v-else-if="skillMode === 'none'" class="skill-hint">保存后个人技能为空，不参与系统自动派单，仍可按原规则手动领取。</p>
        <div v-else-if="beforePicking" class="skill-picker">
          <a-cascader
            v-model:value="skillPaths" :options="skillOptions" multiple show-checked-strategy="SHOW_CHILD"
            :max-tag-count="0" :max-tag-placeholder="`已选 ${skillPaths.length} 项`"
            placeholder="可多选业务类型 / 产品分类" show-search
          />
          <a-button size="small" type="primary" :disabled="!skillPaths.length" @click="beforePicking = null">确定</a-button>
          <a-button size="small" @click="cancelPicking">取消</a-button>
        </div>
      </section>

      <section class="da-block da-cap-block">
        <div class="da-cap">
          <div class="da-cap-part">
            <span class="da-cap-lb">熟练度<em class="req">*</em></span>
            <a-radio-group v-model:value="proficiency" class="da-radio-line">
              <a-radio v-for="p in PROFICIENCIES" :key="p" :value="p">{{ p }}</a-radio>
            </a-radio-group>
          </div>

          <div class="da-cap-part">
            <span class="da-cap-lb">个人上限</span>
            <div class="da-cap-panel">
              <p class="da-cap-default">默认值 {{ defaultCapText }}</p>
              <div class="da-cap-fields">
                <label class="da-cap-field">
                  <span>个人值</span>
                  <a-input-number
                    v-model:value="capValue"
                    size="small"
                    :precision="0"
                    :placeholder="`${view?.defaultCap ?? '—'}`"
                    class="da-cap-num"
                  />
                </label>
                <div class="da-cap-field is-read">
                  <span>当前在途</span>
                  <b>{{ view?.inTransit ?? 0 }}</b>
                </div>
              </div>
            </div>
          </div>

          <div class="da-cap-foot">
            <span class="da-cap-foot-lb">个人开关</span>
            <a-switch v-model:checked="personal" size="small" />
          </div>
        </div>
      </section>
      <div class="da-update-meta"><span>最近更新时间：{{ latestUpdate?.at ?? '—' }}</span><span>更新人：{{ latestUpdate?.operator ?? '—' }}</span></div>
    </div>
    <template #footer>
      <div class="da-foot"><a-button @click="close">取消</a-button><a-button type="primary" @click="save">保存</a-button></div>
    </template>
  </a-drawer>
</template>

<style scoped>
.skill-trigger { align-self: center; color: #1a6fff; border-color: #c7daff; font-size: 12px; }
.skill-hint { margin: 4px 0 0; font-size: 12px; line-height: 20px; color: #667085; }
.skill-picker { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.skill-picker :deep(.ant-cascader) { flex: 1; min-width: 0; }
.da-update-meta { display: flex; flex-wrap: wrap; gap: 6px 20px; padding: 8px 2px; color: #86909c; font-size: 12px; line-height: 20px; }
</style>

<script setup lang="ts">
// 坐席画像 ·「去编辑」派单设置抽屉：所属组只读，维护个人技能、熟练度、个人上限和个人开关。
import { computed, ref, watch } from 'vue';
import { message, Modal } from 'ant-design-vue';
import { useDispatchStore } from '@/stores/dispatch';
import { DEFAULT_PROFICIENCY, PROFICIENCIES, normalizeProficiency, type Proficiency } from '@/views/tickets/types/dispatch';
import PersonalSkillsEditor from './PersonalSkillsEditor.vue';
import './dispatchAgentDrawer.css';

const props = defineProps<{ open: boolean; name: string | null }>();
const emit = defineEmits<{ 'update:open': [v: boolean]; saved: [] }>();
const store = useDispatchStore();

const agent = computed(() => store.agentOf(props.name));
const proficiency = ref<Proficiency>(DEFAULT_PROFICIENCY);
const capValue = ref<number | undefined>(undefined);
const personal = ref(true);
const skillProfile = ref<import('@/views/tickets/types/dispatch').AgentProfile>({ businessTypes: 'any', ticketTypes: 'any', products: 'any', problems: 'any', customerTypes: 'any', skills: 'any' });

watch(() => [props.open, props.name] as const, ([open]) => {
  const a = agent.value;
  if (!open || !a) return;
  skillProfile.value = JSON.parse(JSON.stringify({ ...a.profile, skills: a.profile.skills ?? 'any' }));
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
  const profile = skillProfile.value;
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
    :width="600"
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
        <h4 class="da-block-hd">个人技能</h4><PersonalSkillsEditor v-model="skillProfile" />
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
.da-update-meta { display: flex; flex-wrap: wrap; gap: 6px 20px; padding: 8px 2px; color: #86909c; font-size: 12px; line-height: 20px; }
</style>

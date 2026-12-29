<script setup lang="ts">
import { computed, ref } from 'vue';
import { BUSINESS_TYPES, PRODUCT_CATEGORIES } from '@/views/tickets/types/createTicket';
import type { AgentProfile } from '@/views/tickets/types/dispatch';
const props = defineProps<{ modelValue: AgentProfile; readonly?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: AgentProfile] }>();
const adding = ref(false);
const selection = ref<string[][]>([]);
const skills = computed(() => Array.isArray(props.modelValue.skills) ? props.modelValue.skills : []);
const unrestricted = computed(() => props.modelValue.skills === 'any' || props.modelValue.skills === undefined);
const options = BUSINESS_TYPES.map((business) => ({ value: business, label: business, children: PRODUCT_CATEGORIES.map((category) => ({ value: category, label: category })) }));
function update(value: 'any' | { businessType: string; productCategory: string }[]) {
  emit('update:modelValue', { ...props.modelValue, businessTypes: 'any', ticketTypes: 'any', products: 'any', problems: 'any', customerTypes: 'any', skills: value });
}
function changeMode(value: string) { update(value === 'any' ? 'any' : []); adding.value = value !== 'any'; }
function add() {
  if (!selection.value.length) return;
  const rows = [...skills.value];
  for (const path of selection.value) {
    const [businessType, category] = path;
    if (!businessType) continue;
    const categories = category ? [category] : PRODUCT_CATEGORIES;
    for (const productCategory of categories) {
      if (!rows.some((row) => row.businessType === businessType && row.productCategory === productCategory)) rows.push({ businessType, productCategory });
    }
  }
  update(rows);
  selection.value = []; adding.value = false;
}
function remove(index: number) { if (Array.isArray(skills.value)) update(skills.value.filter((_, i) => i !== index)); }
</script>
<template>
  <div class="personal-skills">
    <a-radio-group v-if="!readonly" :value="unrestricted ? 'any' : 'specific'" @change="changeMode($event.target.value)">
      <a-radio value="any">不限制</a-radio><a-radio value="specific">指定技能</a-radio>
    </a-radio-group>
    <div v-if="unrestricted" class="skill-tags"><a-tag color="blue">{{ readonly ? '全部技能' : '不限制' }}</a-tag></div>
    <template v-else>
      <div class="skill-tags"><a-tag v-for="(skill, index) in skills" :key="`${skill.businessType}/${skill.productCategory}`" color="blue" :closable="!readonly" @close.prevent="remove(index)">{{ skill.businessType }} / {{ skill.productCategory }}</a-tag>
        <a-button v-if="!readonly && !adding" type="dashed" size="small" @click="adding = true">+ 添加技能</a-button>
        <span v-if="readonly && !skills.length" class="skills-unrestricted">不指定技能</span>
      </div>
      <div v-if="adding && !readonly" class="skill-add"><a-cascader v-model:value="selection" :options="options" multiple :max-tag-count="2" placeholder="可多选业务类型 / 产品分类" :show-search="true" /><a-button type="primary" size="small" :disabled="!selection.length" @click="add">添加</a-button><a-button size="small" @click="adding = false">取消</a-button></div>
    </template>
  </div>
</template>
<style scoped>
.personal-skills { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.personal-skills :deep(.ant-radio-wrapper) { font-size: 13px; line-height: 28px; }
.skill-tags { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.skill-tags :deep(.ant-tag) { margin: 0; padding: 3px 9px; min-height: 28px; line-height: 20px; border: 1px solid #d6e4ff; border-radius: 6px; background: #f0f5ff; color: #1a6fff; font-size: 12px; white-space: normal; }
.skill-tags :deep(.ant-tag-close-icon) { margin-left: 8px; color: #86909c; }
.skill-tags :deep(.ant-btn) { height: 28px; padding: 0 10px; border-radius: 6px; font-size: 12px; color: #1a6fff; border-color: #c7daff; background: #fff; }
.skill-add { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px; border: 1px solid #e8edf3; border-radius: 6px; background: #fff; }
.skill-add :deep(.ant-cascader) { flex: 1; min-width: 120px; }.skill-add :deep(.ant-select-selector) { min-height: 26px !important; font-size: 12px; }.skill-add :deep(.ant-btn) { flex: none; height: 24px; min-width: 0; padding: 0 7px; border-radius: 4px; font-size: 12px; line-height: 22px; }.skills-unrestricted { color: #86909c; font-size: 13px; }
</style>

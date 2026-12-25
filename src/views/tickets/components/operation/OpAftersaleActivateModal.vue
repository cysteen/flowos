<script setup lang="ts">
/**
 * 激活售后单（《【1025】》§4.4：售后转入的非诉单、回流单、④ 升级投诉后的投诉新单共用这一个确认）
 *
 * 确认原售后单，可补充本次转交备注。激活失败时保留输入，供坐席修改后重试。
 */
import { ref, watch } from 'vue';
import { ToolOutlined } from '@ant-design/icons-vue';
import OpActionModal from './OpActionModal.vue';

const props = defineProps<{
  open: boolean;
  /** 来源售后单号 */
  no: string;
  title?: string;
  /** 提交中：接口在途时锁住按钮，避免重复激活 */
  loading?: boolean;
  /** 售后接口返回失败：弹窗不关，红字原样透出（§4.4） */
  error?: string;
}>();

const emit = defineEmits<{
  'update:open': [v: boolean];
  confirm: [note: string];
}>();

const note = ref('');
watch([() => props.open, () => props.no], () => {
  note.value = '';
});
</script>

<template>
  <OpActionModal
    :open="open"
    title="激活售后工单"
    :icon="ToolOutlined"
    tone="primary"
    ok-text="确认激活"
    :confirm-loading="loading"
    :closable="!loading"
    :keyboard="!loading"
    :hide-cancel="loading"
    :width="440"
    @update:open="!loading && emit('update:open', $event)"
    @ok="!loading && emit('confirm', note.trim())"
  >
    <div class="asa-confirm">
      <div class="asa-ask">确认激活以下售后工单？</div>
      <div class="asa-ticket">
        <span class="asa-no">{{ no }}</span>
        <span v-if="title" class="asa-title">{{ title }}</span>
      </div>
      <label class="op-field">
        <span class="op-label">转交备注（选填）</span>
        <a-textarea
          v-model:value="note"
          :rows="3"
          :disabled="loading"
          placeholder="请填写本次需要售后跟进的事项"
        />
      </label>
      <div v-if="error" class="asa-error">{{ error }}</div>
    </div>
  </OpActionModal>
</template>

<style scoped>
.asa-confirm { display: flex; flex-direction: column; gap: 10px; }
.asa-ask { font-size: 14px; color: #374151; line-height: 1.6; }
.asa-ticket {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  background: #f9fafb;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
}
.asa-no { font-size: 14px; color: #374151; line-height: 1.6; }
.asa-title { font-size: 14px; font-weight: 600; color: #111827; line-height: 1.5; }
.asa-error { font-size: 13px; color: #dc2626; line-height: 1.6; }
</style>

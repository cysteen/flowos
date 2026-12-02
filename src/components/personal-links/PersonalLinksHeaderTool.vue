<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { LinkOutlined } from '@ant-design/icons-vue';
import PersonalLinksSection from './PersonalLinksSection.vue';

const open = ref(false);
const triggerRef = ref<HTMLButtonElement | null>(null);

function closePopover(restoreFocus = false) {
  open.value = false;
  if (restoreFocus) {
    void nextTick(() => triggerRef.value?.focus());
  }
}
</script>

<template>
  <a-popover
    v-model:open="open"
    :trigger="['hover', 'click']"
    placement="bottomRight"
    overlay-class-name="pl-header-popover"
    :arrow="{ pointAtCenter: true }"
  >
    <template #content>
      <div class="pl-popover-body" @keydown.esc.stop.prevent="closePopover(true)">
        <PersonalLinksSection
          variant="compact"
          embedded
          @before-manage-open="closePopover(false)"
        />
      </div>
    </template>
    <button
      ref="triggerRef"
      type="button"
      class="tool header-pl-tool"
      title="我的网址"
      aria-label="我的网址"
      aria-haspopup="true"
      :aria-expanded="open"
      @keydown.enter.prevent="open = !open"
      @keydown.space.prevent="open = !open"
      @keydown.esc.stop.prevent="closePopover(true)"
    >
      <LinkOutlined :style="{ fontSize: '16px', color: '#6B7280' }" />
    </button>
  </a-popover>
</template>

<style scoped>
.header-pl-tool {
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.header-pl-tool:hover,
.header-pl-tool:focus-visible,
.header-pl-tool[aria-expanded='true'] {
  background: #f3f4f6;
}
.header-pl-tool:focus-visible {
  outline: 2px solid #1677ff;
  outline-offset: -2px;
}
.pl-popover-body {
  width: 300px;
}
.pl-popover-body :deep(.pl-section.compact.pl-section--embedded) {
  border: none;
  padding: 0;
  background: transparent;
}
</style>

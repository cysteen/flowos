<script setup lang="ts">
import { QuestionCircleOutlined } from '@ant-design/icons-vue';
import { soundEnabled, soundBusy, enableSound, disableSound } from './appointmentSound';
</script>
<template>
  <div class="appointment-sound-control">
    <span class="sound-label">预约语音提醒
      <a-tooltip placement="top" :mouse-enter-delay="0.1" color="#fffbeb"
        :overlay-style="{ maxWidth: '340px' }"
        :overlay-inner-style="{ maxWidth: '340px', color: '#713f12', fontSize: '12px', lineHeight: '1.6', padding: '10px 12px' }">
        <template #title>无需麦克风或桌面通知权限。点击开启并试听，确认浏览器可播放声音；未听到时请检查标签页静音和系统音量。</template>
        <QuestionCircleOutlined class="sound-tip-ic" tabindex="0" aria-label="预约语音提醒说明" @click.stop />
      </a-tooltip>
    </span>
    <a-switch size="small" :checked="soundEnabled" checked-children="开" un-checked-children="关" :disabled="soundBusy" aria-label="预约语音提醒开关" @change="(checked) => checked === true ? enableSound() : disableSound()" />
    <a-button type="link" size="small" :disabled="soundBusy" title="播放示例语音并检查浏览器是否允许播放" @click="enableSound">试听</a-button>
  </div>
</template>
<style scoped>
.appointment-sound-control {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 0 10px;
  margin-bottom: 10px;
  border-bottom: 1px solid #e5e7eb;
  color: #6b7280;
  font-size: 12px;
  line-height: 20px;
}
.appointment-sound-control > span { white-space: nowrap; }
.appointment-sound-control :deep(.ant-btn) {
  margin-left: auto;
  padding: 0;
  height: auto;
  font-family: inherit;
  font-size: 12px;
  line-height: 20px;
}
.sound-label { display: inline-flex; align-items: center; gap: 4px; }
.sound-tip-ic { flex-shrink: 0; color: #9ca3af; font-size: 12px; cursor: help; opacity: 0.7; transition: opacity 0.15s, color 0.15s; }
.sound-tip-ic:hover, .sound-tip-ic:focus { color: #1a6fff; opacity: 1; }
</style>

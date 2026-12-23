<script setup lang="ts">
import { computed, nextTick, onMounted, ref, toRaw, useId, watch } from 'vue';
import { PaperClipOutlined } from '@ant-design/icons-vue';
import WorkAttachments from './WorkAttachments.vue';
import { bindOriginals, originalFiles } from './mobileAttachment';
import WorkReadField from './WorkReadField.vue';
import WorkTextEditor from './WorkTextEditor.vue';
import { TEXT_LIMIT } from './mobileText';

const props = withDefaults(defineProps<{
  label: string;
  value: string;
  readonly?: boolean;
  meta?: string;
  files?: string[];
  required?: boolean;
  missing?: boolean;
  placeholder?: string;
  name?: string;
  error?: string;
  optional?: boolean;
  startAtEnd?: boolean;
  limit?: number;
}>(), { limit: TEXT_LIMIT });
const emit = defineEmits<{ change: [value: string]; files: [files: string[]] }>();
const id = useId();
const touched = ref(false);
const invalid = computed(() => !!props.error || props.missing || (!props.name && touched.value && props.required && !props.value.trim()));
const textarea = ref<HTMLTextAreaElement>();
const editing = ref(false);
watch(() => props.readonly, readonly => {
  if (readonly) editing.value = false;
});

function showLastLine() {
  const el = textarea.value;
  if (el && props.startAtEnd) el.scrollTop = el.scrollHeight;
}

async function closeEditor() {
  editing.value = false;
  await nextTick();
  showLastLine();
}

onMounted(showLastLine);

// 文件只跟随本字段发出的那一份名单，表单副本、其他工单和同名样例不能复用。
const selections = new WeakMap<string[], Map<string, File>>();
const localFiles = computed(() => props.files && selections.get(toRaw(props.files)));
watch(localFiles, (files, _, onCleanup) => {
  if (files && props.files) onCleanup(bindOriginals(props.files, files));
});
const duplicate = ref(false);

function updateFiles(names: string[], files: Map<string, File>) {
  selections.set(names, files);
  emit('files', names);
}

function attach(e: Event) {
  if (props.readonly) return;
  const input = e.target as HTMLInputElement;
  const names = new Set(props.files);
  const files = new Map(localFiles.value);
  duplicate.value = false;
  for (const file of Array.from(input.files ?? [])) {
    if (names.has(file.name)) {
      duplicate.value = true;
      continue;
    }
    names.add(file.name);
    files.set(file.name, file);
  }
  input.value = '';
  if (names.size !== props.files?.length) updateFiles([...names], files);
}

function remove(index: number) {
  if (props.readonly || !props.files) return;
  const files = new Map(localFiles.value);
  files.delete(props.files[index]);
  duplicate.value = false;
  updateFiles(props.files.filter((_, i) => i !== index), files);
}
</script>

<template>
  <WorkReadField v-if="readonly" multiline :label="label" :value="value" :meta="meta">
    <WorkAttachments v-if="files?.length" :files="files" historical :local-files="originalFiles(files)" />
  </WorkReadField>
  <div v-else class="field">
    <div class="line">
      <label class="mw-key" :for="id">{{ label }}<b v-if="required" aria-hidden="true">*</b><small v-else-if="optional">（选填）</small></label>
      <small :id="id + '-count'" class="count">{{ value.length }}/{{ limit }}</small>
      <button
        type="button" class="fullscreen" :aria-label="'全屏编辑' + label"
        aria-haspopup="dialog" @click="editing = true"
      >全屏编辑</button>
      <label v-if="files" class="attach">
        <PaperClipOutlined aria-hidden="true" />附件
        <input type="file" multiple :aria-label="'添加' + label + '附件'" @change="attach" />
      </label>
    </div>
    <textarea
      ref="textarea" :id="id" :value="value" rows="3" :name="name" :required="!!name && required" :placeholder="placeholder || '填写' + label" :maxlength="limit"
      :aria-required="required" :aria-invalid="!!invalid" :aria-describedby="id + '-count' + (invalid ? ' ' + id + '-error' : '')"
      @blur="touched = true"
      @input="emit('change', ($event.target as HTMLTextAreaElement).value)"
    />
    <WorkTextEditor v-if="editing" :label="label" :value="value" :limit="limit" :start-at-end="!!startAtEnd"
      @change="emit('change', $event)" @close="closeEditor" />
    <small v-if="invalid" :id="id + '-error'" class="error" role="alert">{{ error || ('请填写' + label) }}</small>
    <WorkAttachments v-if="files?.length" :files="files" editable :local-files="localFiles" @remove="remove" />
    <small v-if="duplicate" role="status">已跳过同名附件，如需更换请先移除。</small>
    <small v-else-if="files?.length">仅保存文件名，本地文件可在离开详情前预览。</small>
  </div>
</template>

<style scoped>
.field { min-width: 0; }
.line, .attach { display: flex; align-items: center; gap: 6px; }
.line { flex-wrap: wrap; min-height: 44px; font-size: var(--mw-font-body); font-weight: 400; line-height: 20px; }
b { margin-left: 3px; }
small { font-size: var(--mw-font-meta); color: var(--mw-muted); font-weight: 400; }
.count { font-variant-numeric: tabular-nums; }
b, .error { font-size: var(--mw-font-meta); font-weight: 400; color: #c5303f; }
textarea {
  display: block;
  width: 100%;
  /* 三行正文，另计上下内边距和边框。 */
  height: calc(4.5em + 20px);
  margin-top: 4px;
  border: 1px solid transparent;
  padding: 9px 10px;
  border-radius: 10px;
  font-size: var(--mw-font-edit);
  font-weight: 400;
  line-height: 1.5;
  resize: none;
  overflow-y: auto;
  background: var(--mw-bg);
  scroll-margin-block: 36px;
}
textarea[aria-invalid="true"] { border-color: #e68089; }
textarea:focus { border-color: var(--mw-blue); background: white; outline: 0; }
.attach, .fullscreen { min-height: 44px; min-width: 44px; margin-left: auto; color: var(--mw-blue); font-size: var(--mw-font-compact); font-weight: 400; }
.attach .anticon { font-size: 14px; }
.attach { position: relative; padding: 0 4px; }
.fullscreen { padding: 0 2px; }
.fullscreen + .attach { margin-left: 0; }
.line > * { flex: none; white-space: nowrap; }
@media (max-width: 359px) {
  .line, .attach { gap: 2px; }
}
.attach:focus-within { outline: 2px solid var(--mw-blue); }
.attach:active { opacity: .6; }
input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; }
</style>

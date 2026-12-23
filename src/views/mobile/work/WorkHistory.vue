<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  ApartmentOutlined, BellOutlined, CheckCircleOutlined, ClockCircleOutlined, CloseCircleOutlined,
  CloudUploadOutlined, CommentOutlined, FileAddOutlined, FileSearchOutlined, FormOutlined,
  InteractionOutlined, LinkOutlined, MessageOutlined, PauseCircleOutlined, PhoneOutlined,
  PlayCircleOutlined, RedoOutlined, RiseOutlined, SafetyCertificateOutlined, SafetyOutlined,
  SnippetsOutlined, SolutionOutlined, StarFilled, SwapOutlined, TeamOutlined, WarningOutlined,
} from '@ant-design/icons-vue';
import { CATEGORY_META, softBg, type TlCategory } from '@/views/tickets/types/ticketDetail';
import { formatOpTime } from '@/views/tickets/utils/opTime';
import { maskText, type MobileTicket } from './model';
import { mobileHistory } from './mobileHistory';
import { originalFiles } from './mobileAttachment';
import WorkAttachments from './WorkAttachments.vue';
import WorkDetailText from './WorkDetailText.vue';

const props = defineProps<{ ticket: MobileTicket; related: string[] }>();
const emit = defineEmits<{ open: [no: string] }>();
const entries = computed(() => mobileHistory(props.ticket));
const filter = ref<TlCategory>();
const categories = Object.keys(CATEGORY_META) as TlCategory[];
const visible = computed(() => filter.value ? entries.value.filter(e => filter.value === e.category) : entries.value);
function changeFilter(value: TlCategory, event: MouseEvent) {
  filter.value = filter.value === value ? undefined : value;
  const button = event.currentTarget as HTMLButtonElement;
  const strip = button.parentElement;
  if (!filter.value || !strip) return;

  // 只移动筛选条，保留面板和页面的纵向位置。
  const start = button.offsetLeft;
  const end = start + button.offsetWidth;
  if (start < strip.scrollLeft) strip.scrollLeft = start - 26;
  else if (end > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = end - strip.clientWidth + 26;
}

// 与 PC OpTimeline 使用相同的动作图标，同类操作仍可区分。
const icons = {
  create: FileAddOutlined, accept: SolutionOutlined, escalate: RiseOutlined, relate: ApartmentOutlined,
  handle: FormOutlined, slaClose: ClockCircleOutlined, slaPause: PauseCircleOutlined, slaResume: PlayCircleOutlined,
  hold: PauseCircleOutlined, transfer: SwapOutlined, phone: PhoneOutlined, sms: MessageOutlined,
  supplement: SnippetsOutlined, reply: CommentOutlined, dunning: BellOutlined, resolved: CheckCircleOutlined,
  praise: StarFilled, riskReport: SafetyOutlined, riskAssess: SafetyCertificateOutlined, collab: TeamOutlined,
  riskTag: FileSearchOutlined, riskGrade: WarningOutlined, flashPush: CloudUploadOutlined,
  flashSuccess: CheckCircleOutlined, flashFail: CloseCircleOutlined, flashHandoff: InteractionOutlined, flashRepush: RedoOutlined,
};
</script>

<template>
  <div class="filters" role="group" aria-label="履历类别">
    <button v-for="k in categories" :key="k" type="button" :aria-pressed="filter === k"
      :class="{ dimmed: filter && filter !== k }" @click="changeFilter(k, $event)">
      <span class="pill">
        <span class="dot" aria-hidden="true" :style="{ background: CATEGORY_META[k].color }"></span>
        {{ CATEGORY_META[k].label }}
      </span>
    </button>
  </div>
  <div v-if="!visible.length" class="empty" role="status">
    <template v-if="filter">
      暂无「{{ CATEGORY_META[filter].label }}」类履历
      <button type="button" @click="filter = undefined">查看全部</button>
    </template>
    <template v-else>暂无履历</template>
  </div>
  <article v-for="(e, i) in visible" :key="[ticket.no, e.category, e.source?.id || e.recordId || i].join('-')" class="event">
    <header>
      <span class="actor">
        <strong :style="{ color: CATEGORY_META[e.category].color, background: softBg(CATEGORY_META[e.category].color) }">
          <component v-if="e.source" :is="icons[e.source.action]" aria-hidden="true" />
          <BellOutlined v-else-if="e.category === 'dunning'" aria-hidden="true" />
          <SnippetsOutlined v-else-if="e.category === 'customer'" aria-hidden="true" />
          <span>{{ maskText(e.how) }}</span>
        </strong>
        <small v-if="e.source?.internal">仅内部可见</small>
        <span class="mw-value">{{ maskText(e.who || '—') }}</span>
      </span>
      <time class="mw-meta-value">{{ formatOpTime(e.when) }}</time>
    </header>
    <div class="opinion" aria-label="处理意见">
      <div v-if="e.source?.callSpan" class="call-times">
        <span class="mw-key">外呼开始时间</span><time class="mw-meta-value">{{ formatOpTime(e.source.callSpan.startedAt) }}</time>
        <span class="mw-key">接通时间</span><time class="mw-meta-value">{{ formatOpTime(e.source.callSpan.connectedAt) }}</time>
        <span class="mw-key">挂机时间</span><time class="mw-meta-value">{{ formatOpTime(e.source.callSpan.endedAt) }}</time>
      </div>
      <WorkDetailText v-if="e.what" :text="e.what" />
      <template v-if="e.source">
        <div v-if="e.source.changes?.length" class="changes">
          <div v-for="(c,n) in e.source.changes" :key="n" class="change">
            <small :class="{ added: c.kind === '补充' }">{{ c.kind }}</small>
            <WorkDetailText :text="c.field + '　' + (c.kind === '修改' && c.from ? c.from + ' → ' : '') + c.to" />
          </div>
        </div>
        <p v-if="e.source.recording" class="mw-pair"><span class="mw-key">录音时长</span><span class="mw-meta-value">{{ e.source.recording }}</span></p>
        <WorkDetailText v-if="e.source.asr?.length" :text="e.source.asr.map(line => line.speaker + '　' + line.text).join('\n')" />
        <p v-if="e.source.riskConclusion" class="mw-pair"><span class="mw-key">风险结论</span><span class="mw-value">{{ maskText(e.source.riskConclusion) }}</span></p>
        <p v-if="e.source.riskAdvices?.length" class="mw-pair"><span class="mw-key">建议事项</span><span class="mw-value">{{ maskText(e.source.riskAdvices.join('、')) }}</span></p>
        <p v-if="e.source.riskGradeTo" class="mw-pair"><span class="mw-key">风险等级</span><span class="mw-value">{{ e.source.riskGradeFrom || '—' }} → {{ e.source.riskGradeTo }}</span></p>
        <button v-for="no in related.filter(n => n === e.source?.relatedTicket?.no || n === e.source?.riskDerivedNo)"
          :key="no" type="button" class="link" @click="emit('open', no)">
          <LinkOutlined aria-hidden="true" />
          <span>
            {{ no }}
            <small v-if="e.source.relatedTicket?.no === no">
              {{ e.source.relatedTicket.type }} · {{ e.source.relatedTicket.status }}
              <strong>{{ maskText(e.source.relatedTicket.title) }}</strong>
            </small>
          </span>
        </button>
      </template>
      <WorkAttachments v-if="e.files?.length" :files="e.files" historical :record-id="e.recordId" />
      <template v-for="group in e.attachments" :key="group.label">
        <small>{{ group.label }}</small>
        <WorkAttachments :files="group.files" historical :local-files="originalFiles(group.files)" />
      </template>
      <small v-if="e.legacyFiles">早期履历仅记录附件名，原文件不可用。</small>
    </div>
  </article>
</template>

<style scoped>
.filters {
  position: relative;
  display: flex;
  gap: 6px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  border-bottom: 1px solid var(--mw-line);
}
.filters::-webkit-scrollbar { display: none; }
.filters button {
  /* 三个完整选项、三段间距和下一枚胶囊的开头。 */
  flex: 0 0 calc((100% - 44px) / 3);
  min-width: max-content;
  min-height: 44px;
  white-space: nowrap;
}
.filters button:focus { outline: none; }
.filters button:focus-visible .pill { outline: 2px solid var(--mw-blue); outline-offset: -2px; opacity: 1; }
@media (min-width: 420px) {
  .filters button { flex-basis: calc((100% - 50px) / 4); }
}
@media (prefers-reduced-motion: no-preference) {
  .filters { scroll-behavior: smooth; }
}
.pill {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 44px;
  min-height: 28px;
  padding: 4px 6px;
  border: 1px solid #e5e7eb;
  border-radius: 20px;
  background: #f9fafb;
  color: #4b5563;
  font-size: var(--mw-font-compact);
  font-weight: 400;
  line-height: 18px;
}
.dot { flex: none; width: 8px; height: 8px; border-radius: 50%; }
.filters [aria-pressed="true"] .pill {
  color: var(--mw-blue);
  background: #eef3ff;
  border-color: #5d87ff;
}
.dimmed .pill { opacity: .55; }
.empty { text-align: center; padding-block: 24px; color: var(--mw-muted); font-size: var(--mw-font-meta); font-weight: 400; }
.empty button, .link { color: var(--mw-blue); min-width: 44px; min-height: 44px; font-size: var(--mw-font-compact); font-weight: 400; }
.empty button { padding-inline: 6px; }
.event { padding-block: 12px; overflow-wrap: anywhere; font-size: var(--mw-font-body); font-weight: 400; }
.event + .event { border-top: 1px solid var(--mw-line); }
.event:last-child { padding-bottom: 0; }
header, .actor, .actor strong, .link {
  display: flex;
  align-items: center;
  gap: 4px 8px;
}
header, .actor { min-width: 0; flex-wrap: wrap; }
header { justify-content: space-between; }
.actor { max-width: 100%; }
.actor strong {
  gap: 4px;
  min-width: 0;
  max-width: 100%;
  padding: 2px 6px;
  font-size: var(--mw-font-meta);
  line-height: 19px;
  font-weight: 400;
  border-radius: 5px;
}
.actor .anticon { flex: none; font-size: 12px; }
small { font-size: var(--mw-font-meta); line-height: 18px; color: var(--mw-muted); font-weight: 400; }
time { line-height: 18px; white-space: nowrap; }
.opinion, .changes { display: grid; gap: 6px; grid-template-columns: minmax(0, 1fr); }
.opinion { margin-top: 6px; }
.call-times, .change { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 8px; }
.call-times { align-items: baseline; column-gap: var(--mw-kv-gap); }
.changes { padding: 8px; background: var(--mw-bg); border-radius: 8px; }
.change small { margin-top: 2px; color: var(--mw-blue); }
.change .added { color: #0d9488; }
.link { text-align: left; }
.link .anticon { flex: none; font-size: 14px; }
.link > span { min-width: 0; }
.link small { display: block; margin-top: 2px; }
.link strong { display: block; color: var(--mw-text); font-size: var(--mw-font-title); font-weight: 600; line-height: 1.5; }
@media (max-width: 359px) {
  header, .actor { column-gap: 6px; }
}
</style>

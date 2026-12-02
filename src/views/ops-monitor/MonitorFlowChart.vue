<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ points: { t: string; inbound: number; forward: number; closed: number }[] }>();
const series = [
  { key: 'inbound', label: '新增', color: '#2563eb' },
  { key: 'forward', label: '下送', color: '#10b981' },
  { key: 'closed', label: '结案', color: '#0891b2' },
] as const;
const ceiling = computed(() => {
  const max = Math.max(1, ...props.points.flatMap(p => [p.inbound, p.forward, p.closed]));
  const magnitude = 10 ** Math.floor(Math.log10(max / 4));
  const step = [1, 2, 5, 10].map(n => n * magnitude).find(n => n >= max / 4) ?? magnitude * 10;
  return step * 4;
});
const ticks = computed(() => [4, 3, 2, 1, 0].map(n => ceiling.value * n / 4));
const labels = computed(() => props.points.filter((_, i) => i % Math.max(1, Math.ceil((props.points.length - 1) / 6)) === 0 || i === props.points.length - 1));
function path(key: typeof series[number]['key']) {
  const points = props.points.map((p, i) => ({ x: i / Math.max(1, props.points.length - 1) * 1000, y: 160 - p[key] / ceiling.value * 160 }));
  if (!points.length) return '';
  let d = `M ${points[0]!.x} ${points[0]!.y}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, mid = (a.x + b.x) / 2;
    d += ` C ${mid} ${a.y}, ${mid} ${b.y}, ${b.x} ${b.y}`;
  }
  return d;
}
</script>

<template>
  <div class="monitor-flow-chart">
    <div class="flow-chart-meta">
      <div class="flow-chart-legend"><span v-for="s in series" :key="s.key"><i :style="{ background: s.color }" />{{ s.label }}</span></div>
      <span class="flow-chart-unit">今日逐小时 · 单位：单</span>
    </div>
    <div class="flow-chart-plot">
      <div class="flow-chart-y"><span v-for="n in ticks" :key="n">{{ n.toLocaleString() }}</span></div>
      <svg viewBox="0 -4 1000 168" preserveAspectRatio="none" role="img" aria-label="今日新增、下送和结案流量曲线">
        <line v-for="(_, i) in ticks" :key="i" x1="0" x2="1000" :y1="i * 40" :y2="i * 40" stroke="#edf1f6" vector-effect="non-scaling-stroke" />
        <path v-for="s in series" :key="s.key" :d="path(s.key)" fill="none" :stroke="s.color" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke" />
      </svg>
      <div class="flow-chart-x"><span v-for="p in labels" :key="p.t" :style="{ left: `${props.points.indexOf(p) / Math.max(1, props.points.length - 1) * 100}%` }">{{ p.t }}</span></div>
    </div>
  </div>
</template>

<style scoped>
.monitor-flow-chart { padding: 4px 4px 6px; }
.flow-chart-meta { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; font-size: 12px; }
.flow-chart-legend { display: flex; gap: 20px; color: #64748b; }
.flow-chart-legend span { display: inline-flex; align-items: center; gap: 6px; }
.flow-chart-legend i { width: 14px; height: 3px; border-radius: 3px; }
.flow-chart-unit { color: #94a3b8; font-size: 11px; white-space: nowrap; }
.flow-chart-plot { position: relative; margin: 0 16px 0 40px; padding-bottom: 24px; }
.flow-chart-plot svg { display: block; width: 100%; height: 160px; overflow: visible; }
.flow-chart-y { position: absolute; top: 4px; bottom: 28px; right: calc(100% + 10px); display: flex; flex-direction: column; justify-content: space-between; font-size: 11px; color: #94a3b8; text-align: right; }
.flow-chart-y span { line-height: 0; }
.flow-chart-x { position: relative; margin-top: 10px; font-size: 11px; color: #94a3b8; }
.flow-chart-x span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
@media (max-width: 600px) { .flow-chart-legend { gap: 12px; } .flow-chart-meta { gap: 6px; } }
</style>

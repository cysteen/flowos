<script setup lang="ts">
// 分派监控 · 分派趋势：进入分派、系统派出、未派出三条折线。
import { computed } from 'vue';

export interface DispatchTrendPoint {
  key: number;
  label: string;
  entered: number;
  assigned: number;
  pending: number;
}

interface LegacyPoolFlowPoint {
  key: number;
  label: string;
  in: number;
  out: number;
}

const props = defineProps<{ points: Array<DispatchTrendPoint | LegacyPoolFlowPoint>; subText: string }>();
const normalizedPoints = computed<DispatchTrendPoint[]>(() => props.points.map((point) => ('entered' in point
  ? point
  : { key: point.key, label: point.label, entered: point.in, assigned: point.out, pending: 0 })));
const W = 760;
const H = 184;
const PAD = { l: 34, r: 16, t: 16, b: 30 };
const COLORS = { entered: '#1a6fff', assigned: '#10b981', pending: '#f59e0b' };
const maxValue = computed(() => Math.max(4, ...normalizedPoints.value.flatMap((p) => [p.entered, p.assigned, p.pending])));
const x = (i: number) => PAD.l + (normalizedPoints.value.length <= 1 ? 0 : (i / (normalizedPoints.value.length - 1)) * (W - PAD.l - PAD.r));
const y = (v: number) => PAD.t + (1 - v / maxValue.value) * (H - PAD.t - PAD.b);
const polyline = (key: 'entered' | 'assigned' | 'pending') => normalizedPoints.value.map((p, i) => `${x(i)},${y(p[key])}`).join(' ');
const gridValues = computed(() => [0, Math.ceil(maxValue.value / 2), maxValue.value]);
const labelStep = computed(() => Math.max(1, Math.ceil(normalizedPoints.value.length / 8)));
</script>

<template>
  <section class="trend-card">
    <div class="trend-head">
      <div><div class="trend-title">分派趋势</div><div class="trend-sub">{{ subText }}</div></div>
      <div class="legend" aria-label="图例">
        <span><i :style="{ background: COLORS.entered }" />进入分派</span>
        <span><i :style="{ background: COLORS.assigned }" />系统派出</span>
        <span><i class="dashed" :style="{ borderColor: COLORS.pending }" />未派出</span>
      </div>
    </div>
    <div class="chart-wrap">
      <svg :viewBox="`0 0 ${W} ${H}`" role="img" aria-label="分派量趋势图">
        <g v-for="v in gridValues" :key="v">
          <line :x1="PAD.l" :x2="W - PAD.r" :y1="y(v)" :y2="y(v)" class="grid" />
          <text :x="PAD.l - 8" :y="y(v) + 4" text-anchor="end" class="axis-text">{{ v }}</text>
        </g>
        <polyline :points="polyline('entered')" fill="none" :stroke="COLORS.entered" stroke-width="2" />
        <polyline :points="polyline('assigned')" fill="none" :stroke="COLORS.assigned" stroke-width="2" />
        <polyline :points="polyline('pending')" fill="none" :stroke="COLORS.pending" stroke-width="2" stroke-dasharray="5 4" />
        <g v-for="(p, i) in normalizedPoints" :key="p.key">
          <text v-if="i % labelStep === 0 || i === normalizedPoints.length - 1" :x="x(i)" :y="H - 8" text-anchor="middle" class="axis-text">{{ p.label }}</text>
          <circle :cx="x(i)" :cy="y(p.entered)" r="8" fill="transparent" class="hover-dot">
            <title>{{ p.label }}：进入分派 {{ p.entered }}，系统派出 {{ p.assigned }}，未派出 {{ p.pending }}</title>
          </circle>
        </g>
      </svg>
    </div>
  </section>
</template>

<style scoped>
.trend-card { min-width: 0; border: 1px solid #eef0f3; border-radius: 8px; background: #fff; padding: 16px 18px 10px; }
.trend-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.trend-title { color: #1f2329; font-size: 14px; font-weight: 600; }
.trend-sub { margin-top: 4px; color: #86909c; font-size: 12px; }
.legend { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 12px; color: #4e5969; font-size: 12px; }
.legend span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.legend i { width: 14px; height: 2px; border-radius: 2px; }
.legend i.dashed { height: 0; border-top: 2px dashed; background: transparent !important; }
.chart-wrap { width: 100%; min-height: 184px; margin-top: 8px; }
svg { display: block; width: 100%; height: 184px; overflow: visible; }
.grid { stroke: #eef2f7; stroke-width: 1; }
.axis-text { fill: #9ca3af; font-size: 10px; }
.hover-dot { cursor: crosshair; }
</style>

<script setup lang="ts">
defineProps<{ kind: string }>();
</script>

<template>
  <!-- 只绘制固定样例，文件名、用户文件内容均不参与 SVG 构造。 -->
  <svg viewBox="0 0 360 298" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="附件模拟件">
    <rect width="360" height="298" fill="#eef2f6" />
    <g v-if="kind === 'payment'">
      <rect x="13" y="14" width="334" height="242" rx="9" fill="white" />
      <circle cx="180" cy="51" r="18" fill="#0aaf70" />
      <path d="m171 51 6 6 12-13" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" />
      <text class="title" x="180" y="99" text-anchor="middle">微信支付成功</text>
      <path d="M35 118H325" stroke="#e5e9ef" />
      <g class="muted">
        <text x="34" y="152">商品</text>
        <text x="34" y="187">支付状态</text>
        <text x="34" y="222">交易单号</text>
      </g>
      <g text-anchor="end">
        <text x="326" y="152">五年级数学同步课</text>
        <text class="state" x="326" y="187" fill="#078159">已扣款</text>
        <text x="326" y="222">DEMO · **** 0826</text>
      </g>
    </g>
    <g v-else-if="kind === 'complaint'">
      <rect x="14" y="14" width="332" height="242" rx="9" fill="white" />
      <text class="title" x="32" y="51">黑猫投诉</text>
      <text class="muted" x="328" y="51" text-anchor="end">HM20260817002</text>
      <path d="M32 69H328" stroke="#e5e9ef" />
      <circle cx="40" cy="99" r="5" fill="#1a6fff" />
      <text class="title" x="56" y="105">消费者追加投诉</text>
      <text class="muted" x="56" y="130">2026-08-17</text>
      <rect x="32" y="151" width="296" height="82" rx="6" fill="#f4f6fa" />
      <text x="46" y="183">售后承诺一直没有兑现，</text>
      <text x="46" y="210">请在 7 日内给出书面答复。</text>
    </g>
    <g v-else-if="kind === 'desktop' || kind === 'notebook'">
      <text class="title" x="16" y="40">{{ kind === 'desktop' ? '电脑端 · 云笔记' : '办公本 · 本地笔记' }}</text>
      <text class="muted" x="344" y="39" text-anchor="end">{{ kind === 'desktop' ? '同步于 10:36' : '共 10 页' }}</text>
      <text x="16" y="80">合同修改意见</text>
      <g v-for="n in 2" :key="n" :transform="'translate(' + (n === 1 ? 16 : 188) + ' 96)'">
        <rect width="156" height="132" rx="4" fill="white" stroke="#d4dce7" />
        <path d="M17 23H83" stroke="#677a94" stroke-width="5" />
        <path d="M17 42H138M17 58H124M17 74H132M17 90H115M17 106H87" stroke="#d8dfe8" stroke-width="3" />
        <path v-if="n === 2 && kind === 'notebook'" d="M16 79q49 5 118-2M88 100l8 10 23-21"
          fill="none" stroke="#ca4b34" stroke-width="2.5" stroke-linecap="round" />
        <text class="page" x="78" y="157" text-anchor="middle">第 {{ (kind === 'desktop' ? 6 : 8) + n }} 页</text>
      </g>
    </g>
    <text x="180" y="283" text-anchor="middle" class="muted">FlowOS · 模拟件</text>
  </svg>
</template>

<style scoped>
svg { fill: #23334b; font-size: var(--mw-font-body); font-weight: 400; }
.title { font-size: var(--mw-font-title); font-weight: 600; }
.muted, .state, .page { font-size: var(--mw-font-meta); font-weight: 400; }
.muted { fill: #63748b; }
</style>

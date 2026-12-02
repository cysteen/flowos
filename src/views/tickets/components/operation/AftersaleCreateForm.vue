<script setup lang="ts">
// 售后建单页复刻（转售后弹窗内嵌）：参照售后系统「新增工单」页——客户信息 + 产品信息，
// + 上门/取件/回寄按服务方式条件显隐。字段从客服工单预填（D9），服务类型/方式由坐席选。
import { reactive, computed, watch } from 'vue';
import { AFTERSALE_SERVICE_TYPES, AFTERSALE_SERVICE_METHODS } from '../../composables/opActions';
import type { AftersaleContext, AftersalePayload } from '../../composables/opActions';
import { PRODUCT_CATEGORIES, PRODUCT_NAMES, filterSelectOption } from '../../types/createTicket';
import { PRODUCT_TREE_DATA, type ProductTreeNode } from '@/mock/productTree';
import OpTextareaAttach from './shared/OpTextareaAttach.vue';

const props = defineProps<{
  context?: AftersaleContext;
  /** 预填变化时只更新变了的客户、产品字段，已填的其余内容保留（统一建单页用；默认关闭，整份重写） */
  refreshChangedOnly?: boolean;
  snapshot?: Record<string, unknown>;
  readOnly?: boolean;
}>();

const emit = defineEmits<{ change: [snapshot: Record<string, unknown>] }>();

/** 展示用的空值占位（「—」等）不是值：预填时按空处理，不写进售后单与履历 */
const PLACEHOLDER = /^[\s—–\-－]*$/;
function val(v?: string): string {
  return v == null || PLACEHOLDER.test(v) ? '' : v.trim();
}

/** 拆解 "安徽省 / 合肥市 / 蜀山区" → [省,市,区] */
function splitRegion(region?: string): [string, string, string] {
  const parts = val(region).split('/').map((s) => val(s));
  return [parts[0] ?? '', parts[1] ?? '', parts[2] ?? ''];
}

const form = reactive({
  customerName: '', customerPhone: '',
  province: '', city: '', district: '',
  address: '', fault: '', faultAttachments: [] as string[],
  productCategory: '', productName: '',
  serviceType: AFTERSALE_SERVICE_TYPES[0], serviceMethod: AFTERSALE_SERVICE_METHODS[0],
  brand: '', productAttr: '', sn: '',
  // 上门
  visitTime: '', visitNote: '',
  // 取件（寄修）
  pickProvince: '', pickCity: '', pickDistrict: '',
  pickName: '', pickPhone: '', pickAddress: '',
  // 回寄（寄修）
  backProvince: '', backCity: '', backDistrict: '',
  backName: '', backPhone: '', backAddress: '',
  detail: '',
});

function prefill(ctx?: AftersaleContext) {
  if (!ctx) return;
  const [p, c, d] = splitRegion(ctx.region);
  form.customerName = val(ctx.customerName);
  form.customerPhone = val(ctx.customerPhone);
  form.province = p; form.city = c; form.district = d;
  form.address = val(ctx.address);
  form.fault = val(ctx.fault);
  form.faultAttachments = [...(ctx.faultAttachments ?? [])];
  form.productCategory = val(ctx.productCategory);
  form.productName = val(ctx.productName);
  form.sn = val(ctx.sn);
  // 取件/回寄默认使用客户信息
  form.pickName = form.backName = form.customerName;
  form.pickPhone = form.backPhone = form.customerPhone;
  form.pickProvince = form.backProvince = form.province;
  form.pickCity = form.backCity = form.city;
  form.pickDistrict = form.backDistrict = form.district;
  form.pickAddress = form.backAddress = form.address;
}
function refreshChanged(ctx?: AftersaleContext, old?: AftersaleContext) {
  if (!ctx) return;
  const customerKeys = ['customerName', 'customerPhone', 'region', 'address'] as const;
  if (customerKeys.some((k) => ctx[k] !== old?.[k])) {
    const [p, c, d] = splitRegion(ctx.region);
    form.customerName = val(ctx.customerName);
    form.customerPhone = val(ctx.customerPhone);
    form.province = p; form.city = c; form.district = d;
    form.address = val(ctx.address);
    form.pickName = form.backName = form.customerName;
    form.pickPhone = form.backPhone = form.customerPhone;
    form.pickProvince = form.backProvince = form.province;
    form.pickCity = form.backCity = form.city;
    form.pickDistrict = form.backDistrict = form.district;
    form.pickAddress = form.backAddress = form.address;
  }
  if (ctx.productCategory !== old?.productCategory) form.productCategory = val(ctx.productCategory);
  if (ctx.productName !== old?.productName) form.productName = val(ctx.productName);
}
prefill(props.context);
if (props.snapshot) Object.assign(form, JSON.parse(JSON.stringify(props.snapshot)));
watch(form, () => { if (!props.readOnly) emit('change', JSON.parse(JSON.stringify(form))); }, { deep: true, flush: 'sync' });
watch(() => props.context, (ctx, old) => {
  if (props.readOnly) return;
  if (props.refreshChangedOnly) refreshChanged(ctx, old);
  else prefill(ctx);
});

watch(() => [props.readOnly, props.snapshot], () => {
  if (props.readOnly && props.snapshot) Object.assign(form, JSON.parse(JSON.stringify(props.snapshot)));
});
const inheritedCategory = form.productCategory;
const inheritedProduct = form.productName;
const productCatalog: Record<string, string[]> = Object.fromEntries(Object.entries(PRODUCT_NAMES).map(([key, names]) => [key, [...names]]));
function collectProducts(nodes: ProductTreeNode[], category = '') {
  for (const node of nodes) {
    const next = node.kind === '产品分类' ? node.title : category;
    if (node.kind === '产品' && category) productCatalog[category] = [...new Set([...(productCatalog[category] || []), node.title])];
    if (node.children) collectProducts(node.children, next);
  }
}
collectProducts(PRODUCT_TREE_DATA);
const productCategoryOptions = computed(() => opt([...new Set([...PRODUCT_CATEGORIES, ...Object.keys(productCatalog), ...(form.productCategory ? [form.productCategory] : [])])]));
const productNameOptions = computed(() => opt([...new Set([
  ...(productCatalog[form.productCategory] || []),
  ...(form.productCategory === inheritedCategory && inheritedProduct ? [inheritedProduct] : []),
  ...(form.productCategory === props.context?.productCategory && props.context.productName ? [props.context.productName] : []),
])]));
function onProductCategoryChange() {
  if (!productNameOptions.value.some((row) => row.value === form.productName)) form.productName = '';
}

const isVisit = computed(() => form.serviceMethod === '上门');
const isMail = computed(() => form.serviceMethod === '寄修');

const opt = (arr: readonly string[]) => arr.map((v) => ({ value: v, label: v }));

/**
 * 售后建单页自身的必填校验（《【1025】》§2.2：必填项为空或全空格时售后建单页原样提示，客服侧不另出提示）。
 * 条件必填随服务方式：寄修＝取件 / 回寄的联系人、号码、省市区和详细地址。
 */
type ReqKey = keyof typeof form | 'region' | 'pickRegion' | 'backRegion';
const REQUIRED: { key: ReqKey; msg: string; when?: () => boolean }[] = [
  { key: 'customerName', msg: '请输入客户名称' },
  { key: 'customerPhone', msg: '请输入联系号码' },
  { key: 'region', msg: '请选择省市区' },
  { key: 'visitTime', msg: '请选择上门预约时间', when: () => isVisit.value },
  { key: 'fault', msg: '请输入故障描述' },
  { key: 'productCategory', msg: '请选择产品分类' },
  { key: 'productName', msg: '请选择产品名称' },
  { key: 'serviceType', msg: '请选择售后服务类型' },
  { key: 'serviceMethod', msg: '请选择售后服务方式' },
  { key: 'pickName', msg: '请输入寄件人姓名', when: () => isMail.value },
  { key: 'pickPhone', msg: '请输入寄件人号码', when: () => isMail.value },
  { key: 'pickRegion', msg: '请选择寄件人省市区', when: () => isMail.value },
  { key: 'pickAddress', msg: '请输入寄件人详细地址', when: () => isMail.value },
  { key: 'backName', msg: '请输入收货人姓名', when: () => isMail.value },
  { key: 'backPhone', msg: '请输入收货人号码', when: () => isMail.value },
  { key: 'backRegion', msg: '请选择收货人省市区', when: () => isMail.value },
  { key: 'backAddress', msg: '请输入收货人详细地址', when: () => isMail.value },
];
const errs = reactive<Partial<Record<ReqKey, string>>>({});
const blank = (key: ReqKey) => {
  if (key === 'region') return [form.province, form.city, form.district].some((v) => !v?.trim());
  if (key === 'pickRegion') return [form.pickProvince, form.pickCity, form.pickDistrict].some((v) => !v?.trim());
  if (key === 'backRegion') return [form.backProvince, form.backCity, form.backDistrict].some((v) => !v?.trim());
  return !String(form[key] ?? '').trim();
};
const MAIL_LABEL = {
  pickName: '寄件人姓名', pickPhone: '寄件人号码', pickAddress: '寄件人详细地址',
  backName: '收货人姓名', backPhone: '收货人号码', backAddress: '收货人详细地址',
} as const;
function validate(): boolean {
  for (const k of Object.keys(errs) as ReqKey[]) delete errs[k];
  for (const r of REQUIRED) if ((!r.when || r.when()) && blank(r.key)) errs[r.key] = r.msg;
  return Object.keys(errs).length === 0;
}
// 补齐即撤掉该项提示
watch(form, () => {
  for (const k of Object.keys(errs) as ReqKey[]) if (!blank(k)) delete errs[k];
});

/**
 * 交出**整份表单**。此前只回传 serviceType / serviceMethod / detail 三项，
 * 客户、省市区、详细地址、故障描述、产品分类、SN 等 20 余个字段在提交那一刻全部丢弃 ——
 * 而转售后是在售后侧真建一张单，缺这些字段售后接到的是张空单（基线 §5.1「服务节点」）。
 *
 * 条件字段按服务方式取舍：上门方式不带取件 / 回寄，寄修方式不带上门预约，
 * 避免把上一次切换留下的残值一并送出。
 */
function getPayload(): AftersalePayload | null {
  if (props.readOnly || !validate()) return null;
  const base = {
    customerName: form.customerName,
    customerPhone: form.customerPhone,
    province: form.province,
    city: form.city,
    district: form.district,
    address: form.address,
    fault: form.fault,
    faultAttachments: [...form.faultAttachments],
    productCategory: form.productCategory,
    productName: form.productName,
    serviceType: form.serviceType,
    serviceMethod: form.serviceMethod,
    brand: form.brand,
    productAttr: form.productAttr,
    sn: form.sn,
    detail: form.detail,
  };
  if (isVisit.value) {
    return { ...base, visitTime: form.visitTime, visitNote: form.visitNote };
  }
  if (isMail.value) {
    return {
      ...base,
      pickName: form.pickName,
      pickPhone: form.pickPhone,
      pickProvince: form.pickProvince,
      pickCity: form.pickCity,
      pickDistrict: form.pickDistrict,
      pickAddress: form.pickAddress,
      backName: form.backName,
      backPhone: form.backPhone,
      backProvince: form.backProvince,
      backCity: form.backCity,
      backDistrict: form.backDistrict,
      backAddress: form.backAddress,
    };
  }
  return base;
}

defineExpose({ getPayload, snapshot: () => JSON.parse(JSON.stringify(form)) as Record<string, unknown> });
</script>

<template>
  <a-config-provider :component-disabled="readOnly">
  <div class="as-form">
    <div v-if="context?.sourceBusinessType || context?.sourceProblemPath || context?.sourceReporters?.length" class="as-section as-source-section">
      <div class="as-source-heading">
        <div class="as-sec-title">来源信息</div>
        <span class="as-file-hint as-source-hint">仅供核对，正式写入范围待售后接口确认</span>
      </div>
      <div class="as-source-grid">
        <div v-if="context?.sourceBusinessType" class="as-source-item">
          <span class="as-source-label">业务类型</span>
          <span>{{ context.sourceBusinessType }}</span>
        </div>
        <div v-if="context?.sourceProblemPath" class="as-source-item">
          <span class="as-source-label">问题分类</span>
          <span>{{ context.sourceProblemPath }}</span>
        </div>
        <div v-if="context?.sourceReporters?.length" class="as-source-item as-source-reporters">
          <span class="as-source-label">代报人</span>
          <span>{{ context.sourceReporters.map((row) => [row.name, row.phone, row.relation].filter(Boolean).join(' · ')).join('；') }}</span>
        </div>
      </div>
    </div>
    <!-- 客户信息 -->
    <div class="as-section">
      <div class="as-sec-title">客户信息</div>
      <div class="as-grid">
        <div class="as-field">
          <div class="as-label is-required">客户名称</div>
          <a-input v-model:value="form.customerName" placeholder="输入姓名或手机号查询外部客户，查不到可直接填写" :status="errs.customerName ? 'error' : undefined" />
          <div v-if="errs.customerName" class="as-err">{{ errs.customerName }}</div>
        </div>
        <div class="as-field">
          <div class="as-label is-required">联系号码</div>
          <a-input v-model:value="form.customerPhone" placeholder="输入姓名或手机号查询外部客户" :status="errs.customerPhone ? 'error' : undefined" />
          <div v-if="errs.customerPhone" class="as-err">{{ errs.customerPhone }}</div>
        </div>
      </div>
      <div class="as-field">
        <div class="as-label is-required">省市区</div>
        <div class="as-region">
          <a-select v-model:value="form.province" :options="opt([form.province || '安徽省','北京市','上海市'])" placeholder="省" style="flex:1" :status="errs.region && !form.province ? 'error' : undefined" />
          <a-select v-model:value="form.city" :options="opt([form.city || '合肥市'])" placeholder="市" style="flex:1" :status="errs.region && !form.city ? 'error' : undefined" />
          <a-select v-model:value="form.district" :options="opt([form.district || '蜀山区'])" placeholder="区/县" style="flex:1" :status="errs.region && !form.district ? 'error' : undefined" />
        </div>
        <div v-if="errs.region" class="as-err">{{ errs.region }}</div>
      </div>
      <div class="as-field">
        <div class="as-label">详细地址</div>
        <a-input v-model:value="form.address" placeholder="请输入地址" :status="errs.address ? 'error' : undefined" />
        <div v-if="errs.address" class="as-err">{{ errs.address }}</div>
      </div>
      <div v-if="isVisit" class="as-grid">
        <div class="as-field">
          <div class="as-label is-required">上门预约时间</div>
          <a-date-picker v-model:value="form.visitTime" show-time value-format="YYYY-MM-DD HH:mm" format="YYYY-MM-DD HH:mm" :status="errs.visitTime ? 'error' : undefined" placeholder="请选择上门预约时间" style="width:100%" />
          <div v-if="errs.visitTime" class="as-err">{{ errs.visitTime }}</div>
        </div>
        <div class="as-field">
          <div class="as-label">预约备注</div>
          <a-input v-model:value="form.visitNote" placeholder="请输入备注" />
        </div>
      </div>
      <div class="as-field">
        <div class="as-label is-required">故障描述</div>
        <div class="as-textarea-control" :class="{ 'is-error': errs.fault }">
          <OpTextareaAttach
            v-model="form.fault"
            v-model:attachments="form.faultAttachments"
            :rows="3"
            :maxlength="200"
            :accept-exts="['jpg', 'jpeg', 'png', 'gif', 'webp', 'mp4', 'mov', 'avi']"
            :max-count="9"
            :max-file-size-by-ext-mb="{ jpg:10, jpeg:10, png:10, gif:10, webp:10, mp4:20, mov:20, avi:20 }"
            :readonly="readOnly"
            placeholder="请输入描述"
          />
          <div class="as-file-hint">最多9个；单张图片≤10M，单个视频≤20M</div>
        </div>
        <div v-if="errs.fault" class="as-err">{{ errs.fault }}</div>
      </div>
    </div>

    <!-- 产品信息 -->
    <div class="as-section">
      <div class="as-sec-title">产品信息</div>
      <div class="as-grid">
        <div class="as-field">
          <div class="as-label is-required">产品分类</div>
          <a-select v-model:value="form.productCategory" :options="productCategoryOptions" show-search :filter-option="filterSelectOption" option-filter-prop="label" placeholder="请选择产品分类" :status="errs.productCategory ? 'error' : undefined" @change="onProductCategoryChange" />
          <div v-if="errs.productCategory" class="as-err">{{ errs.productCategory }}</div>
        </div>
        <div class="as-field">
          <div class="as-label is-required">产品名称</div>
          <a-select v-model:value="form.productName" :options="productNameOptions" :disabled="readOnly || !form.productCategory" show-search :filter-option="filterSelectOption" option-filter-prop="label" placeholder="请选择产品名称" :status="errs.productName ? 'error' : undefined" />
          <div v-if="errs.productName" class="as-err">{{ errs.productName }}</div>
        </div>
        <div class="as-field">
          <div class="as-label is-required">售后服务类型</div>
          <a-select v-model:value="form.serviceType" :options="opt(AFTERSALE_SERVICE_TYPES)" style="width:100%" />
        </div>
        <div class="as-field">
          <div class="as-label is-required">售后服务方式</div>
          <a-select v-model:value="form.serviceMethod" :options="opt(AFTERSALE_SERVICE_METHODS)" style="width:100%" />
        </div>
        <div class="as-field">
          <div class="as-label">品牌</div>
          <a-input v-model:value="form.brand" placeholder="按产品自动带出" disabled />
        </div>
        <div class="as-field">
          <div class="as-label">产品属性</div>
          <a-input v-model:value="form.productAttr" placeholder="按产品自动带出" disabled />
        </div>
        <div class="as-field">
          <div class="as-label">设备 SN</div>
          <a-input v-model:value="form.sn" placeholder="请输入SN" />
        </div>
      </div>
    </div>

    <!-- 取件 / 回寄信息（服务方式=寄修） -->
    <template v-if="isMail">
      <div class="as-section">
        <div class="as-sec-title">取件信息</div>
        <div class="as-grid">
          <div v-for="k in (['pickName', 'pickPhone'] as const)" :key="k" class="as-field">
            <div class="as-label is-required">{{ MAIL_LABEL[k] }}</div>
            <a-input v-model:value="form[k]" :status="errs[k] ? 'error' : undefined" />
            <div v-if="errs[k]" class="as-err">{{ errs[k] }}</div>
          </div>
        </div>
        <div class="as-field">
          <div class="as-label is-required">寄件人省市区</div>
          <div class="as-region">
            <a-select v-model:value="form.pickProvince" :options="opt([form.pickProvince || '安徽省','北京市','上海市'])" placeholder="省" style="flex:1" :status="errs.pickRegion && !form.pickProvince ? 'error' : undefined" />
            <a-select v-model:value="form.pickCity" :options="opt([form.pickCity || '合肥市'])" placeholder="市" style="flex:1" :status="errs.pickRegion && !form.pickCity ? 'error' : undefined" />
            <a-select v-model:value="form.pickDistrict" :options="opt([form.pickDistrict || '蜀山区'])" placeholder="区/县" style="flex:1" :status="errs.pickRegion && !form.pickDistrict ? 'error' : undefined" />
          </div>
          <div v-if="errs.pickRegion" class="as-err">{{ errs.pickRegion }}</div>
        </div>
        <div class="as-field">
          <div class="as-label is-required">{{ MAIL_LABEL.pickAddress }}</div>
          <a-input v-model:value="form.pickAddress" :status="errs.pickAddress ? 'error' : undefined" />
          <div v-if="errs.pickAddress" class="as-err">{{ errs.pickAddress }}</div>
        </div>
      </div>
      <div class="as-section">
        <div class="as-sec-title">回寄信息</div>
        <div class="as-grid">
          <div v-for="k in (['backName', 'backPhone'] as const)" :key="k" class="as-field">
            <div class="as-label is-required">{{ MAIL_LABEL[k] }}</div>
            <a-input v-model:value="form[k]" :status="errs[k] ? 'error' : undefined" />
            <div v-if="errs[k]" class="as-err">{{ errs[k] }}</div>
          </div>
        </div>
        <div class="as-field">
          <div class="as-label is-required">收货人省市区</div>
          <div class="as-region">
            <a-select v-model:value="form.backProvince" :options="opt([form.backProvince || '安徽省','北京市','上海市'])" placeholder="省" style="flex:1" :status="errs.backRegion && !form.backProvince ? 'error' : undefined" />
            <a-select v-model:value="form.backCity" :options="opt([form.backCity || '合肥市'])" placeholder="市" style="flex:1" :status="errs.backRegion && !form.backCity ? 'error' : undefined" />
            <a-select v-model:value="form.backDistrict" :options="opt([form.backDistrict || '蜀山区'])" placeholder="区/县" style="flex:1" :status="errs.backRegion && !form.backDistrict ? 'error' : undefined" />
          </div>
          <div v-if="errs.backRegion" class="as-err">{{ errs.backRegion }}</div>
        </div>
        <div class="as-field">
          <div class="as-label is-required">{{ MAIL_LABEL.backAddress }}</div>
          <a-input v-model:value="form.backAddress" :status="errs.backAddress ? 'error' : undefined" />
          <div v-if="errs.backAddress" class="as-err">{{ errs.backAddress }}</div>
        </div>
      </div>
    </template>

    <!-- 转出说明：只在「转售后」弹窗出现（§2.2） -->
    <div v-if="!context?.isComplaint" class="as-field as-field-stack">
      <div class="as-label">转出说明</div>
      <a-textarea v-model:value="form.detail" :rows="2" placeholder="请填写转出说明" />
    </div>
  </div>
  </a-config-provider>
</template>

<style scoped>
.as-form { display: flex; flex-direction: column; gap: 12px; }
.as-section { display: flex; flex-direction: column; gap: 8px; padding: 12px; background: #f9fafb; border: 1px solid #eef0f2; border-radius: 8px; }
.as-sec-title { font-size: 13px; font-weight: 700; color: #1f2937; }
.as-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; }
/* key/value 左右布局，节省纵向空间 */
.as-field { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.as-err { flex-basis: 100%; padding-left: 98px; font-size: 12px; line-height: 1.5; color: #dc2626; }
.as-field-stack > .as-err { padding-left: 0; }
.as-label { flex: none; width: 90px; text-align: right; white-space: nowrap; font-size: 12px; color: #6b7280; }
.as-label.is-required::before { content: '*'; color: #ef4444; margin-right: 2px; }
.as-field > .ant-input,
.as-field > .ant-input-textarea,
.as-field > .ant-select,
.as-field > .as-region,
.as-field > .as-textarea-control { flex: 1; min-width: 0; }
.as-field-stack {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}
.as-field-stack > .as-label {
  width: auto;
  text-align: left;
}
.as-field-stack > .ant-input,
.as-field-stack > textarea.ant-input {
  width: 100%;
}
.as-region { display: flex; gap: 6px; }
.as-textarea-control.is-error :deep(.textarea-shell) { border-color: #ff4d4f; }
.as-file-hint { margin-top: 4px; font-size: 11px; line-height: 1.4; color: #9ca3af; }
.as-source-section { background: #f8fafc; }
.as-source-heading { display: flex; align-items: center; gap: 8px; }
.as-source-hint { margin-top: 0; }
.as-source-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 24px; color: #334155; font-size: 13px; line-height: 22px; }
.as-source-item { display: flex; min-width: 0; gap: 12px; }
.as-source-reporters { grid-column: 1 / -1; }
.as-source-label { flex: 0 0 64px; color: #64748b; }
@media (max-width: 720px) { .as-source-grid { grid-template-columns: 1fr; } .as-source-reporters { grid-column: auto; } }
</style>

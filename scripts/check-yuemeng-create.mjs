import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer, loadConfigFromFile } from 'vite';
import { createPinia, setActivePinia } from 'pinia';

const data = new Map();
globalThis.localStorage = globalThis.sessionStorage = {
  getItem: (key) => data.get(key) ?? null,
  setItem: (key, value) => data.set(key, value),
  removeItem: (key) => data.delete(key),
};
globalThis.window = globalThis;
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.fetch = async () => { throw new Error('External requests are forbidden in this check'); };

const { config } = await loadConfigFromFile({ command: 'serve', mode: 'test' }, 'vite.config.ts');
const server = await createServer({
  ...config,
  configFile: false,
  plugins: config.plugins.filter((plugin) => plugin?.name !== 'unplugin-vue-components'),
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const pinia = createPinia();
  setActivePinia(pinia);
  const { useUserStore } = await server.ssrLoadModule('/src/stores/user.ts');
  const { useCreateWorkItemsStore } = await server.ssrLoadModule('/src/stores/createWorkItems.ts');
  const { useProblemTagsStore } = await server.ssrLoadModule('/src/stores/problemTags.ts');
  const { workTitle } = await server.ssrLoadModule('/src/views/tickets/types/createWork.ts');
  const { PRODUCT_NAMES } = await server.ssrLoadModule('/src/views/tickets/types/createTicket.ts');
  const { matchesAftersaleClassification, buildYuemengSourceContext } = await server.ssrLoadModule('/src/views/tickets/components/unified-create/yuemengCreate.ts');

  useUserStore().setRole('agent-l2');
  const works = useCreateWorkItemsStore();
  const general = works.open({ action: 'create', scene: 'general' });
  const yuemeng = works.open({ action: 'create', scene: 'yuemeng' });
  assert.notEqual(general.id, yuemeng.id);
  assert.equal(yuemeng.identity, 'create:yuemeng');
  assert.equal(workTitle(general.context), '统一建单');
  assert.equal(workTitle(yuemeng.context), '悦盟售后建单');

  const rows = useProblemTagsStore().enabledRows;
  const regularTag = rows.find((row) => row.exclusive !== '售后' && Object.values(PRODUCT_NAMES).some((names) => names.includes(row.productName)));
  const saleTag = rows.find((row) => row.exclusive === '售后' && Object.values(PRODUCT_NAMES).some((names) => names.includes(row.productName)));
  assert.ok(regularTag, 'a standard problem tag is required for the non-aftersale branch');
  assert.ok(saleTag, 'an aftersale problem tag is required for the aftersale branch');
  assert.equal(matchesAftersaleClassification(rows, {
    productName: regularTag.productName, problemL1: regularTag.tagL1, problemL2: regularTag.tagL2, problemL3: regularTag.tagL3,
  }), false);
  assert.equal(matchesAftersaleClassification(rows, {
    productName: saleTag.productName, problemL1: saleTag.tagL1, problemL2: saleTag.tagL2, problemL3: saleTag.tagL3,
  }), true);

  const bridged = buildYuemengSourceContext({
    businessType: '智能硬件', problemL1: saleTag.tagL1, problemL2: saleTag.tagL2, problemL3: saleTag.tagL3,
    reporters: [{ name: ' 悦盟报单人 ', phone: ' 13800000000 ', relation: ' 同事 ' }, { name: ' ', phone: '', relation: '家属' }],
  });
  assert.deepEqual(bridged, {
    sourceBusinessType: '智能硬件',
    sourceProblemPath: [saleTag.tagL1, saleTag.tagL2, saleTag.tagL3].filter(Boolean).join(' / '),
    sourceReporters: [{ name: '悦盟报单人', phone: '13800000000', relation: '同事' }],
  });

  const unifiedSource = await readFile('src/views/tickets/components/unified-create/UnifiedCreateForm.vue', 'utf8');
  const modalSource = await readFile('src/views/tickets/components/unified-create/WorkAftersaleModal.vue', 'utf8');
  const aftersaleFormSource = await readFile('src/views/tickets/components/operation/AftersaleCreateForm.vue', 'utf8');
  const homeSource = await readFile('src/views/home/HomeOverviewView.vue', 'utf8');
  assert.match(homeSource, /key="yuemeng">悦盟售后建单/);
  assert.match(unifiedSource, /import WorkAftersaleModal from/);
  assert.match(unifiedSource, /matchesAftersaleClassification\(problemTags\.enabledRows, form\)/);
  assert.match(modalSource, /import AftersaleCreateForm from/);
  assert.match(aftersaleFormSource, /仅供核对，正式写入范围待售后接口确认/);
  assert.doesNotMatch(unifiedSource, /YuemengAftersaleForm|YueMengAftersaleForm/);
  console.log('6 checks passed: entry isolation, standard branch, aftersale branch, field bridge, form reuse, source notice');
} finally {
  await server.close();
}

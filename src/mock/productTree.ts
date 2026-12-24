import { FLASH_MODEL_SEED } from '@/mock/flash/models';

/** 产品树 mock：BGBU → 业务线 → 产品线 → 产品分类 → 产品（五级，与产品管理页共用） */
export interface ProductTreeNode {
  key: string;
  title: string;
  kind: 'BGBU' | '业务线' | '产品线' | '产品分类' | '产品';
  /** 产品启停状态，未指定时视为启用。 */
  enabled?: boolean;
  a?: number;
  b?: number;
  children?: ProductTreeNode[];
}

export const PRODUCT_TREE_DATA: ProductTreeNode[] = [
  {
    key: 'bg-consumer', title: '消费者BG', kind: 'BGBU',
    children: [
      {
        key: 'yx-hw', title: '智能硬件业务线', kind: '业务线',
        children: [
          {
            key: 'px-rec', title: '录音笔产品线', kind: '产品线',
            children: [
              {
                key: 'fl-rec', title: '录音笔系列', kind: '产品分类',
                children: [
                  { key: 'p-h1', title: '讯飞录音笔H1', kind: '产品' },
                  { key: 'p-h2', title: '讯飞录音笔H2', kind: '产品', enabled: false },
                ],
              },
            ],
          },
          {
            key: 'px-trans', title: '翻译机产品线', kind: '产品线',
            children: [
              {
                key: 'fl-trans', title: '翻译机系列', kind: '产品分类',
                children: [
                  { key: 'p1', title: '三防翻译机', kind: '产品' },
                  { key: 'p2', title: '汉维翻译机', kind: '产品' },
                ],
              },
            ],
          },
          {
            // 讯飞听见（转写服务，与录音笔同属听见；产品分类与建单页同为「软件服务」）
            key: 'px-tingjian', title: '讯飞听见产品线', kind: '产品线',
            children: [
              {
                key: 'fl-tingjian-soft', title: '软件服务', kind: '产品分类',
                children: [
                  { key: 'p-zxw-tingjian', title: '讯飞听见', kind: '产品' },
                ],
              },
            ],
          },
          {
            // 建单「智能硬件」分类下的产品（问题分类按产品维护，11-02 D2；产品分类与建单页同为「智能硬件」）
            key: 'px-home', title: '智能家居产品线', kind: '产品线',
            children: [
              {
                key: 'fl-home', title: '智能硬件', kind: '产品分类',
                children: [
                  { key: 'p-hw-x1', title: '智能音箱 X1', kind: '产品' },
                  { key: 'p-hw-r2', title: '扫地机器人 R2', kind: '产品' },
                  { key: 'p-hw-air', title: '蓝牙耳机 Air', kind: '产品' },
                  { key: 'p-hw-l1', title: '智能门锁 L1', kind: '产品' },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    key: 'bg-fin', title: '金融科技事业部', kind: 'BGBU',
    children: [
      {
        key: 'yx-ops', title: '智慧运营业务线', kind: '业务线',
        children: [
          {
            key: 'px-cs', title: '智能客服产品线', kind: '产品线',
            children: [
              {
                key: 'fl-qc', title: '智能质检系列', kind: '产品分类',
                children: [
                  { key: 'p3', title: '讯飞智能质检系统V1.0', kind: '产品' },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    // 智慧课堂学生平板（挂刷机类问题分类的产品，10-19 C1；产品分类与建单页同为「学习硬件」）
    key: 'bg-edu', title: '教育事业群', kind: 'BGBU',
    children: [
      {
        key: 'yx-class', title: '智慧课堂业务线', kind: '业务线',
        children: [
          {
            key: 'px-tablet', title: '学生平板产品线', kind: '产品线',
            children: [
              {
                key: 'fl-tablet', title: '学习硬件', kind: '产品分类',
                children: [
                  ...FLASH_MODEL_SEED.map((m) => ({ key: `p-edu-${m.id}`, title: m.model, kind: '产品' as const })),
                  // 建单「学习硬件」分类下的学习机（11-02 D2）
                  { key: 'p-edu-t20', title: '学习机 T20', kind: '产品' as const },
                  { key: 'p-edu-x3pro', title: '学习机 X3 Pro', kind: '产品' as const },
                ],
              },
            ],
          },
        ],
      },
      {
        // 个性化学习手册（挂个册退费类问题分类的产品，1120；产品分类与建单页同为「软件服务」）
        key: 'yx-zxw', title: '智学网业务线', kind: '业务线',
        children: [
          {
            key: 'px-zxw', title: '智学网产品线', kind: '产品线',
            children: [
              {
                key: 'fl-zxw-soft', title: '软件服务', kind: '产品分类',
                children: [
                  { key: 'p-edu-zxw-handbook', title: '个性化学习手册', kind: '产品' },
                  // 建单「软件服务」分类下的产品（11-02 D2）
                  { key: 'p-zxw-member', title: '智学网会员', kind: '产品' },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
];

export const PRODUCT_TREE_KIND_COLOR: Record<ProductTreeNode['kind'], string> = {
  BGBU: 'blue', 业务线: 'green', 产品线: 'orange', 产品分类: 'red', 产品: 'default',
};

export const PRODUCT_TREE_DEFAULT_EXPANDED = [
  'bg-consumer', 'yx-hw', 'px-rec', 'fl-rec', 'px-trans', 'fl-trans', 'px-tingjian', 'fl-tingjian-soft', 'px-home', 'fl-home',
  'bg-fin', 'yx-ops', 'px-cs', 'fl-qc',
  'bg-edu', 'yx-class', 'px-tablet', 'fl-tablet', 'yx-zxw', 'px-zxw', 'fl-zxw-soft',
];

function walk(nodes: ProductTreeNode[], fn: (n: ProductTreeNode) => void) {
  for (const n of nodes) {
    fn(n);
    if (n.children?.length) walk(n.children, fn);
  }
}

export function findProductTreeNode(key: string): ProductTreeNode | null {
  let found: ProductTreeNode | null = null;
  walk(PRODUCT_TREE_DATA, (n) => { if (n.key === key) found = n; });
  return found;
}

/** 收集节点下所有产品 key（含自身若为产品） */
export function collectProductKeysUnder(nodeKey: string | null): Set<string> | null {
  if (!nodeKey) return null;
  const node = findProductTreeNode(nodeKey);
  if (!node) return new Set();
  const keys = new Set<string>();
  walk([node], (n) => { if (n.kind === '产品') keys.add(n.key); });
  return keys;
}

export function productTitleByKey(key: string): string {
  return findProductTreeNode(key)?.title ?? key;
}

/** 列出产品树中全部产品节点 */
export function listProductNodes(): ProductTreeNode[] {
  const list: ProductTreeNode[] = [];
  walk(PRODUCT_TREE_DATA, (n) => { if (n.kind === '产品') list.push(n); });
  return list;
}

/** 按关键词过滤产品树（保留匹配节点及其祖先链） */
export function filterProductTree(nodes: ProductTreeNode[], keyword: string): ProductTreeNode[] {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return nodes;
  function recur(items: ProductTreeNode[]): ProductTreeNode[] {
    return items.reduce<ProductTreeNode[]>((acc, n) => {
      const kids = n.children ? recur(n.children) : [];
      if (n.title.toLowerCase().includes(kw) || kids.length) {
        acc.push({ ...n, children: kids.length ? kids : undefined });
      }
      return acc;
    }, []);
  }
  return recur(nodes);
}

/** 产品 key → 从根到叶的祖先链（含自身） */
export function productAncestors(key: string): ProductTreeNode[] {
  const path: ProductTreeNode[] = [];
  function dfs(nodes: ProductTreeNode[], trail: ProductTreeNode[]): boolean {
    for (const n of nodes) {
      const t = [...trail, n];
      if (n.key === key) { path.push(...t); return true; }
      if (n.children?.length && dfs(n.children, t)) return true;
    }
    return false;
  }
  dfs(PRODUCT_TREE_DATA, []);
  return path;
}

/** 产品 key → 事业部（BGBU 层）/ 产品线（产品线层），按树路径派生 */
export function productMetaByKey(key: string): { bizType: string; prodCat: string } {
  const path = productAncestors(key);
  const bg = path.find((n) => n.kind === 'BGBU');
  const line = path.find((n) => n.kind === '产品线');
  return { bizType: bg?.title ?? '消费者BG', prodCat: line?.title ?? '其他' };
}

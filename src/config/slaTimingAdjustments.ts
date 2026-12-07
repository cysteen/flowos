export const LEGACY_SLA_PAUSE_SCENES = [
  { value: 'hold', label: '工单挂起', statuses: ['已挂起'] },
  { value: 'product-rd', label: '升级产研', statuses: ['已升级产研'] },
  { value: 'tech-support', label: '升级技术支持', statuses: ['已升级技术支持'] },
  { value: 'after-sales', label: '转售后', statuses: ['已转出'] },
] as const;

// 保留旧场景字典用于读取历史停表记录，新配置仅支持转售后。
export const SLA_PAUSE_SCENES = LEGACY_SLA_PAUSE_SCENES.filter(scene => scene.value === 'after-sales');
export type SlaPauseScene = typeof LEGACY_SLA_PAUSE_SCENES[number]['value'];

export const DEFAULT_SLA_PAUSE_SCENES: SlaPauseScene[] = SLA_PAUSE_SCENES.map((scene) => scene.value);

const ENGINE_STORAGE_KEY = 'flowos-sla-engine:v1';

function isPauseScene(value: unknown): value is SlaPauseScene {
  return SLA_PAUSE_SCENES.some((scene) => scene.value === value);
}

export function normalizeSlaPauseScenes(value: unknown, fallback: SlaPauseScene[] = DEFAULT_SLA_PAUSE_SCENES): SlaPauseScene[] {
  if (!Array.isArray(value)) return [...fallback];
  return value.filter(isPauseScene);
}

export interface SlaPauseSceneConfig {
  scenes: SlaPauseScene[];
  source: 'default' | 'saved' | 'invalid';
}

export function readSlaPauseSceneConfig(): SlaPauseSceneConfig {
  if (typeof window === 'undefined') return { scenes: [...DEFAULT_SLA_PAUSE_SCENES], source: 'default' };
  try {
    const raw = window.localStorage.getItem(ENGINE_STORAGE_KEY);
    if (!raw) return { scenes: [...DEFAULT_SLA_PAUSE_SCENES], source: 'default' };
    const parsed = JSON.parse(raw) as { pauseScenes?: unknown };
    if (!Array.isArray(parsed.pauseScenes)) {
      // Older saved configurations did not contain this field. Treat them as a
      // fresh environment instead of silently disabling an agreed default.
      return { scenes: [...DEFAULT_SLA_PAUSE_SCENES], source: 'default' };
    }
    return { scenes: normalizeSlaPauseScenes(parsed.pauseScenes, []), source: 'saved' };
  } catch {
    // A broken configuration must never broaden the pause scope. Fail closed:
    // business actions continue and SLA keeps running until the setting is fixed.
    return { scenes: [], source: 'invalid' };
  }
}

export function readSlaPauseScenes(): SlaPauseScene[] {
  return readSlaPauseSceneConfig().scenes;
}

export function slaPauseSceneForStatus(status: string): typeof SLA_PAUSE_SCENES[number] | undefined {
  return SLA_PAUSE_SCENES.find((scene) => (scene.statuses as readonly string[]).includes(status));
}

export function isSlaPauseStatusEnabled(status: string): boolean {
  const scene = slaPauseSceneForStatus(status);
  return !!scene && readSlaPauseScenes().includes(scene.value);
}

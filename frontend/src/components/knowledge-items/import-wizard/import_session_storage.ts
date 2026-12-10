import type { KnowledgeItem } from '../../../types/knowledgeItems';
import type { WizardFileEntry, WizardParserConfig, WizardStep } from './import_wizard_types';

/**
 * 导入向导的断点续填：按知识库隔离存在 sessionStorage。
 *
 * 只续填「安全可恢复」的部分——步骤、解析参数、已上传完成的条目；
 * 上传中/索引中的状态一律不落盘，避免恢复出一个永远停在 60% 的进度条。
 */
const STORAGE_PREFIX = 'ragbase:import-wizard:v1:';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface PersistedWizardEntry {
  uid: string;
  name: string;
  size: number;
  item: KnowledgeItem;
}

export interface PersistedWizardState {
  step: WizardStep;
  activeUid: string | null;
  entries: PersistedWizardEntry[];
  config: WizardParserConfig;
  savedAt: number;
}

/** 保存入参：只需要「可落盘」的字段，允许 item 尚未生成。 */
export interface WizardSnapshotInput {
  step: WizardStep;
  activeUid: string | null;
  entries: WizardFileEntry[];
  config: WizardParserConfig;
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    // 隐私模式/被策略禁用时访问会抛错：续填是增强能力，不可用就降级。
    return null;
  }
}

export function importWizardStorageKey(kbId: string): string {
  return `${STORAGE_PREFIX}${kbId}`;
}

export function saveImportWizardState(
  kbId: string,
  state: WizardSnapshotInput,
): void {
  const box = storage();
  if (!box) return;
  const uploaded = state.entries.filter(
    (entry) => entry.uploadStatus === 'uploaded' && entry.item,
  );
  const payload: PersistedWizardState = {
    step: state.step,
    activeUid: state.activeUid,
    entries: uploaded.map((entry) => ({
      uid: entry.uid,
      name: entry.name,
      size: entry.size,
      item: entry.item!,
    })),
    config: state.config,
    savedAt: Date.now(),
  };
  try {
    if (payload.entries.length === 0 && payload.step === 1) {
      box.removeItem(importWizardStorageKey(kbId));
      return;
    }
    box.setItem(importWizardStorageKey(kbId), JSON.stringify(payload));
  } catch {
    // 配额满/序列化失败都不该打断导入主流程。
  }
}

export function loadImportWizardState(kbId: string): PersistedWizardState | null {
  const box = storage();
  if (!box) return null;
  const raw = box.getItem(importWizardStorageKey(kbId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PersistedWizardState;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.entries) || !parsed.config) return null;
    if (Date.now() - (parsed.savedAt ?? 0) > MAX_AGE_MS) {
      box.removeItem(importWizardStorageKey(kbId));
      return null;
    }
    const step = [1, 2, 3, 4].includes(parsed.step) ? parsed.step : 1;
    return { ...parsed, step };
  } catch {
    box.removeItem(importWizardStorageKey(kbId));
    return null;
  }
}

export function clearImportWizardState(kbId: string): void {
  storage()?.removeItem(importWizardStorageKey(kbId));
}

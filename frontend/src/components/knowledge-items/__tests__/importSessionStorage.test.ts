import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearImportWizardState,
  importWizardStorageKey,
  loadImportWizardState,
  saveImportWizardState,
} from '../import-wizard/import_session_storage';
import { DEFAULT_WIZARD_CONFIG } from '../import-wizard/import_wizard_types';

const item = {
  id: 'ki-1',
  name: 'a.md',
  knowledgeItemType: 'document',
  sizeBytes: 1024,
  usageCount: 0,
  indexed: false,
} as never;

function entry(uid: string, status: 'uploaded' | 'uploading' = 'uploaded') {
  return {
    uid,
    name: 'a.md',
    size: 1024,
    uploadStatus: status,
    uploadProgress: status === 'uploaded' ? 100 : 40,
    previewStatus: 'idle' as const,
    indexStatus: 'waiting' as const,
    item: status === 'uploaded' ? item : undefined,
  };
}

beforeEach(() => {
  sessionStorage.clear();
});

describe('导入向导断点缓存', () => {
  it('只保存已上传完成的条目，上传中的进度不落盘', () => {
    saveImportWizardState('kb-1', {
      step: 2,
      activeUid: 'f_1',
      entries: [entry('f_1'), entry('f_2', 'uploading')],
      config: DEFAULT_WIZARD_CONFIG,
    });

    const saved = loadImportWizardState('kb-1');
    expect(saved?.step).toBe(2);
    expect(saved?.entries.map((e) => e.uid)).toEqual(['f_1']);
  });

  it('第 1 步空向导不写入缓存', () => {
    saveImportWizardState('kb-1', {
      step: 1,
      activeUid: null,
      entries: [],
      config: DEFAULT_WIZARD_CONFIG,
    });
    expect(sessionStorage.getItem(importWizardStorageKey('kb-1'))).toBeNull();
  });

  it('超过 24 小时的缓存视为失效并自动删除', () => {
    saveImportWizardState('kb-1', {
      step: 3,
      activeUid: null,
      entries: [entry('f_1')],
      config: DEFAULT_WIZARD_CONFIG,
    });
    const key = importWizardStorageKey('kb-1');
    const raw = JSON.parse(sessionStorage.getItem(key) as string);
    sessionStorage.setItem(
      key,
      JSON.stringify({ ...raw, savedAt: Date.now() - 25 * 60 * 60 * 1000 }),
    );

    expect(loadImportWizardState('kb-1')).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it('脏数据不抛错，直接当没有缓存', () => {
    sessionStorage.setItem(importWizardStorageKey('kb-1'), '{不是 json');
    expect(loadImportWizardState('kb-1')).toBeNull();
  });

  it('clear 后读不到缓存', () => {
    saveImportWizardState('kb-1', {
      step: 2,
      activeUid: null,
      entries: [entry('f_1')],
      config: DEFAULT_WIZARD_CONFIG,
    });
    clearImportWizardState('kb-1');
    expect(loadImportWizardState('kb-1')).toBeNull();
  });

  it('不同知识库互不串用', () => {
    saveImportWizardState('kb-1', {
      step: 2,
      activeUid: null,
      entries: [entry('f_1')],
      config: DEFAULT_WIZARD_CONFIG,
    });
    expect(loadImportWizardState('kb-2')).toBeNull();
  });
});

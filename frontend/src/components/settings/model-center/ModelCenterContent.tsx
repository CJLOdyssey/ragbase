import { useEffect, useMemo, useState } from 'react';
import type { KeyItem } from '@/data/keys';
import { useSearchParams } from 'react-router-dom';
import EditorDialog from './EditorDialog';
import { Icon } from './Icon';
import KeyVaultPane from './KeyVaultPane';
import ModelsPane from './ModelsPane';
import UsagePane from './UsagePane';
import useModelCenter, { type ModelRow } from './useModelCenter';
import './model-center.css';
import UiButton from '@/ui/button';

type Tab = 'models' | 'credential' | 'usage';

interface EditorState {
  mode: 'create' | 'edit';
  key: KeyItem | null;
  focusModel: string | null;
  presetProvider?: string | null;
  presetBaseUrl?: string | null;
}

/**
 * 模型中心内容区（页面态）。
 *
 * 原先是 antd Modal 的正文（ModelCenterModal），迁为一级页面后由
 * ModelCenterPage 用 PageShell + PageHeader 承载。这里只保留内容：
 * Tab / 列表 / 用量 / 编辑器 / toast，不再自带遮罩与标题栏。
 *
 * `.mc7-root` 只包内容区，不包 PageHeader —— model-center-core.css 里
 * `.mc7-root *` 是全局 reset（margin/padding/border 归零、button 压平），
 * 套住页头会把 PageHeader 的按钮与间距一起重置。
 */
export default function ModelCenterContent() {
  // Tab 状态放进 URL：/models?tab=usage 可刷新、可分享、可前进后退。
  // 用 replace 避免每次切 Tab 都往历史栈里塞一条。
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const tab: Tab =
    tabParam === 'usage' || tabParam === 'credential'
      ? tabParam
      : 'models';
  const setTab = (next: Tab) => {
    setSearchParams(
      next === 'models' ? {} : { tab: next },
      { replace: true },
    );
  };

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [light, setLight] = useState(
    () => !document.documentElement.classList.contains('dark'),
  );
  const {
    keys,
    providers,
    rows,
    loading,
    loadError,
    busy,
    testingId,
    statusBusyId,
    keyBusyId,
    keyTestingId,
    toast,
    refresh,
    save,
    renameKey,
    removeModel,
    toggleEnabled,
    test,
    toggleKeyActive,
    removeKey,
    testKey,
  } = useModelCenter();

  useEffect(() => {
    const update = () =>
      setLight(!document.documentElement.classList.contains('dark'));
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const keyById = useMemo(
    () => new Map(keys.map((key) => [key.id, key])),
    [keys],
  );

  const openCreate = () => {
    setEditor({ mode: 'create', key: null, focusModel: null });
  };

  const openEditRow = (row: ModelRow) => {
    const key = keyById.get(row.keyId);
    if (key) {
      setEditor({ mode: 'edit', key, focusModel: row.model });
    }
  };

  const switchEditorToCreate = (provider: string, baseUrl: string) => {
    setEditor({
      mode: 'create',
      key: null,
      focusModel: null,
      presetProvider: provider,
      presetBaseUrl: baseUrl,
    });
  };

  const deleteRow = (row: ModelRow) => {
    const key = keyById.get(row.keyId);
    if (key) void removeModel(key, row.model);
  };

  const testRow = (row: ModelRow) => {
    const key = keyById.get(row.keyId);
    if (key) void test(key, row.model);
  };

  const toggleRow = (row: ModelRow) => {
    void toggleEnabled(row);
  };

  const modelNames = Array.from(new Set(rows.map((row) => row.model))).sort(
    (a, b) => a.localeCompare(b),
  );

  return (
    <div className={`mc7-root is-page ${light ? 'is-light' : ''}`}>
      <div className="mc-modal v6-modal">
        <div className="v6-body">
          <div className="v7-tabs" role="tablist" aria-label="模型中心视图">
            <UiButton
              type="button"
              className={`v7-tab ${tab === 'models' ? 'is-on' : ''}`}
              role="tab"
              aria-selected={tab === 'models'}
              onClick={() => setTab('models')}
            >
              <span>模型</span>
            </UiButton>
            <UiButton
              type="button"
              className={`v7-tab ${tab === 'usage' ? 'is-on' : ''}`}
              role="tab"
              aria-selected={tab === 'usage'}
              onClick={() => setTab('usage')}
            >
              <span>用量</span>
            </UiButton>
            <UiButton
              type="button"
              className={`v7-tab ${tab === 'credential' ? 'is-on' : ''}`}
              role="tab"
              aria-selected={tab === 'credential'}
              onClick={() => setTab('credential')}
            >
              <span>API 密钥</span>
            </UiButton>
          </div>

          {tab === 'models' && (
            <ModelsPane
              rows={rows}
              loading={loading}
              loadError={loadError}
              testingId={testingId}
              statusBusyId={statusBusyId}
              busy={busy}
              onAdd={openCreate}
              onEdit={openEditRow}
              onDelete={deleteRow}
              onTest={testRow}
              onToggleEnabled={toggleRow}
              onRefresh={() => void refresh()}
            />
          )}

          {tab === 'usage' && <UsagePane keys={keys} models={modelNames} />}

          {tab === 'credential' && (
            <KeyVaultPane
              keys={keys}
              keyBusyId={keyBusyId}
              keyTestingId={keyTestingId}
              onRename={renameKey}
              onToggleActive={(key, next) => void toggleKeyActive(key, next)}
              onDelete={(key) => void removeKey(key)}
              onTest={(key) => void testKey(key)}
            />
          )}

          {editor && (
            <EditorDialog
              mode={editor.mode}
              initialKey={
                editor.key ? keyById.get(editor.key.id) || editor.key : null
              }
              focusModel={editor.focusModel}
              providers={providers}
              presetProvider={editor.presetProvider}
              presetBaseUrl={editor.presetBaseUrl}
              takenModels={rows.map((row) => ({
                provider: row.provider,
                model: row.model,
                keyId: row.keyId,
              }))}
              busy={busy}
              onClose={() => setEditor(null)}
              onSwitchToCreate={switchEditorToCreate}
              onSubmit={(values) => save(values, editor.key)}
            />
          )}
        </div>
      </div>

      {toast && (
        <div
          className={`v6-toast is-${toast.kind}`}
          role="status"
          aria-live="polite"
        >
          <span className="v6-toast-icon" aria-hidden="true">
            <Icon name={toast.kind === 'ok' ? 'i-check' : 'i-x'} />
          </span>
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

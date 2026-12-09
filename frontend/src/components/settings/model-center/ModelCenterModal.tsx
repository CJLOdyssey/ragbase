import { useEffect, useMemo, useState } from 'react';
import { Modal } from 'antd';
import type { KeyItem } from '@/data/keys';
import EditorDialog from './EditorDialog';
import { Icon } from './Icon';
import ModelsPane from './ModelsPane';
import UsagePane from './UsagePane';
import useModelCenter, { type ModelRow } from './useModelCenter';
import './model-center.css';
import UiButton from '@/ui/button';

type Tab = 'models' | 'usage';

interface EditorState {
  mode: 'create' | 'edit';
  key: KeyItem | null;
  focusModel: string | null;
  presetProvider?: string | null;
  presetBaseUrl?: string | null;
}

export default function ModelCenterModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('models');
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
    toast,
    refresh,
    save,
    removeModel,
    toggleEnabled,
    test,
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

  const modelNames = Array.from(
    new Set(rows.map((row) => row.model)),
  ).sort((a, b) => a.localeCompare(b));

  return (
    <Modal
      open
      onCancel={onClose}
      footer={null}
      closable={false}
      centered
      width={880}
      className="mc7-ant-modal"
      classNames={{ header: 'sr-only' }}
      title={<span id="mcTitle">模型中心</span>}
      styles={{
        container: {
          padding: 0,
          overflow: 'hidden',
          background: 'transparent',
          boxShadow: 'none',
        },
        body: {
          padding: 0,
          overflow: 'hidden',
        },
        mask: {
          background: 'var(--color-overlay)',
        },
      }}
      keyboard={!editor}
      mask={{ closable: !editor }}
    >
      <div className={`mc7-root ${light ? 'is-light' : ''}`}>
        <div className="mc-modal v6-modal">
          <div className="mc-header">
            <h2>模型中心</h2>
            <UiButton
              type="button"
              className="mc-close"
              aria-label="关闭"
              onClick={onClose}
            >
              <Icon name="i-x" className="i-14" />
            </UiButton>
          </div>

          <div className="v6-body">
            <div
              className="v7-tabs"
              role="tablist"
              aria-label="模型中心视图"
            >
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

            {tab === 'usage' && (
              <UsagePane keys={keys} models={modelNames} />
            )}

            {editor && (
              <EditorDialog
                mode={editor.mode}
                initialKey={editor.key}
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
    </Modal>
  );
}

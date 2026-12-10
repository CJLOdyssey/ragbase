import { Download, X } from '@/components/icons/modules';
import { AppSelect } from '../../common/app_select';
import { BrandMark, Icon } from './Icon';
import { MODEL_PURPOSES, normalizeProvider } from './meta';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import EditorDialogAdvancedSection from './EditorDialogAdvancedSection';
import type { RefObject } from 'react';
import type { EditorDialogViewProps } from './editor_dialog_view_types';

export default function EditorDialogView({
  view,
}: {
  view: EditorDialogViewProps;
}) {
  const {
    mode, busy, onClose, onSwitchToCreate,
    provider, setProvider, apiKey, setApiKey, baseUrl, setBaseUrl, setModels, selectedModel,
    setModelSuggestions, modelSelectOpen, setModelSelectOpen, fetchingModels, setFetchingModels, modelFetchError, setModelFetchError, type,
    scrollbar, showKey, setShowKey, providerOpen, setProviderOpen, providerQuery, setProviderQuery, formError, setFormError,
    test, setTest, providerRef, cardRef, formRef, railRef, keyRef, onBumpModelFetchSeq, selectedProvider,
    filteredProviders, providerGroups, savedKeyHint, savedKeyTail, savedKeyLabel,
    renaming, renameValue, renameNotice, renameDuplicate, renameBusy,
    setRenameValue, startRename, cancelRename, commitRename,
    selectedModels, modelOptions, loadModels, runTest, keyTest, runKeyTest, changeType,
    selectEditModel, submit, handleCardKeyDown, startThumbDrag, moveThumbDrag, endThumbDrag, jumpToTrackPoint,
  } = view;

  return (
    <div
      className="v6-dialog"
      id="subForm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef as RefObject<HTMLDivElement>}
        className="v6-dialog-card mc7-editor-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="formTitle"
        onKeyDown={handleCardKeyDown}
      >
        <div className="v6-dialog-head">
          <h3 className="v6-h3" id="formTitle">
            {mode === 'edit' ? '编辑模型' : '添加模型'}
          </h3>
          <UiButton
            type="button"
            className="v6-dialog-close"
            aria-label="关闭"
            onClick={onClose}
          >
            <Icon name="i-x" />
          </UiButton>
        </div>

        <div className="mc7-form-wrap">
        <form
          ref={formRef as RefObject<HTMLFormElement>}
          className="v6-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="v6-field">
            <div className="v6-label-row">
              <span className="v6-label">供应商</span>
            </div>
            <div className="v6-sel-wrap" ref={providerRef as RefObject<HTMLDivElement>}>
              <UiButton
                type="button"
                className="v6-sel"
                aria-haspopup="listbox"
                aria-expanded={providerOpen}
                onClick={() => {
                  setProviderOpen((current) => !current);
                  setProviderQuery('');
                }}
              >
                <BrandMark provider={provider} size={20} />
                <span className="v6-sel-v">{selectedProvider.label}</span>
                <Icon name="i-chev-down" className="i-12 v6-sel-ico" />
              </UiButton>
              {providerOpen && (
                <div className="v6-pop" role="listbox">
                  <div className="v6-pop-search">
                    <Icon name="i-search" className="i-13" />
                    <UiInput
                      type="text"
                      autoFocus
                      value={providerQuery}
                      onChange={(event) =>
                        setProviderQuery(event.target.value)
                      }
                      placeholder="搜索供应商"
                      aria-label="搜索供应商"
                    />
                  </div>
                  <div className="v6-pop-list">
                    {providerGroups.map((group) => (
                      <div key={group.name}>
                        <div className="v6-pgroup">{group.name}</div>
                        {group.options.map((option) => (
                          <UiButton
                            key={option.key}
                            type="button"
                            className={`v6-pitem ${normalizeProvider(provider) === option.key ? 'is-on' : ''}`}
                            role="option"
                            aria-selected={
                              normalizeProvider(provider) === option.key
                            }
                            onClick={() => {
                              const sameProvider =
                                normalizeProvider(option.key) ===
                                normalizeProvider(provider);
                              if (mode === 'edit') {
                                setProviderOpen(false);
                                if (!sameProvider) {
                                  onSwitchToCreate?.(
                                    option.key,
                                    option.base,
                                  );
                                }
                                return;
                              }
                              setProvider(option.key);
                              setBaseUrl(option.base);
                              setModels([]);
                              setModelSuggestions([]);
                              setModelSelectOpen(false);
                              setFetchingModels(false);
                              setModelFetchError('');
                              onBumpModelFetchSeq();
                              setTest({ status: 'idle', message: '' });
                              setProviderOpen(false);
                            }}
                          >
                            <BrandMark provider={option.key} size={18} />
                            <span className="v6-pitem-name">
                              {option.label}
                            </span>
                            {normalizeProvider(provider) === option.key && (
                              <Icon
                                name="i-check"
                                className="i-12 v6-pcheck"
                              />
                            )}
                          </UiButton>
                        ))}
                      </div>
                    ))}
                    {!filteredProviders.length && (
                      <p className="v6-pop-empty">没有匹配的供应商</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="v6-field">
            <div className="v6-label-row">
              <span className="v6-label">接口地址</span>
            </div>
            <UiInput
              className="v6-input"
              value={baseUrl}
              onChange={(event) => {
                setBaseUrl(event.target.value);
                setModelSuggestions([]);
                setModelSelectOpen(false);
                setFetchingModels(false);
                setModelFetchError('');
                onBumpModelFetchSeq();
                if (test.status !== 'idle') {
                  setTest({ status: 'idle', message: '' });
                }
              }}
              placeholder="https://api.example.com/v1"
              aria-label="接口地址"
              spellCheck={false}
            />
          </div>

          <div className="v6-field">
            <div className="v6-label-row">
              <span className="v6-label">API Key</span>
              {mode === 'edit' ? (
                <div className="v6-key-meta">
                  {renaming ? (
                    <UiInput
                      className="v6-input v6-key-rename-input"
                      type="text"
                      value={renameValue}
                      maxLength={64}
                      autoFocus
                      aria-label="密钥名称"
                      onChange={(event) => setRenameValue(event.target.value)}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          void commitRename();
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          cancelRename();
                        }
                      }}
                    />
                  ) : (
                    <span
                      className="v6-key-state"
                      aria-label={`密钥名称 ${savedKeyLabel}，${
                        savedKeyTail === '····'
                          ? '无尾号'
                          : `尾号 ${savedKeyTail}`
                      }，可重命名`}
                    >
                      {savedKeyHint}
                    </span>
                  )}
                  {renaming ? (
                    <>
                      <UiButton
                        type="button"
                        className="v6-rename-btn"
                        disabled={renameBusy}
                        onClick={() => void commitRename()}
                      >
                        保存
                      </UiButton>
                      <UiButton
                        type="button"
                        className="v6-rename-btn is-quiet"
                        onClick={cancelRename}
                      >
                        取消
                      </UiButton>
                    </>
                  ) : (
                    <>
                      <UiButton
                        type="button"
                        className="v6-rename-btn"
                        aria-label="重命名密钥"
                        onClick={startRename}
                      >
                        重命名
                      </UiButton>
                      <UiButton
                        type="button"
                        className="v6-rename-btn is-quiet"
                        aria-label="测试密钥"
                        disabled={keyTest.status === 'testing'}
                        title="不依赖模型，只验证这把密钥能否连通"
                        onClick={() => void runKeyTest()}
                      >
                        {keyTest.status === 'testing' ? '验证中…' : '测试密钥'}
                      </UiButton>
                    </>
                  )}
                </div>
              ) : null}
            </div>
            {mode === 'edit' && renaming && (renameNotice || renameDuplicate) ? (
              <p
                className={`v6-rename-hint ${
                  renameDuplicate && !renameNotice ? 'is-warn' : 'is-error'
                }`}
                aria-live="polite"
              >
                {renameNotice || '同供应商下已有同名密钥，建议换一个名称'}
              </p>
            ) : null}
            {keyTest.status !== 'idle' ? (
              <p
                className={`v6-keytest is-${keyTest.status}`}
                role="status"
                aria-live="polite"
              >
                {keyTest.status === 'testing' ? null : (
                  <Icon
                    name={keyTest.status === 'ok' ? 'i-check' : 'i-alert'}
                    className="i-12"
                  />
                )}
                {keyTest.message}
              </p>
            ) : null}
            <div className="v6-keyrow">
              <div className="v6-keywrap">
                <UiInput
                  ref={keyRef as RefObject<HTMLInputElement>}
                  className="v6-input v6-input-key"
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  aria-label="API Key"
                  onChange={(event) => {
                    setApiKey(event.target.value);
                    setModelSuggestions([]);
                    setModelSelectOpen(false);
                    setFetchingModels(false);
                    setModelFetchError('');
                    onBumpModelFetchSeq();
                    if (test.status !== 'idle') {
                      setTest({ status: 'idle', message: '' });
                    }
                  }}
                  placeholder="输入 API Key"
                  autoComplete="new-password"
                />
                <UiButton
                  type="button"
                  className="v6-eye"
                  aria-label={showKey ? '隐藏 Key' : '显示 Key'}
                  onClick={() => setShowKey((current) => !current)}
                >
                  <Icon name={showKey ? 'i-eye-off' : 'i-eye'} />
                </UiButton>
              </div>
              <UiButton
                type="button"
                className={`v6-btn v6-btn-test ${test.status === 'testing' ? 'is-busy' : ''}`}
                disabled={test.status === 'testing'}
                onClick={() => void runTest()}
              >
                <Icon name="i-link" className="i-13" />
                {test.status === 'testing' ? '测试中' : '测试连接'}
              </UiButton>
            </div>
            {test.status !== 'idle' && (
              <div className="v6-test" aria-live="polite">
                {test.status === 'testing' && (
                  <span className="v6-test-busy">{test.message}</span>
                )}
                {test.status === 'ok' && (
                  <span className="v6-test-ok">
                    <Icon name="i-check" className="i-12" />
                    {test.message}
                  </span>
                )}
                {test.status === 'fail' && (
                  <span className="v6-test-bad">
                    <Icon name="i-alert" className="i-12" />
                    {test.message}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="v6-field">
            <div className="v6-label-row">
              <span className="v6-label">模型名称</span>
              <UiButton
                type="button"
                className="mc7-fetch-models"
                onClick={() => void loadModels()}
                disabled={fetchingModels}
              >
                <Download size={12} strokeWidth={2} aria-hidden="true" />
                {fetchingModels ? '获取中…' : '获取模型列表'}
              </UiButton>
            </div>
            <AppSelect
              mode="multiple"
              value={selectedModels}
              onChange={(next: string[]) => {
                if (mode === 'edit') {
                  const nextModel =
                    [...next].reverse().find((model) => model !== selectedModel) ||
                    '';
                  if (nextModel) selectEditModel(nextModel);
                  setFormError('');
                  return;
                }
                setModels(next);
                setFormError('');
              }}
              options={modelOptions.map((model) => ({
                value: model,
                label: model,
              }))}
              placeholder="选择模型"
              aria-label="模型名称"
              className="mc7-model-select"
              classNames={{ popup: { root: 'mc7-model-pop' } }}
              open={modelSelectOpen}
              loading={fetchingModels}
              showSearch
              optionFilterProp="label"
              suffixIcon={<Icon name="i-chev-down" className="i-12" />}
              removeIcon={
                <span className="mc7-model-remove" title="移除模型">
                  <X size={12} strokeWidth={2} aria-hidden="true" />
                </span>
              }
              maxTagCount={3}
              maxTagPlaceholder={(omitted) => `+${omitted.length}`}
              onOpenChange={(open) => {
                setModelSelectOpen(open);
              }}
              notFoundContent={
                fetchingModels ? null : '暂无可选模型'
              }
            />
            {modelFetchError ? (
              <p className="mc7-model-fetch-error" role="alert">
                {modelFetchError}
              </p>
            ) : null}
          </div>

          <div className="v6-field">
            <div className="v6-label-row">
              <span className="v6-label">模型类型</span>
            </div>
            <div
              className="v7-seg is-sm is-5"
              role="group"
              aria-label="模型类型"
            >
              {MODEL_PURPOSES.map((item) => (
                <UiButton
                  key={item.value}
                  type="button"
                  className={`v7-seg-btn ${type === item.value ? 'is-on' : ''}`}
                  aria-pressed={type === item.value}
                  onClick={() => changeType(item.value)}
                >
                  {item.label}
                </UiButton>
              ))}
            </div>
          </div>

          <EditorDialogAdvancedSection view={view} />
          {formError && (
            <p className="mc7-form-error" role="alert">
              <Icon name="i-alert" className="i-12" />
              {formError}
            </p>
          )}
        </form>
          {scrollbar.visible ? (
            <div
              ref={railRef as RefObject<HTMLDivElement>}
              className="mc7-scroll-rail"
              aria-hidden="true"
              onPointerDown={jumpToTrackPoint}
            >
              <div
                className="mc7-scroll-thumb"
                style={{ top: `${scrollbar.top}px`, height: `${scrollbar.height}px` }}
                onPointerDown={startThumbDrag}
                onPointerMove={moveThumbDrag}
                onPointerUp={endThumbDrag}
                onPointerCancel={endThumbDrag}
              />
            </div>
          ) : null}
        </div>

        <div className="v6-foot">
          <div className="v6-foot-ops">
            <UiButton
              type="button"
              className="v6-btn v6-btn-ghost"
              onClick={onClose}
            >
              取消
            </UiButton>
            <UiButton
              type="button"
              className="v6-btn v6-btn-primary"
              disabled={busy}
              onClick={() => void submit()}
            >
              {busy ? '保存中…' : '保存'}
            </UiButton>
          </div>
        </div>
      </div>
    </div>
  );
}

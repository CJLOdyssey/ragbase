import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import UiField from '@/ui/field';
import UiInput from '@/ui/input';
import UiSwitch from '@/ui/switch';
import { Sparkles } from '@/components/icons/modules';
import ChunkConditionSelect from './chunk_condition_select';
import type { ImportWizardController } from './useImportWizard';
import type { WizardParserConfig } from './import_wizard_types';

/** 第 2 步：参数设置 —— 读写知识库级 parser_config（库内所有文件共享）。 */
export default function StepParseConfig({
  wizard,
}: {
  wizard: ImportWizardController;
}) {
  const { t } = useTranslation();
  const { config, setConfig, saveConfig, saveState } = wizard;
  const dirtyRef = useRef(false);

  const patch = (next: Partial<WizardParserConfig>) => {
    dirtyRef.current = true;
    setConfig((prev) => ({ ...prev, ...next }));
  };

  // 设置即保存：变更后防抖写库，本次导入始终用本地值，写库只影响下次默认值。
  useEffect(() => {
    if (!dirtyRef.current) return;
    const timer = setTimeout(() => void saveConfig(), 600);
    return () => clearTimeout(timer);
  }, [config, saveConfig]);

  const chunkNumber = (key: 'chunkSize' | 'overlap', min: number, max: number) => (
    <UiInput
      type="number"
      min={min}
      max={max}
      value={String(config[key])}
      data-testid={`wizard-${key}`}
      onChange={(event) => {
        const parsed = Number.parseInt(event.target.value, 10);
        if (Number.isNaN(parsed)) return;
        patch({ [key]: Math.min(max, Math.max(min, parsed)) });
      }}
      className="w-32 px-3 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
    />
  );

  return (
    <div className="flex flex-col gap-5" data-testid="wizard-config">
      <div className="flex items-center justify-between gap-3 text-xs text-[var(--color-text-muted)]">
        <span>
          {t('knowledgeItems.wizard.config.appliesToKb', {
            defaultValue: '设置应用于本知识库后续导入',
          })}
        </span>
        {saveState === 'saved' && (
          <span data-testid="wizard-config-save-state">
            {t('knowledgeItems.wizard.config.saved', { defaultValue: '已保存' })}
          </span>
        )}
        {saveState === 'unsaved' && (
          <button
            type="button"
            data-testid="wizard-config-save-retry"
            onClick={() => void saveConfig()}
            className="text-[var(--color-danger-strong)] hover:underline"
          >
            {t('knowledgeItems.wizard.config.unsaved', {
              defaultValue: '未保存，重试',
            })}
          </button>
        )}
      </div>
      {/* PDF 增强解析 */}
      <section className="flex items-start justify-between gap-4 rounded-lg border border-[var(--color-border)] px-4 py-3">
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--color-text-primary)]">
            <Sparkles size={14} aria-hidden="true" />
            {t('knowledgeItems.wizard.config.pdfEnhanced', {
              defaultValue: 'PDF 增强解析',
            })}
          </span>
          <span className="text-xs text-[var(--color-text-muted)]">
            {t('knowledgeItems.wizard.config.pdfEnhancedHint', {
              defaultValue:
                '对扫描件/图片版 PDF 走 OCR 解析，耗时更长但能保留完整正文',
            })}
          </span>
        </div>
        <UiSwitch
          checked={config.pdfEnhancedParsing}
          onCheckedChange={(checked) => patch({ pdfEnhancedParsing: checked })}
          aria-label={t('knowledgeItems.detail.pdfEnhanced', {
            defaultValue: 'PDF 增强解析',
          })}
          data-testid="wizard-pdfEnhanced"
        />
      </section>

      {/* 处理方式 */}
      <UiField
        label={t('knowledgeItems.wizard.config.processingMode', {
          defaultValue: '处理方式',
        })}
        help={t('knowledgeItems.wizard.config.processingModeHint', {
          defaultValue:
            '分块存储按段落切分；问答对提取会让模型把分块改写成 Q/A，检索更贴口语提问',
        })}
      >
        <div className="flex gap-2" role="radiogroup">
          {(
            [
              ['chunk', t('knowledgeItems.dataset.modeChunk', { defaultValue: '分块存储' })],
              ['qa', t('knowledgeItems.dataset.modeQa', { defaultValue: '问答对提取' })],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={config.processingMode === value}
              data-testid={`wizard-mode-${value}`}
              onClick={() => patch({ processingMode: value })}
              className={`h-9 rounded-lg border px-4 text-sm transition-colors ${
                config.processingMode === value
                  ? 'border-[var(--color-accent)] bg-[var(--color-surface-hover)] text-[var(--color-text-primary)] font-medium'
                  : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-hover)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </UiField>

      {/* 分块条件 */}
      <UiField
        label={t('knowledgeItems.wizard.config.chunkCondition', {
          defaultValue: '分块条件',
        })}
      >
        <div className="flex flex-wrap items-center gap-2">
          <ChunkConditionSelect
            value={config.chunkCondition}
            onChange={(next) => patch({ chunkCondition: next })}
            options={[
              {
                value: 'length',
                label: t('knowledgeItems.wizard.config.conditionLength', {
                  defaultValue: '原文长度大于阈值时分块',
                }),
              },
              {
                value: 'model_pct',
                label: t('knowledgeItems.wizard.config.conditionModelPct', {
                  defaultValue: '超过模型上下文 70% 时分块',
                }),
              },
              {
                value: 'force',
                label: t('knowledgeItems.wizard.config.conditionForce', {
                  defaultValue: '强制分块',
                }),
              },
            ]}
          />
          {config.chunkCondition === 'length' && (
            <UiInput
              type="number"
              min={1}
              max={100000}
              value={String(config.chunkLengthThreshold)}
              data-testid="wizard-chunkLengthThreshold"
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                if (Number.isNaN(parsed)) return;
                patch({
                  chunkLengthThreshold: Math.min(100000, Math.max(1, parsed)),
                });
              }}
              className="w-28 px-3 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
            />
          )}
        </div>
      </UiField>

      {/* 索引增强 */}
      <section className="flex flex-col gap-2">
        <span className="text-sm font-medium text-[var(--color-text-secondary)]">
          {t('knowledgeItems.wizard.config.indexBoost', {
            defaultValue: '索引增强',
          })}
        </span>
        {(
          [
            [
              'titleIndex',
              t('knowledgeItems.detail.titleIndex', { defaultValue: '将标题加入索引' }),
            ],
            [
              'autoSuppIndex',
              t('knowledgeItems.detail.autoSuppIndex', {
                defaultValue: '自动生成补充索引',
              }),
            ],
            [
              'imageIndex',
              t('knowledgeItems.detail.imageIndex', { defaultValue: '图片自动索引' }),
            ],
          ] as const
        ).map(([key, label]) => (
          <label
            key={key}
            className="flex items-center justify-between gap-4 rounded-lg border border-[var(--color-border)] px-4 py-2.5 cursor-pointer"
          >
            <span className="text-sm text-[var(--color-text-primary)]">
              {label}
            </span>
            <UiSwitch
              checked={config[key]}
              onCheckedChange={(checked) => patch({ [key]: checked })}
              aria-label={label}
              data-testid={`wizard-${key}`}
            />
          </label>
        ))}
      </section>

      {/* 分块处理参数 */}
      <section className="flex flex-col gap-3 rounded-lg border border-[var(--color-border)] px-4 py-3">
        <span className="text-sm font-medium text-[var(--color-text-secondary)]">
          {t('knowledgeItems.wizard.config.chunkParams', {
            defaultValue: '分块处理参数',
          })}
        </span>
        <div className="flex gap-2" role="radiogroup">
          {(
            [
              ['default', t('knowledgeItems.wizard.config.paramDefault', { defaultValue: '默认' })],
              ['custom', t('knowledgeItems.wizard.config.paramCustom', { defaultValue: '自定义' })],
            ] as const
          ).map(([value, label]) => {
            const isCustom = config.chunkSize !== 512 || config.overlap !== 64;
            const active = value === 'custom' ? isCustom : !isCustom;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() =>
                  patch(
                    value === 'default'
                      ? { chunkSize: 512, overlap: 64 }
                      : { chunkSize: config.chunkSize, overlap: config.overlap },
                  )
                }
                className={`h-8 rounded-md border px-3 text-sm transition-colors ${
                  active
                    ? 'border-[var(--color-accent)] text-[var(--color-text-primary)] font-medium'
                    : 'border-[var(--color-border)] text-[var(--color-text-secondary)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-6">
          <UiField
            label={t('knowledgeItems.detail.chunkSizeLabel', {
              defaultValue: '分块大小',
            })}
            help={t('knowledgeItems.wizard.config.chunkSizeHint', {
              defaultValue: '50 – 2000，中文按字符计',
            })}
          >
            {chunkNumber('chunkSize', 50, 2000)}
          </UiField>
          <UiField
            label={t('knowledgeItems.detail.indexSize', {
              defaultValue: '索引大小',
            })}
            help={t('knowledgeItems.wizard.config.overlapHint', {
              defaultValue: '0 – 500，相邻分块的重叠量',
            })}
          >
            {chunkNumber('overlap', 0, 500)}
          </UiField>
        </div>
      </section>
    </div>
  );
}

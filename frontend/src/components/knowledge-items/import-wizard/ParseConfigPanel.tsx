import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown } from '@/components/icons/modules';
import UiCheckbox from '@/ui/checkbox';
import UiField from '@/ui/field';
import UiInput from '@/ui/input';
import type { WizardParserConfig } from './import_wizard_types';

type ChunkCondition = NonNullable<WizardParserConfig['chunkCondition']>;

const DEFAULT_CHUNK_SIZE = 512;
const DEFAULT_OVERLAP = 64;
const CHUNK_SIZE_RANGE = { min: 50, max: 2000 } as const;
const OVERLAP_RANGE = { min: 0, max: 500 } as const;
const THRESHOLD_RANGE = { min: 1, max: 100000 } as const;

const CONDITION_VALUES: ChunkCondition[] = ['length', 'model_pct', 'force'];

export interface ParseConfigPanelProps {
  config: WizardParserConfig;
  onChange: (patch: Partial<WizardParserConfig>) => void;
  /** 测试 id 前缀：向导用 wizard，详情页调整训练参数用 reindex。 */
  testIdPrefix?: 'wizard' | 'reindex';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 解析参数面板 —— 导入向导「参数设置」与详情页「调整训练参数」共用的单一表单。
 *
 * 只渲染后端索引计划（rag_index_config）真正支持的字段：PDF 增强解析、
 * 处理方式、分块条件与阈值、索引增强、分块处理参数（分块大小 / 重叠）。
 * 两处入口共用本组件，保证新建导入与重建索引看到的参数项、范围与文案一致。
 */
export default function ParseConfigPanel({
  config,
  onChange,
  testIdPrefix = 'wizard',
}: ParseConfigPanelProps) {
  const { t } = useTranslation();
  const [parseOpen, setParseOpen] = useState(true);
  // 用户显式点了「自定义」：即使当前数值恰好等于默认值，也保持展开输入框。
  const [customOpen, setCustomOpen] = useState(false);
  const tid = (suffix: string) => `${testIdPrefix}-${suffix}`;

  const isCustomChunk =
    customOpen ||
    config.chunkSize !== DEFAULT_CHUNK_SIZE ||
    config.overlap !== DEFAULT_OVERLAP;

  const optionClass = (active: boolean) =>
    `flex items-center gap-2 rounded-lg border px-3.5 py-3 text-left text-sm transition-colors cursor-pointer ${
      active
        ? 'border-[var(--color-accent)] bg-[var(--color-accent-tint)] text-[var(--color-text-primary)] font-medium'
        : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:border-[var(--color-border-strong)]'
    }`;

  const numberInput = (
    key: 'chunkSize' | 'overlap' | 'chunkLengthThreshold',
    range: { min: number; max: number },
    label: string,
  ) => (
    <UiInput
      type="number"
      min={range.min}
      max={range.max}
      aria-label={label}
      value={String(config[key])}
      data-testid={tid(key)}
      onChange={(event) => {
        const parsed = Number.parseInt(event.target.value, 10);
        if (Number.isNaN(parsed)) return;
        onChange({ [key]: clamp(parsed, range.min, range.max) });
      }}
      className="w-40 px-3 py-2 rounded-md text-sm bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
    />
  );

  return (
    <div className="flex flex-col gap-5">
      {/* 文件解析设置（可折叠） */}
      <section className="rounded-lg border border-[var(--color-border)]">
        <button
          type="button"
          className="flex w-full items-center gap-2 px-4 py-3.5 bg-transparent border-none cursor-pointer text-left"
          aria-expanded={parseOpen}
          onClick={() => setParseOpen((prev) => !prev)}
        >
          <span
            aria-hidden="true"
            className="h-3.5 w-[3px] rounded-sm bg-[var(--color-accent)]"
          />
          <span className="text-sm font-semibold text-[var(--color-text-primary)]">
            {t('knowledgeItems.wizard.config.parseSection', {
              defaultValue: '文件解析设置',
            })}
          </span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={`ml-auto text-[var(--color-text-muted)] transition-transform ${
              parseOpen ? '' : 'rotate-180'
            }`}
          />
        </button>
        {parseOpen && (
          <div className="px-4 pb-4">
            <label className="flex items-center gap-2.5 rounded-lg border border-[var(--color-border)] px-3.5 py-3 cursor-pointer">
              <UiCheckbox
                checked={config.pdfEnhancedParsing}
                data-testid={tid('pdfEnhanced')}
                onChange={(event) =>
                  onChange({ pdfEnhancedParsing: event.target.checked })
                }
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm text-[var(--color-text-primary)]">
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
              </span>
            </label>
          </div>
        )}
      </section>

      {/* 处理方式 */}
      <section className="flex flex-col gap-2.5">
        <span className="text-sm font-semibold text-[var(--color-text-primary)]">
          {t('knowledgeItems.wizard.config.processingMode', {
            defaultValue: '处理方式',
          })}
        </span>
        <div className="grid grid-cols-2 gap-3" role="radiogroup">
          {(
            [
              [
                'chunk',
                t('knowledgeItems.dataset.modeChunk', { defaultValue: '分块存储' }),
                t('knowledgeItems.wizard.config.modeChunkHint', {
                  defaultValue: '按原文切分为分块后向量化，适合大多数文档',
                }),
              ],
              [
                'qa',
                t('knowledgeItems.dataset.modeQa', { defaultValue: '问答对提取' }),
                t('knowledgeItems.wizard.config.modeQaHint', {
                  defaultValue: '由模型把分块改写为问答对，更适合口语化提问',
                }),
              ],
            ] as const
          ).map(([value, label, hint]) => {
            const active = config.processingMode === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={tid(`mode-${value}`)}
                onClick={() => onChange({ processingMode: value })}
                className={`flex flex-col gap-1 rounded-lg border px-3.5 py-3 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent-tint)]'
                    : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]'
                }`}
              >
                <span className="text-sm font-medium text-[var(--color-text-primary)]">
                  {label}
                </span>
                <span className="text-xs text-[var(--color-text-muted)]">
                  {hint}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 分块条件 */}
      <section className="flex flex-col gap-2.5">
        <span className="text-sm font-semibold text-[var(--color-text-primary)]">
          {t('knowledgeItems.wizard.config.chunkCondition', {
            defaultValue: '分块条件',
          })}
        </span>
        <div className="grid grid-cols-3 gap-3" role="radiogroup">
          {CONDITION_VALUES.map((value) => {
            const active = config.chunkCondition === value;
            const label =
              value === 'length'
                ? t('knowledgeItems.wizard.config.conditionLength', {
                    defaultValue: '原文长度大于阈值时分块',
                  })
                : value === 'model_pct'
                  ? t('knowledgeItems.wizard.config.conditionModelPct', {
                      defaultValue: '超过模型上下文 70% 时分块',
                    })
                  : t('knowledgeItems.wizard.config.conditionForce', {
                      defaultValue: '强制分块',
                    });
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={tid(`chunkCondition-${value}`)}
                onClick={() => onChange({ chunkCondition: value })}
                className={optionClass(active)}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    active
                      ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-text-on-accent)]'
                      : 'border-[var(--color-border-strong)]'
                  }`}
                >
                  {active && <Check size={10} strokeWidth={3} />}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>
        {config.chunkCondition === 'length' && (
          <div className="pt-1">
            {numberInput(
              'chunkLengthThreshold',
              THRESHOLD_RANGE,
              t('knowledgeItems.wizard.config.chunkCondition', {
                defaultValue: '分块条件',
              }),
            )}
          </div>
        )}
      </section>

      {/* 索引增强 */}
      <section className="flex flex-col gap-2.5">
        <span className="text-sm font-semibold text-[var(--color-text-primary)]">
          {t('knowledgeItems.wizard.config.indexBoost', {
            defaultValue: '索引增强',
          })}
        </span>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3">
          {(
            [
              [
                'titleIndex',
                t('knowledgeItems.detail.titleIndex', { defaultValue: '将标题加入索引' }),
              ],
              [
                'imageIndex',
                t('knowledgeItems.detail.imageIndex', { defaultValue: '图片自动索引' }),
              ],
              [
                'autoSuppIndex',
                t('knowledgeItems.detail.autoSuppIndex', {
                  defaultValue: '自动生成补充索引',
                }),
              ],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 cursor-pointer">
              <UiCheckbox
                checked={Boolean(config[key])}
                aria-label={label}
                data-testid={tid(key)}
                onChange={(event) => onChange({ [key]: event.target.checked })}
              />
              <span className="text-sm text-[var(--color-text-primary)]">{label}</span>
            </label>
          ))}
        </div>
      </section>

      {/* 分块处理参数 */}
      <section className="flex flex-col gap-2.5">
        <span className="text-sm font-semibold text-[var(--color-text-primary)]">
          {t('knowledgeItems.wizard.config.chunkParams', {
            defaultValue: '分块处理参数',
          })}
        </span>
        <div className="flex flex-col gap-3" role="radiogroup">
          <button
            type="button"
            role="radio"
            aria-checked={!isCustomChunk}
            data-testid={tid('param-default')}
            onClick={() => {
              setCustomOpen(false);
              onChange({ chunkSize: DEFAULT_CHUNK_SIZE, overlap: DEFAULT_OVERLAP });
            }}
            className={`flex flex-col gap-1 rounded-lg border px-3.5 py-3 text-left cursor-pointer transition-colors ${
              !isCustomChunk
                ? 'border-[var(--color-accent)] bg-[var(--color-accent-tint)]'
                : 'border-[var(--color-border)] hover:border-[var(--color-border-strong)]'
            }`}
          >
            <span className="text-sm font-medium text-[var(--color-text-primary)]">
              {t('knowledgeItems.wizard.config.paramDefault', { defaultValue: '默认' })}
            </span>
            <span className="text-xs text-[var(--color-text-muted)]">
              {t('knowledgeItems.wizard.config.paramDefaultDesc', {
                size: DEFAULT_CHUNK_SIZE,
                overlap: DEFAULT_OVERLAP,
                defaultValue: '分块大小 {{size}}，重叠 {{overlap}}（推荐）',
              })}
            </span>
          </button>

          <div
            className={`rounded-lg border ${
              isCustomChunk
                ? 'border-[var(--color-accent)] bg-[var(--color-accent-tint)]'
                : 'border-[var(--color-border)]'
            }`}
          >
            <button
              type="button"
              role="radio"
              aria-checked={isCustomChunk}
              data-testid={tid('param-custom')}
              onClick={() => setCustomOpen(true)}
              className="flex w-full flex-col gap-1 bg-transparent border-none px-3.5 py-3 text-left cursor-pointer"
            >
              <span className="text-sm font-medium text-[var(--color-text-primary)]">
                {t('knowledgeItems.wizard.config.paramCustom', { defaultValue: '自定义' })}
              </span>
              {!isCustomChunk && (
                <span className="text-xs text-[var(--color-text-muted)]">
                  {t('knowledgeItems.wizard.config.paramCustomDesc', {
                    defaultValue: '自行设置分块大小与重叠字符数',
                  })}
                </span>
              )}
            </button>
            {isCustomChunk && (
              <div className="flex flex-wrap gap-6 px-3.5 pb-4 pt-1">
                <UiField
                  label={t('knowledgeItems.detail.chunkSizeLabel', {
                    defaultValue: '分块大小',
                  })}
                  help={t('knowledgeItems.wizard.config.chunkSizeHint', {
                    defaultValue: '50 – 2000，中文按字符计',
                  })}
                >
                  {numberInput(
                    'chunkSize',
                    CHUNK_SIZE_RANGE,
                    t('knowledgeItems.detail.chunkSizeLabel', {
                      defaultValue: '分块大小',
                    }),
                  )}
                </UiField>
                <UiField
                  label={t('knowledgeItems.wizard.config.overlap', {
                    defaultValue: '重叠字符数',
                  })}
                  help={t('knowledgeItems.wizard.config.overlapHint', {
                    defaultValue: '0 – 500，相邻分块的重叠字符数',
                  })}
                >
                  {numberInput(
                    'overlap',
                    OVERLAP_RANGE,
                    t('knowledgeItems.wizard.config.overlap', {
                      defaultValue: '重叠字符数',
                    }),
                  )}
                </UiField>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
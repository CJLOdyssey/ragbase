import { useState, type ReactNode } from 'react';
import { ChevronDown, Sparkles } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import UiCheckbox from '@/ui/checkbox';
import UiInput from '@/ui/input';
import { DEFAULT_QA_PROMPT, type WizardParserConfig } from './import_wizard_types';

export interface ParseConfigPanelProps {
  config: WizardParserConfig;
  onChange: (patch: Partial<WizardParserConfig>) => void;
  testIdPrefix?: 'wizard' | 'reindex';
}

const CONDITION_LABEL: Record<string, string> = {
  length: '原文长度大于',
  model_pct: '超过模型上下文 70%',
  force: '强制分块',
};
const PARA_MODEL_OPTIONS: [WizardParserConfig['paragraphDetect'], string, string][] = [
  ['auto', '自动', '当文本内容不含 Markdown 标题时，启用模型识别。'],
  ['off', '禁用', '强制禁用模型自动识别段落'],
  ['force', '强制处理', '强制使用模型自动识别段落，并忽略原文本的段落（如有）'],
];
const DELIM_PRESETS: [WizardParserConfig['delimiterPreset'], string][] = [
  ['none', '不设置'],
  ['br1', '1 个换行符'],
  ['br2', '2 个换行符'],
  ['period', '句号'],
  ['excl', '感叹号'],
  ['quest', '问号'],
  ['semi', '分号'],
  ['ellipsis', '……'],
  ['custom', '自定义'],
];
const INDEX_SIZES = [64, 128, 256, 512, 768, 1024, 1536, 2048, 3072, 4096];
const INPUT_CLS =
  'h-9 w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3 text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]';

function Tip({ text }: { text: string }) {
  return (
    <span
      title={text}
      aria-label={text}
      className="inline-flex h-3.5 w-3.5 shrink-0 cursor-help items-center justify-center rounded-full border border-[var(--color-border-strong)] text-[10px] leading-none text-[var(--color-text-muted)]"
    >
      ?
    </span>
  );
}

interface SelectProps {
  value: string;
  label: string;
  options: { value: string; label: string; desc?: string }[];
  onSelect: (value: string) => void;
  testId?: string;
}

function Select({ value, label, options, onSelect, testId }: SelectProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative" data-testid={testId}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-full items-center gap-2 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3 text-left text-sm text-[var(--color-text-primary)] cursor-pointer"
      >
        <span className="flex-1 truncate">{label}</span>
        <ChevronDown size={13} className="shrink-0 text-[var(--color-text-muted)]" />
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-72 overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-raised)] p-1 shadow-lg"
        >
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={opt.value === value}
              onClick={() => {
                onSelect(opt.value);
                setOpen(false);
              }}
              className="flex w-full flex-col gap-0.5 rounded-md border-none bg-transparent px-2.5 py-2 text-left cursor-pointer hover:bg-[var(--color-surface-hover)]"
            >
              <span className="text-sm text-[var(--color-text-primary)]">{opt.label}</span>
              {opt.desc && (
                <span className="text-xs text-[var(--color-text-muted)]">{opt.desc}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function NumberField({
  value,
  min,
  max,
  label,
  tip,
  testId,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  label: string;
  tip?: string;
  testId: string;
  onCommit: (next: number) => void;
}) {
  const [error, setError] = useState('');
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)]">
        <span>{label}</span>
        {tip && <Tip text={tip} />}
      </span>
      <UiInput
        type="number"
        min={min}
        max={max}
        value={String(value)}
        aria-label={label}
        data-testid={testId}
        invalid={Boolean(error)}
        onChange={(event) => {
          const raw = event.target.value.trim();
          if (raw === '') return;
          const parsed = Number(raw);
          if (Number.isNaN(parsed)) {
            setError(`${label}必须为数字`);
            return;
          }
          if (parsed < min || parsed > max) {
            setError(`${label}需在 ${min} ~ ${max} 之间`);
            return;
          }
          setError('');
          onCommit(parsed);
        }}
        className={INPUT_CLS}
      />
      {error && <p className="m-0 text-xs text-[var(--color-danger-strong)]">{error}</p>}
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="border-b border-[var(--color-border)] last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 bg-transparent border-none px-0 py-4 text-left cursor-pointer"
      >
        <span aria-hidden="true" className="h-3.5 w-[3px] rounded-sm bg-[var(--color-accent)]" />
        <span className="text-sm font-semibold text-[var(--color-text-primary)]">{title}</span>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={`ml-auto text-[var(--color-text-muted)] transition-transform ${open ? '' : 'rotate-180'}`}
        />
      </button>
      {open && <div className="pb-5">{children}</div>}
    </section>
  );
}

/** 解析参数面板 —— 导入向导「参数设置」与详情页「调整训练参数」共用，字段对齐后端 IndexPlan。 */
export default function ParseConfigPanel({
  config,
  onChange,
  testIdPrefix = 'wizard',
}: ParseConfigPanelProps) {
  const tid = (suffix: string) => `${testIdPrefix}-${suffix}`;
  const [promptOpen, setPromptOpen] = useState(false);
  const [promptDraft, setPromptDraft] = useState('');
  const isChunk = config.processingMode === 'chunk';
  const isCustom = config.paramMode === 'custom';
  const condition = config.chunkCondition ?? 'length';

  const modeCls = (active: boolean) =>
    `flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-left text-sm cursor-pointer transition-colors ${
      active
        ? 'border-[var(--color-accent)] bg-[var(--color-accent-tint)] text-[var(--color-text-primary)]'
        : 'border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text-primary)]'
    }`;

  return (
    <div className="flex flex-col">
      <Block title="文件解析设置">
        <label className="flex items-center gap-2.5 rounded-lg border border-[var(--color-border-strong)] px-3.5 py-3 cursor-pointer">
          <UiCheckbox
            checked={config.pdfEnhancedParsing}
            data-testid={tid('pdfEnhanced')}
            onChange={(event) => onChange({ pdfEnhancedParsing: event.target.checked })}
          />
          <span className="flex items-center gap-1.5 text-sm text-[var(--color-text-primary)]">
            PDF 增强解析
            <Tip text="调用 PDF 识别模型解析文档，转为 Markdown 并保留文档内图片；支持扫描件识别，耗时更长。" />
          </span>
          <span className="ml-auto text-xs text-[var(--color-text-muted)]">1 积分/页</span>
        </label>
      </Block>

      <Block title="数据处理方式设置">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-sm text-[var(--color-text-secondary)]">处理方式</span>
            <div className="grid grid-cols-2 gap-5" role="radiogroup" aria-label="处理方式">
              {(
                [
                  ['chunk', '分块存储', '将文本按规则分块，转为可供语义检索的格式；适合大多数文档场景，不额外调用模型，处理成本低。'],
                  ['qa', '问答对提取', '通过文本理解模型将文件内容改写为问答对；检索精度更高，但会丢失部分原文细节。'],
                ] as const
              ).map(([value, label, tip]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={config.processingMode === value}
                  data-testid={tid(`mode-${value}`)}
                  onClick={() => onChange({ processingMode: value })}
                  className={modeCls(config.processingMode === value)}
                >
                  <span
                    aria-hidden="true"
                    className={`h-4 w-4 shrink-0 rounded-full border ${
                      config.processingMode === value
                        ? 'border-[4.5px] border-[var(--color-accent)]'
                        : 'border-[var(--color-border-strong)]'
                    }`}
                  />
                  <span className="flex items-center gap-1.5">
                    {label}
                    <Tip text={tip} />
                  </span>
                </button>
              ))}
            </div>
          </div>

          {isChunk && (
            <div className="flex flex-col gap-2">
              <span className="flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)]">
                分块条件
                <Tip text="满足该条件才触发分块；不满足时不做切分，整篇原文直接保存为一个分块。" />
              </span>
              <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-4">
                <Select
                  value={condition}
                  label={CONDITION_LABEL[condition] ?? CONDITION_LABEL.length}
                  testId={tid('chunkCondition')}
                  options={(['length', 'model_pct', 'force'] as const).map((value) => ({
                    value,
                    label: CONDITION_LABEL[value],
                  }))}
                  onSelect={(value) =>
                    onChange({ chunkCondition: value as WizardParserConfig['chunkCondition'] })
                  }
                />
                {condition === 'length' && (
                  <NumberField
                    value={config.chunkLengthThreshold}
                    min={1}
                    max={100000}
                    label="分块条件数值"
                    testId={tid('chunkLengthThreshold')}
                    onCommit={(next) => onChange({ chunkLengthThreshold: next })}
                  />
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <span className="text-sm text-[var(--color-text-secondary)]">索引增强</span>
            <div className="grid grid-cols-2 gap-x-6 gap-y-3">
              {(
                [
                  ['titleIndex', '将标题加入索引', '自动为索引补充所在标题名，帮助模型理解分块所处的上下文层级。'],
                  ['autoSuppIndex', '自动生成补充索引', '通过文本理解模型额外生成补充索引，丰富语义表达，提高检索精度。'],
                  ['imageIndex', '图片自动索引', '通过图片理解模型标注文档内图片内容，并生成对应图片索引。'],
                ] as const
              )
                .filter(([key]) => isChunk || key === 'titleIndex')
                .map(([key, label, tip]) => (
                  <label key={key} className="flex items-center gap-2 cursor-pointer">
                    <UiCheckbox
                      checked={Boolean(config[key])}
                      aria-label={label}
                      data-testid={tid(key)}
                      onChange={(event) => onChange({ [key]: event.target.checked })}
                    />
                    <span className="flex items-center gap-1.5 text-sm text-[var(--color-text-primary)]">
                      {label}
                      <Tip text={tip} />
                    </span>
                  </label>
                ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm text-[var(--color-text-secondary)]">分块处理参数</span>
            <div className="flex flex-col gap-3" role="radiogroup" aria-label="分块处理参数">
              <button
                type="button"
                role="radio"
                aria-checked={!isCustom}
                data-testid={tid('param-default')}
                onClick={() => onChange({ paramMode: 'default' })}
                className={`flex flex-col gap-0.5 rounded-lg border bg-[var(--color-surface)] px-3.5 py-3 text-left cursor-pointer ${
                  !isCustom
                    ? 'border-[var(--color-accent)] ring-1 ring-inset ring-[var(--color-accent)]'
                    : 'border-[var(--color-border-strong)]'
                }`}
              >
                <span className="text-sm font-medium text-[var(--color-text-primary)]">默认</span>
                <span className="text-xs text-[var(--color-text-muted)]">
                  使用系统默认的参数和规则
                </span>
              </button>

              <div
                className={`rounded-lg border bg-[var(--color-surface)] ${
                  isCustom
                    ? 'border-[var(--color-accent)] ring-1 ring-inset ring-[var(--color-accent)]'
                    : 'border-[var(--color-border-strong)]'
                }`}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={isCustom}
                  data-testid={tid('param-custom')}
                  onClick={() => onChange({ paramMode: 'custom' })}
                  className="flex w-full flex-col gap-0.5 bg-transparent border-none px-3.5 py-3 text-left cursor-pointer"
                >
                  <span className="text-sm font-medium text-[var(--color-text-primary)]">自定义</span>
                  <span className="text-xs text-[var(--color-text-muted)]">
                    自定义设置数据处理规则
                  </span>
                </button>
                {isCustom && (
                  <div className="flex flex-col gap-5 px-3.5 pb-4 pt-1">
                    <div className="flex flex-wrap items-center gap-6" role="radiogroup" aria-label="分块模式">
                      {(
                        [
                          ['paragraph', '按段落分块', '优先按 Markdown 标题段落进行分块，如果分块过长，再按长度进行二次分块。'],
                          ['length', '按长度分块', ''],
                          ['delimiter', '按指定分割符分块', '允许你根据自定义的分隔符进行分块。通常用于已处理好的数据，使用特定的分隔符来精确分块。可以使用 | 符号表示多个分隔符。'],
                        ] as const
                      ).map(([value, label, tip]) => (
                        <label key={value} className="flex items-center gap-1.5 text-sm text-[var(--color-text-primary)] cursor-pointer">
                          <input
                            type="radio"
                            name={`${testIdPrefix}-cmode`}
                            className="m-0"
                            checked={config.chunkMode === value}
                            data-testid={tid(`chunkMode-${value}`)}
                            onChange={() => onChange({ chunkMode: value })}
                          />
                          <span>{label}</span>
                          {tip && <Tip text={tip} />}
                        </label>
                      ))}
                    </div>

                    {config.chunkMode === 'paragraph' && (
                      <div className="flex flex-col gap-4">
                        <div className="flex flex-col gap-2">
                          <span className="text-sm text-[var(--color-text-secondary)]">模型识别段落</span>
                          <Select
                            value={config.paragraphDetect}
                            label={PARA_MODEL_OPTIONS.find(([v]) => v === config.paragraphDetect)?.[1] ?? '禁用'}
                            testId={tid('paragraphDetect')}
                            options={PARA_MODEL_OPTIONS.map(([value, label, desc]) => ({ value, label, desc }))}
                            onSelect={(value) =>
                              onChange({ paragraphDetect: value as WizardParserConfig['paragraphDetect'] })
                            }
                          />
                        </div>
                        <NumberField
                          value={config.maxParagraphDepth}
                          min={1}
                          max={9}
                          label="最大段落深度"
                          testId={tid('maxParagraphDepth')}
                          onCommit={(next) => onChange({ maxParagraphDepth: next })}
                        />
                        <NumberField
                          value={config.maxChunkSize}
                          min={1000}
                          max={1000000}
                          label="最大分块大小"
                          tip="范围：1000~1000000"
                          testId={tid('maxChunkSize')}
                          onCommit={(next) => onChange({ maxChunkSize: next })}
                        />
                      </div>
                    )}

                    {config.chunkMode === 'length' && (
                      <NumberField
                        value={config.maxChunkSize}
                        min={1000}
                        max={1000000}
                        label="分块大小"
                        tip="范围：1000~1000000"
                        testId={tid('maxChunkSize')}
                        onCommit={(next) => onChange({ maxChunkSize: next })}
                      />
                    )}

                    {config.chunkMode === 'delimiter' && (
                      <div className="flex flex-col gap-2">
                        <span className="text-sm text-[var(--color-text-secondary)]">分隔符</span>
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
                          <Select
                            value={config.delimiterPreset}
                            label={DELIM_PRESETS.find(([v]) => v === config.delimiterPreset)?.[1] ?? '不设置'}
                            testId={tid('delimiterPreset')}
                            options={DELIM_PRESETS.map(([value, label]) => ({ value, label }))}
                            onSelect={(value) =>
                              onChange({ delimiterPreset: value as WizardParserConfig['delimiterPreset'] })
                            }
                          />
                          {config.delimiterPreset === 'custom' && (
                            <UiInput
                              type="text"
                              placeholder="请输入分隔符，多个用 | 连接"
                              aria-label="自定义分隔符"
                              data-testid={tid('delimiterCustom')}
                              value={config.delimiterCustom}
                              onChange={(event) => onChange({ delimiterCustom: event.target.value })}
                              className={INPUT_CLS}
                            />
                          )}
                        </div>
                      </div>
                    )}

                    {!isChunk && (
                      <div className="flex flex-col gap-2">
                        <span className="flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)]">
                          QA 拆分引导词
                          <Tip text="用于指导模型按指定格式拆分问答内容；点击文本框可编辑完整提示词。" />
                        </span>
                        <div
                          role="button"
                          tabIndex={0}
                          aria-label="编辑 QA 拆分引导词"
                          data-testid={tid('qaPromptBox')}
                          onClick={() => {
                            setPromptDraft(config.qaPrompt || DEFAULT_QA_PROMPT);
                            setPromptOpen(true);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setPromptDraft(config.qaPrompt || DEFAULT_QA_PROMPT);
                              setPromptOpen(true);
                            }
                          }}
                          className="h-[152px] cursor-pointer overflow-auto whitespace-pre-wrap break-words rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-xs leading-relaxed text-[var(--color-text-secondary)] [scrollbar-width:none]"
                        >
                          {config.qaPrompt || DEFAULT_QA_PROMPT}
                        </div>
                      </div>
                    )}

                    {isChunk && (
                      <div className="flex flex-col gap-2">
                        <span className="flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)]">
                          索引大小
                          <Tip text="向量化时内容的长度，系统会自动按该大小对分块进行进一步的分割。范围：64~616000" />
                        </span>
                        <Select
                          value={String(config.indexSize)}
                          label={String(config.indexSize)}
                          testId={tid('indexSize')}
                          options={INDEX_SIZES.map((size) => ({ value: String(size), label: String(size) }))}
                          onSelect={(value) => onChange({ indexSize: Number(value) })}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </Block>

      {promptOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-6">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="自定义提示词"
            className="flex max-h-[88vh] w-full max-w-[720px] flex-col overflow-hidden rounded-xl bg-[var(--color-surface-raised)] shadow-2xl"
          >
            <div className="flex items-center gap-2 border-b border-[var(--color-border)] px-5 py-4">
              <Sparkles size={16} className="text-[var(--color-accent)]" aria-hidden="true" />
              <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                自定义提示词
              </span>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setPromptOpen(false)}
                className="ml-auto cursor-pointer border-none bg-transparent px-1 text-lg leading-none text-[var(--color-text-muted)]"
              >
                ✕
              </button>
            </div>
            <div className="overflow-auto px-5 py-4">
              <textarea
                aria-label="提示词内容"
                data-testid={tid('promptText')}
                value={promptDraft}
                onChange={(event) => setPromptDraft(event.target.value)}
                className="min-h-[52vh] w-full resize-y rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-3 text-[13px] leading-relaxed text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
              />
            </div>
            <div className="flex justify-end border-t border-[var(--color-border)] px-5 py-3">
              <UiButton
                type="button"
                variant="primary"
                data-testid={tid('promptOk')}
                onClick={() => {
                  onChange({ qaPrompt: promptDraft.trim() || DEFAULT_QA_PROMPT });
                  setPromptOpen(false);
                }}
              >
                确认
              </UiButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
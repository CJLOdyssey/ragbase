import { useEffect, useMemo, useState } from 'react';
import { HelpCircle } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import MobileModal from '../../shared/MobileModal';
import type { RetrievalMethod } from '@/data/rag_test';
import {
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
  MAX_SEARCH_TOP_K,
  MIN_SEARCH_LIMIT,
  MIN_SEARCH_TOP_K,
  type KbSearchConfig,
} from './kbDetailTypes';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';

interface KbSearchConfigModalProps {
  open: boolean;
  kbName: string;
  config: KbSearchConfig;
  onClose: () => void;
  onApply: (config: KbSearchConfig) => void;
}

type ConfigTab = 'mode' | 'filter' | 'optimize';

interface ModeOption {
  key: RetrievalMethod;
  title: string;
  desc: string;
}

/** 与 FastGPT 参考稿一致：560px 三 Tab，底部「关闭 / 完成」。 */
export default function KbSearchConfigModal({
  open,
  kbName,
  config,
  onClose,
  onApply,
}: KbSearchConfigModalProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<ConfigTab>('mode');
  const [method, setMethod] = useState<RetrievalMethod>(config.method);
  const [topK, setTopK] = useState(config.topK);
  const [rerank, setRerank] = useState(config.rerank);
  const [limit, setLimit] = useState(config.limit);
  const [threshold, setThreshold] = useState(config.threshold);
  // 当前检索测试接口不接收对话历史，问题优化不会生效；固定关闭避免误导。
  const rewrite = false;
  const [tagText, setTagText] = useState(config.tags.join(', '));

  useEffect(() => {
    if (!open) return;
    setTab('mode');
    setMethod(config.method);
    setTopK(config.topK);
    setRerank(config.rerank);
    setLimit(config.limit);
    setThreshold(config.threshold);
    setTagText(config.tags.join(', '));
  }, [open, config]);

  const tags = useMemo(
    () =>
      tagText
        .split(/[,，]/)
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 20),
    [tagText],
  );

  const modes: ModeOption[] = [
    {
      key: 'semantic',
      title: t('kb.detail.searchModeSemantic', { defaultValue: '语义检索' }),
      desc: t('kb.detail.searchModeSemanticDesc', {
        defaultValue: '使用向量进行文本相关性查询',
      }),
    },
    {
      key: 'lexical',
      title: t('kb.detail.searchModeFullText', { defaultValue: '全文检索' }),
      desc: t('kb.detail.searchModeFullTextDesc', {
        defaultValue: '使用传统的全文检索，适合查找关键词和主谓语特殊的数据',
      }),
    },
    {
      key: 'hybrid',
      title: t('kb.detail.searchModeHybrid', { defaultValue: '混合检索' }),
      desc: t('kb.detail.searchModeHybridDesc', {
        defaultValue: '使用向量检索与全文检索的综合结果返回，使用 RRF 算法排序',
      }),
    },
  ];

  const clampLimit = (value: number) =>
    Math.min(MAX_SEARCH_LIMIT, Math.max(MIN_SEARCH_LIMIT, Math.round(value)));
  const clampTopK = (value: number) =>
    Math.min(MAX_SEARCH_TOP_K, Math.max(MIN_SEARCH_TOP_K, Math.round(value)));
  const clampThreshold = (value: number) =>
    Math.min(1, Math.max(0, Number(value.toFixed(2))));

  const apply = () => {
    onApply({
      ...config,
      method,
      topK: clampTopK(topK || 10),
      rerank,
      limit: clampLimit(limit || DEFAULT_SEARCH_LIMIT),
      threshold: clampThreshold(threshold),
      rewrite,
      tags,
    });
    onClose();
  };

  const footer = (
    <div className="kb-modal-footer">
      <UiButton type="button" className="kb-text-button" onClick={onClose}>
        {t('common.close', { defaultValue: '关闭' })}
      </UiButton>
      <UiButton type="button" className="kb-primary-button" onClick={apply}>
        {t('kb.detail.configDone', { defaultValue: '完成' })}
      </UiButton>
    </div>
  );

  return (
    <MobileModal
      open={open}
      onClose={onClose}
      mode="sheet"
      width={560}
      className="kb-search-config-modal"
      title={
        <div className="kb-modal-title">
          <span>
            {t('kb.detail.searchConfigTitle', {
              defaultValue: '知识库搜索配置',
            })}
          </span>
          <span className="kb-modal-title__hint">{kbName}</span>
        </div>
      }
      footer={footer}
    >
      <div className="kb-cfg">
        <div className="kb-cfg__tabs" role="tablist">
          <UiButton
            type="button"
            role="tab"
            aria-selected={tab === 'mode'}
            className={`kb-cfg__tab${tab === 'mode' ? ' is-active' : ''}`}
            onClick={() => setTab('mode')}
          >
            {t('kb.detail.searchTabMode', { defaultValue: '搜索方式' })}
          </UiButton>
          <UiButton
            type="button"
            role="tab"
            aria-selected={tab === 'filter'}
            className={`kb-cfg__tab${tab === 'filter' ? ' is-active' : ''}`}
            onClick={() => setTab('filter')}
          >
            {t('kb.detail.searchTabFilter', { defaultValue: '搜索过滤' })}
          </UiButton>
          <UiButton
            type="button"
            role="tab"
            aria-selected={tab === 'optimize'}
            className={`kb-cfg__tab${tab === 'optimize' ? ' is-active' : ''}`}
            onClick={() => setTab('optimize')}
          >
            {t('kb.detail.searchTabOptimize', { defaultValue: '问题优化' })}
          </UiButton>
        </div>

        <div className="kb-cfg__body">
          {tab === 'mode' && (
            <>
              <div className="kb-cfg__options">
                {modes.map((mode) => (
                  <UiButton
                    key={mode.key}
                    type="button"
                    aria-pressed={method === mode.key}
                    className={`kb-cfg__option${method === mode.key ? ' is-on' : ''}`}
                    onClick={() => setMethod(mode.key)}
                  >
                    <span className="kb-cfg__radio" aria-hidden="true" />
                    <span className="kb-cfg__option-copy">
                      <strong>{mode.title}</strong>
                      <small>{mode.desc}</small>
                    </span>
                  </UiButton>
                ))}
              </div>
              <div className="kb-cfg__switch-row">
                <span className="kb-cfg__switch-label">
                  {t('kb.detail.rerank', { defaultValue: '结果重排' })}
                  <span
                    className="kb-cfg__help"
                    title={t('kb.detail.rerankHint', {
                      defaultValue:
                        '开启后使用重排模型对召回结果重新排序，可提升准确率但会增加耗时',
                    })}
                  >
                    <HelpCircle size={13} />
                  </span>
                </span>
                <UiButton
                  type="button"
                  role="switch"
                  aria-checked={rerank}
                  className={`kb-cfg__switch${rerank ? ' is-on' : ''}`}
                  onClick={() => setRerank((value) => !value)}
                >
                  <span />
                </UiButton>
              </div>
            </>
          )}

          {tab === 'filter' && (
            <div className="kb-cfg__filters">
              <label className="kb-cfg__row">
                <span className="kb-cfg__row-label">
                  {t('kb.detail.topK', { defaultValue: '召回数量' })}
                  <span
                    className="kb-cfg__help"
                    title={t('kb.detail.topKHint', {
                      defaultValue: '单次检索返回的最大分块数，后端上限为 20',
                    })}
                  >
                    <HelpCircle size={13} />
                  </span>
                </span>
                <UiInput
                  type="range"
                  min={MIN_SEARCH_TOP_K}
                  max={MAX_SEARCH_TOP_K}
                  step={1}
                  value={topK}
                  onChange={(event) =>
                    setTopK(clampTopK(Number(event.target.value)))
                  }
                  aria-label={t('kb.detail.topK', { defaultValue: '召回数量' })}
                />
                <UiInput
                  type="number"
                  className="kb-cfg__number"
                  min={MIN_SEARCH_TOP_K}
                  max={MAX_SEARCH_TOP_K}
                  step={1}
                  value={topK}
                  onChange={(event) =>
                    setTopK(clampTopK(Number(event.target.value) || 10))
                  }
                />
              </label>

              <label className="kb-cfg__row">
                <span className="kb-cfg__row-label">
                  {t('kb.detail.quoteLimit', { defaultValue: '引用上限' })}
                  <span
                    className="kb-cfg__help"
                    title={t('kb.detail.quoteLimitHint', {
                      defaultValue: '单次检索注入到上下文中的最大 token 数',
                    })}
                  >
                    <HelpCircle size={13} />
                  </span>
                </span>
                <UiInput
                  type="range"
                  min={MIN_SEARCH_LIMIT}
                  max={MAX_SEARCH_LIMIT}
                  step={100}
                  value={limit}
                  onChange={(event) => setLimit(clampLimit(Number(event.target.value)))}
                  aria-label={t('kb.detail.quoteLimit', { defaultValue: '引用上限' })}
                />
                <UiInput
                  type="number"
                  className="kb-cfg__number"
                  min={MIN_SEARCH_LIMIT}
                  max={MAX_SEARCH_LIMIT}
                  step={100}
                  value={limit}
                  onChange={(event) =>
                    setLimit(clampLimit(Number(event.target.value) || DEFAULT_SEARCH_LIMIT))
                  }
                />
              </label>

              <label className="kb-cfg__row">
                <span className="kb-cfg__row-label">
                  {t('kb.detail.resultFilter', { defaultValue: '结果过滤' })}
                  <span
                    className="kb-cfg__help"
                    title={t('kb.detail.resultFilterHint', {
                      defaultValue:
                        '仅过滤搜索结果展示，不会改变后端实际召回范围；相似度低于该值的片段会被隐藏',
                    })}
                  >
                    <HelpCircle size={13} />
                  </span>
                </span>
                <UiInput
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={threshold}
                  onChange={(event) =>
                    setThreshold(clampThreshold(Number(event.target.value)))
                  }
                  aria-label={t('kb.detail.resultFilter', {
                    defaultValue: '结果过滤',
                  })}
                />
                <UiInput
                  type="number"
                  className="kb-cfg__number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={threshold}
                  onChange={(event) =>
                    setThreshold(clampThreshold(Number(event.target.value) || 0))
                  }
                />
              </label>

              <label className="kb-cfg__row kb-cfg__text-field">
                <span className="kb-cfg__row-label">
                  {t('ragTest.tagFilter', { defaultValue: '标签过滤' })}
                  <span
                    className="kb-cfg__help"
                    title={t('kb.detail.tagFilterHint', {
                      defaultValue: '只召回包含这些标签的知识条目，多个标签用逗号分隔',
                    })}
                  >
                    <HelpCircle size={13} />
                  </span>
                </span>
                <UiInput
                  type="text"
                  value={tagText}
                  onChange={(event) => setTagText(event.target.value)}
                  placeholder={t('ragTest.tagFilterPlaceholder', {
                    defaultValue: '多个标签用逗号分隔',
                  })}
                />
              </label>
            </div>
          )}

          {tab === 'optimize' && (
            <div className="kb-cfg__optimize">
              <p>
                {t('kb.detail.optimizeDesc', {
                  defaultValue:
                    '开启问题优化功能，可以提高连续对话时知识库搜索的精度。开启后，在进行知识库搜索时，会根据对话记录，利用 AI 补全问题缺失的信息。',
                })}
              </p>
              <div className="kb-cfg__switch-row">
                <span className="kb-cfg__switch-label">
                  {t('kb.detail.useOptimize', { defaultValue: '使用问题优化' })}
                </span>
                <UiButton
                  type="button"
                  role="switch"
                  aria-checked={false}
                  aria-disabled="true"
                  disabled
                  className="kb-cfg__switch"
                >
                  <span />
                </UiButton>
              </div>
              <p className="kb-cfg__hint" role="note">
                {t('kb.detail.rewriteUnavailable', {
                  defaultValue:
                    '当前检索测试接口不接收对话历史，问题优化在这里不会生效；接入多轮对话后再启用。',
                })}
              </p>
            </div>
          )}
        </div>
      </div>
    </MobileModal>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Check, ChevronDown } from '@/components/icons/modules';
import { useTranslation } from 'react-i18next';
import { listKnowledgeBases } from '@/data/knowledge_bases';
import { updateSessionKBs } from '@/data/sessions';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import UiButton from '@/ui/button';

interface Props {
  sessionId: string | null;
  knowledgeBaseIds: string[];
  onChange: (ids: string[]) => void;
}

export default function SessionKBSelector({
  sessionId,
  knowledgeBaseIds,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [kbs, setKbs] = useState<KnowledgeBase[]>([]);
  const [loaded, setLoaded] = useState(false);
  const fetchedRef = useRef(false);
  const ref = useRef<HTMLDivElement>(null);

  const selectedCount = knowledgeBaseIds.length;

  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    listKnowledgeBases()
      .then((data) => {
        setKbs(data);
        setLoaded(true);
      })
      .catch(() => {
        setLoaded(true);
      });
  }, []);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  const toggle = useCallback(
    async (kbId: string) => {
      const next = knowledgeBaseIds.includes(kbId)
        ? knowledgeBaseIds.filter((id) => id !== kbId)
        : [...knowledgeBaseIds, kbId];
      onChange(next);
      if (sessionId) {
        try {
          await updateSessionKBs(sessionId, next);
        } catch {
          onChange(knowledgeBaseIds);
        }
      }
    },
    [knowledgeBaseIds, sessionId, onChange],
  );

  // 单库时直接显示库名；多库显示数量；未选显示全部
  const triggerLabel =
    selectedCount === 0
      ? t('home.kbLabelAll', '全部知识库')
      : selectedCount === 1
        ? (kbs.find((kb) => kb.id === knowledgeBaseIds[0])?.name ??
          t('home.kbCount', { count: 1, n: 1 }))
        : t('home.kbCount', { count: selectedCount, n: selectedCount });

  // 首页（尚无会话）也常驻显示：勾选先作为草稿，首问时随 run 创建一并落库。
  return (
    <div className="relative inline-flex items-center" ref={ref}>
      <UiButton
        type="button"
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-1.5 h-[30px] max-w-[160px] px-2 rounded-lg bg-transparent border-none text-[13px] font-[inherit] text-[var(--color-text-secondary)] cursor-pointer transition-colors duration-150 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]"
        aria-label={t('kb.chatSelector', '知识库')}
        aria-expanded={open}
        aria-haspopup="listbox"
        data-ai="composer.kb"
      >
        <BookOpen size={14} className="shrink-0" />
        <span className="hidden sm:block max-w-[118px] overflow-hidden text-ellipsis whitespace-nowrap">
          {triggerLabel}
        </span>
        <ChevronDown
          size={12}
          className={`shrink-0 text-[var(--color-text-muted)] transition-transform duration-150 ease ${open ? 'rotate-180' : ''}`}
        />
      </UiButton>

      {open && (
        <div
          data-ai="composer.kbMenu"
          className="absolute bottom-[calc(100%+8px)] left-0 flex w-[260px] flex-col bg-[var(--color-surface-raised)] border border-[var(--color-border-subtle)] rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.25)] z-[500] overflow-hidden"
          role="listbox"
          aria-multiselectable
        >
          <div className="px-3 pt-2.5 pb-1 text-xs text-[var(--color-text-tertiary)]">
            {t('home.kbMenuHead', '选择知识库')}
          </div>

          <div className="max-h-[240px] overflow-y-auto p-1">
            {!loaded ? (
              <div className="px-3 py-2 text-center text-xs text-[var(--color-text-muted)]">
                {t('common.loading')}
              </div>
            ) : kbs.length === 0 ? (
              <div className="px-3 py-2 text-center text-xs text-[var(--color-text-muted)]">
                {t('kb.noKnowledgeBases', '暂无知识库')}
              </div>
            ) : (
              kbs.map((kb) => {
                const selected = knowledgeBaseIds.includes(kb.id);
                return (
                  <UiButton
                    key={kb.id}
                    type="button"
                    onClick={() => toggle(kb.id)}
                    className={`flex items-center gap-2 w-full px-2.5 py-2 border-none rounded-lg bg-transparent text-[var(--color-text-primary)] text-sm cursor-pointer transition-colors duration-100 text-left hover:bg-[var(--color-surface-hover)] ${selected ? 'bg-[color-mix(in_srgb,var(--color-accent)_12%,transparent)]' : ''}`}
                    role="option"
                    aria-selected={selected}
                  >
                    <Check
                      size={13}
                      className={`shrink-0 ${selected ? 'text-[var(--color-accent)]' : 'text-transparent'}`}
                    />
                    <span className="overflow-hidden text-ellipsis whitespace-nowrap">
                      {kb.name}
                    </span>
                  </UiButton>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-[var(--color-border-subtle)] text-xs text-[var(--color-text-tertiary)]">
            <span>
              {t('home.kbMenuFoot', {
                selected: selectedCount,
                total: kbs.length,
                defaultValue: '已选 {{selected}} / 共 {{total}}',
              })}
            </span>
            <UiButton
              type="button"
              onClick={() => setOpen(false)}
              className="bg-transparent border-none text-[var(--color-accent)] text-xs cursor-pointer p-0"
            >
              {t('common.confirm', '完成')}
            </UiButton>
          </div>
        </div>
      )}
    </div>
  );
}

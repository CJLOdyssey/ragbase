import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LoaderCircle, RotateCcw, Sparkles } from '@/components/icons/modules';
import { Tooltip } from 'antd';
import { ApiError, enhancePrompt } from '@/data/client';
import { useToast } from '../../utils/useToast';
import UiButton from '@/ui/button';

type EnhanceState = 'idle' | 'loading' | 'done';

interface EnhanceButtonProps {
  /** 输入框当前文本 */
  value: string;
  /** 选中的对话模型 id，随请求一起提交 */
  model?: string;
  disabled?: boolean;
  /** 回写改写结果或还原原文 */
  onApply: (text: string) => void;
}

export default function EnhanceButton({
  value,
  model,
  disabled = false,
  onApply,
}: EnhanceButtonProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [state, setState] = useState<EnhanceState>('idle');
  // 改写前的原文，仅用于「还原」；null 表示当前没有可还原的内容
  const originalRef = useRef<string | null>(null);

  // 输入被清空后，还原点失效
  useEffect(() => {
    if (!value.trim() && originalRef.current !== null) {
      originalRef.current = null;
      setState('idle');
    }
  }, [value]);

  const handleClick = async () => {
    if (state === 'loading' || disabled) return;

    if (state === 'done' && originalRef.current !== null) {
      onApply(originalRef.current);
      originalRef.current = null;
      setState('idle');
      return;
    }

    const source = value.trim();
    if (!source) return;

    setState('loading');
    try {
      const res = await enhancePrompt({ text: source, model });
      const text = res?.text?.trim();
      if (!text) throw new Error('empty enhance result');
      originalRef.current = source;
      onApply(text);
      setState('done');
      toast(t('home.enhance.done'), 'success');
    } catch (err) {
      // 端点缺失（404）与网络不可达都按「能力未接入」提示，始终保留原文
      const unavailable =
        err instanceof ApiError
          ? err.code === 'NOT_FOUND'
          : err instanceof TypeError;
      toast(
        t(unavailable ? 'home.enhance.unavailable' : 'home.enhance.failed'),
        'error',
      );
      setState('idle');
    }
  };

  const label =
    state === 'loading'
      ? t('home.enhance.busy')
      : state === 'done'
        ? t('home.enhance.undo')
        : t('home.enhance.tip');
  const Icon =
    state === 'loading' ? LoaderCircle : state === 'done' ? RotateCcw : Sparkles;

  return (
    <Tooltip title={label} placement="top">
      <UiButton
        type="button"
        onClick={handleClick}
        disabled={disabled || !value.trim() || state === 'loading'}
        aria-label={label}
        aria-busy={state === 'loading'}
        aria-pressed={state === 'done'}
        data-ai="composer.enhance"
        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-none bg-transparent transition-colors duration-150 ${
          state === 'done'
            ? 'text-[var(--color-accent)]'
            : 'text-[var(--color-text-tertiary)]'
        } ${
          disabled || !value.trim() || state === 'loading'
            ? 'cursor-not-allowed opacity-40'
            : 'cursor-pointer hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)]'
        }`}
      >
        <Icon size={16} className={state === 'loading' ? 'animate-spin' : ''} />
      </UiButton>
    </Tooltip>
  );
}


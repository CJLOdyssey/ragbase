import type { RefObject } from 'react';
import InputToolbar, { type InputToolbarHandle } from '../input/InputToolbar';
import { AppLogo } from '../icons/logo/AppLogo';
import { useTranslation } from 'react-i18next';
import type { AttachedFile, ModelOption } from '../../types/input';
import GreetingAnimation from './GreetingAnimation';
import UiButton from '@/ui/button';

interface Props {
  conversationKey: number;
  models: ModelOption[];
  selectedModel: string;
  onModelChange: (id: string) => void;
  onSend: (text: string, files: AttachedFile[]) => void;
  onConfigureModels?: () => void;
  inputToolbarRef: RefObject<InputToolbarHandle>;
  isRunning?: boolean;
  onStop?: () => void;
  sessionId?: string | null;
  knowledgeBaseIds?: string[];
  onKBChange?: (ids: string[]) => void;
}

export default function HomeScreen({
  conversationKey,
  models,
  selectedModel,
  onModelChange,
  onSend,
  onConfigureModels,
  inputToolbarRef,
  isRunning,
  onStop,
  sessionId,
  knowledgeBaseIds,
  onKBChange,
}: Props) {
  const { t } = useTranslation();
  return (
    <div className="flex-1 flex flex-col items-center justify-center min-h-0">
      <div className="w-full max-w-[900px] flex flex-col items-center justify-center px-4 md:px-6">
        <div className="flex flex-col items-center w-full">
          <div className="text-center mb-6 md:mb-8">
            <div
              className="w-[72px] h-[72px] mx-auto mb-4 md:mb-6 rounded-xl flex items-center justify-center overflow-hidden"
              role="img"
              tabIndex={-1}
              aria-label="RagBase Logo"
            >
              <AppLogo size={72} />
            </div>
            <GreetingAnimation key={conversationKey} />
            <p className="text-sm md:text-base text-[var(--color-text-muted)] m-0 px-4 text-center">
              {t('home.subtitle')}
            </p>
          </div>
          <InputToolbar
            ref={inputToolbarRef}
            onSend={onSend}
            models={models}
            selectedModel={selectedModel}
            onModelChange={onModelChange}
            placeholder={t('home.placeholder')}
            onConfigureModels={onConfigureModels}
            isRunning={isRunning}
            onStop={onStop}
            sessionId={sessionId}
            knowledgeBaseIds={knowledgeBaseIds}
            onKBChange={onKBChange}
          />
          <div className="mt-4 flex w-full flex-wrap items-center justify-center gap-2">
            <span className="text-xs text-[var(--color-text-tertiary)]">
              {t('home.tryAsking', { defaultValue: '试试这样问' })}
            </span>
            {[
              t('home.example1', {
                defaultValue: '这个知识库支持哪些文档格式？',
              }),
              t('home.example2', {
                defaultValue: '如何提升检索命中率？',
              }),
              t('home.example3', {
                defaultValue: '帮我总结最近一次检索失败的原因',
              }),
            ].map((question) => (
              <UiButton
                key={question}
                type="button"
                onClick={() => onSend(question, [])}
                className="inline-flex h-8 items-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface-raised)] px-3 text-xs text-[var(--color-text-secondary)] transition-colors hover:border-[var(--color-accent)] hover:text-[var(--color-text-primary)]"
              >
                {question}
              </UiButton>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

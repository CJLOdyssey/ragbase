import { useEffect, useState } from 'react';
import FilePreview from '../shared/FilePreview';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import MobileModal from '../shared/MobileModal';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import { getKnowledgeItemContent, type IndexProgress } from '@/data/knowledge_items';
import UiButton from '@/ui/button';

interface KnowledgeItemPreviewDrawerProps {
  knowledge_item: KnowledgeItem;
  indexing?: { id: string; deadline: number }[];
  progressMap?: Record<string, IndexProgress>;
  onClose: () => void;
  onOpenChunks?: (knowledge_item: KnowledgeItem) => void;
}

const IMAGE_EXT = /^(png|jpg|jpeg|gif|webp|bmp|svg)$/;
const TEXT_EXT =
  /^(txt|md|pdf|docx|xlsx|csv|json|log|yaml|yml|doc|xls|html|htm|ppt|pptx)$/;

function getExt(name: string) {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

/**
 * 知识条目文件预览 — 复用 FilePreview 组件（与 AttachmentPreviewModal 同款交互）
 * 点击列表文件 -> 以文件预览弹窗展示原文件（图片直显 / 文本预加载），不再展示文件信息元数据
 */
export default function KnowledgeItemPreviewDrawer({
  knowledge_item,
  onClose,
  onOpenChunks,
}: KnowledgeItemPreviewDrawerProps) {
  const { t } = useTranslation();
  const ext = getExt(knowledge_item.name);
  const isImage = IMAGE_EXT.test(ext);
  const isText = TEXT_EXT.test(ext);
  const canOpenChunks = knowledge_item.knowledgeItemType === 'document';
  // 既非图片也非文本（如 zip/二进制）则走 Unsupported 分支，提供下载
  const url = `/api/knowledge-items/${knowledge_item.id}/file`;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 切换预览目标时重置图片错误
    setImgFailed(false);
  }, [knowledge_item.id]);

  const {
    data: contentData,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['knowledge_item-content', knowledge_item.id],
    queryFn: () => getKnowledgeItemContent(knowledge_item.id),
    enabled: isText,
    retry: false,
  });

  const text = contentData?.content ?? null;
  const truncated = contentData?.truncated ?? false;
  const failed = isError;
  const loading = isLoading;

  return (
    <MobileModal
      open={true}
      onClose={onClose}
      mode="fullscreen"
      title={knowledge_item.name}
      width={720}
      footer={
        <div className="flex items-center justify-end gap-2">
          {canOpenChunks && onOpenChunks ? (
            <UiButton
              type="button"
              onClick={() => onOpenChunks(knowledge_item)}
              className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border-none bg-[var(--color-accent)] text-white hover:opacity-90"
              data-testid={`preview-chunks-${knowledge_item.id}`}
            >
              {t('knowledgeItems.action.chunks', { defaultValue: '查看分块' })}
            </UiButton>
          ) : null}
          <UiButton
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-sm font-medium cursor-pointer border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-primary)] hover:bg-[var(--color-surface-raised)]"
          >
            {t('common.close')}
          </UiButton>
        </div>
      }
    >
      {knowledge_item.indexError ? (
        <div className="kb-ds-index-error" role="alert">
          <span className="kb-ds-index-error__label">
            {t('knowledgeItems.indexFailed', { defaultValue: '索引失败' })}
          </span>
          <span className="kb-ds-index-error__message">
            {knowledge_item.indexError}
          </span>
        </div>
      ) : null}
      <FilePreview
        url={url}
        fileName={knowledge_item.name}
        isImage={isImage}
        isText={isText}
        text={text}
        loading={loading}
        failed={failed}
        imgFailed={imgFailed}
        truncated={truncated}
        onImgError={() => setImgFailed(true)}
      />
    </MobileModal>
  );
}

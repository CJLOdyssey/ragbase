import ConfirmDialog from '../shared/ConfirmDialog';
import { useTranslation } from 'react-i18next';
import type { KnowledgeItem } from '../../types/knowledgeItems';
import KnowledgeItemChunksModal from './KnowledgeItemChunksModal';
import KnowledgeItemsRenameModal from './KnowledgeItemsRenameModal';
import KnowledgeItemsUrlModal from './KnowledgeItemsUrlModal';
import TagEditModal from './TagEditModal';

interface KnowledgeItemsDialogsProps {
  // tags
  tagTarget: KnowledgeItem | null;
  onTagsClose: () => void;
  onTagsSave: (id: string, tags: string[]) => void;
  tagsSaving: boolean;
  // rename
  renameTarget: KnowledgeItem | null;
  renameValue: string;
  onRenameValueChange: (v: string) => void;
  onRenameClose: () => void;
  onRenameConfirm: () => void;
  // delete
  deleteTarget: KnowledgeItem | null;
  onDeleteConfirm: () => void;
  onDeleteCancel: () => void;
  // url import
  urlOpen: boolean;
  urlValue: string;
  urlName: string;
  onUrlChange: (v: string) => void;
  onUrlNameChange: (v: string) => void;
  onUrlClose: () => void;
  onUrlSubmit: () => void;
  urlSubmitting: boolean;
  // chunks
  chunksTarget: KnowledgeItem | null;
  onChunksClose: () => void;
}

/** 知识条目页弹窗调度层 — 从页面拆出，保持 KnowledgeItemsPage 复杂度达标。 */
export default function KnowledgeItemsDialogs({
  tagTarget,
  onTagsClose,
  onTagsSave,
  tagsSaving,
  renameTarget,
  renameValue,
  onRenameValueChange,
  onRenameClose,
  onRenameConfirm,
  deleteTarget,
  onDeleteConfirm,
  onDeleteCancel,
  urlOpen,
  urlValue,
  urlName,
  onUrlChange,
  onUrlNameChange,
  onUrlClose,
  onUrlSubmit,
  urlSubmitting,
  chunksTarget,
  onChunksClose,
}: KnowledgeItemsDialogsProps) {
  const { t } = useTranslation();
  return (
    <>
      {tagTarget && (
        <TagEditModal
          key={tagTarget.id}
          knowledge_item={tagTarget}
          saving={tagsSaving}
          onClose={onTagsClose}
          onSave={onTagsSave}
        />
      )}

      <KnowledgeItemsRenameModal
        target={renameTarget}
        value={renameValue}
        onValueChange={onRenameValueChange}
        onClose={onRenameClose}
        onConfirm={onRenameConfirm}
      />

      {deleteTarget && (
        <ConfirmDialog
          title={t('knowledgeItems.action.delete', { defaultValue: '删除' })}
          message={t('knowledgeItems.list.deleteConfirm', { name: deleteTarget.name })}
          danger
          onConfirm={onDeleteConfirm}
          onCancel={onDeleteCancel}
        />
      )}

      <KnowledgeItemsUrlModal
        open={urlOpen}
        urlValue={urlValue}
        urlName={urlName}
        onUrlChange={onUrlChange}
        onNameChange={onUrlNameChange}
        onClose={onUrlClose}
        onSubmit={onUrlSubmit}
        submitting={urlSubmitting}
      />

      {chunksTarget && (
        <KnowledgeItemChunksModal knowledge_item={chunksTarget} onClose={onChunksClose} />
      )}

    </>
  );
}

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  createKnowledgeBase,
  deleteKnowledgeBase,
  updateKnowledgeBase,
  type ParserConfigForm,
} from '@/data/knowledge_bases';
import { useToast } from '../../utils/useToast';

interface Handlers {
  closeForm: () => void;
  closeDelete: () => void;
}

/** KB 页面变更操作 —— CRUD + 资源分配，含缓存失效。 */
export function useKbMutations({ closeForm, closeDelete }: Handlers) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const createMutation = useMutation({
    mutationFn: ({
      name,
      description,
      embedModel,
      parserConfig,
    }: {
      name: string;
      description: string;
      embedModel: string;
      parserConfig: ParserConfigForm;
    }) => createKnowledgeBase(name, description, embedModel, parserConfig),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      closeForm();
      toast(t('toast.saveSuccess'), 'success');
    },
    onError: () => toast(t('toast.error'), 'error'),
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      name,
      description,
      embedModel,
      parserConfig,
    }: {
      id: string;
      name: string;
      description: string;
      embedModel?: string | null;
      parserConfig?: ParserConfigForm;
    }) => updateKnowledgeBase(id, name, description, embedModel, parserConfig),
    onSuccess: () => {
      // 模型重新绑定会在服务端重置知识条目的 indexed 标记 —— 两者都要刷新。
      queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
      closeForm();
      toast(t('toast.saveSuccess'), 'success');
    },
    onError: () => toast(t('toast.error'), 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteKnowledgeBase(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
      queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
      queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail'] });
      closeDelete();
      toast(t('toast.deleteSuccess'), 'success');
    },
    onError: () => toast(t('toast.deleteFailed'), 'error'),
  });

  // 知识条目归属动作（assign）归知识条目页管辖 — KB 页只读呈现统计结果
  return { createMutation, updateMutation, deleteMutation };
}

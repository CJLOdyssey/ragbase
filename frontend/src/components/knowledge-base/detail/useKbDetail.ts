import { useQuery } from '@tanstack/react-query';
import {
  getKnowledgeBase,
  type KnowledgeBase,
} from '@/data/knowledge_bases';

export function useKbDetail(kbId: string | undefined) {
  return useQuery<KnowledgeBase>({
    queryKey: ['knowledge-bases', kbId],
    queryFn: () => getKnowledgeBase(kbId as string),
    enabled: Boolean(kbId),
    staleTime: 30_000,
  });
}

import type { KnowledgeBase } from '@/data/knowledge_bases';
import KbCard from './KbCard';
import { EMPTY_STAT, type KbStat } from './kbStats';

interface KbCardGridProps {
  kbs: KnowledgeBase[];
  perKb: Map<string, KbStat>;
  batchMode: boolean;
  selected: Set<string>;
  onOpen: (kb: KnowledgeBase) => void;
  onEdit: (kb: KnowledgeBase) => void;
  onExport: (kb: KnowledgeBase) => void;
  onExportArchive?: (kb: KnowledgeBase) => void;
  onDelete: (kb: KnowledgeBase) => void;
  onToggleSelect: (id: string) => void;
}

export default function KbCardGrid({
  kbs,
  perKb,
  batchMode,
  selected,
  onOpen,
  onEdit,
  onExport,
  onExportArchive,
  onDelete,
  onToggleSelect,
}: KbCardGridProps) {
  return (
    <div className="kb-card-grid grid gap-x-5 gap-y-4">
      {kbs.map((kb) => {
        const stat = perKb.get(kb.id) ?? EMPTY_STAT;
        return (
          <KbCard
            key={kb.id}
            kb={kb}
            knowledgeItemCount={kb.knowledgeItemCount ?? stat.knowledgeItemCount}
            indexedCount={stat.indexedCount}
            batchMode={batchMode}
            selected={selected.has(kb.id)}
            onOpen={() => onOpen(kb)}
            onEdit={() => onEdit(kb)}
            onExport={() => onExport(kb)}
            onExportArchive={onExportArchive ? () => onExportArchive(kb) : undefined}
            onDelete={() => onDelete(kb)}
            onToggleSelect={() => onToggleSelect(kb.id)}
          />
        );
      })}
    </div>
  );
}

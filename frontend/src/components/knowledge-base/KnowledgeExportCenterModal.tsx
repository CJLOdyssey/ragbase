import { useState } from 'react';
import MobileModal from '../shared/MobileModal';
import UiButton from '@/ui/button';
import {
  cancelKnowledgeExport,
  deleteKnowledgeExport,
  downloadKnowledgeExport,
  listKnowledgeExports,
  type ExportJob,
} from '@/data/knowledge_transfer';
import { listKnowledgeBases } from '@/data/knowledge_bases';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useToast } from '../../utils/useToast';
import { ExportProgressBar, ExportStatusBadge } from './KnowledgeExportModal';

interface KnowledgeExportCenterModalProps {
  open: boolean;
  onClose: () => void;
}

function isActive(status: string): boolean {
  return status === 'queued' || status === 'running';
}

export default function KnowledgeExportCenterModal({ open, onClose }: KnowledgeExportCenterModalProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);

  const jobsQuery = useQuery({
    queryKey: ['kb-export-center-jobs'],
    queryFn: () => listKnowledgeExports(),
    enabled: open,
    refetchInterval: (query) => {
      const data = query.state.data as ExportJob[] | undefined;
      return open && data?.some((job) => isActive(job.status)) ? 2500 : false;
    },
  });
  const kbsQuery = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: listKnowledgeBases,
    enabled: open,
  });
  const jobs = jobsQuery.data ?? [];
  const kbNames = new Map((kbsQuery.data ?? []).map((kb) => [kb.id, kb.name]));

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['kb-export-center-jobs'] });
    await queryClient.invalidateQueries({ queryKey: ['kb-export-jobs'] });
    await queryClient.invalidateQueries({ queryKey: ['kb-export-job'] });
  };

  const download = async (job: ExportJob) => {
    if (busyId) return;
    setBusyId(job.id);
    try {
      await downloadKnowledgeExport(job.id, `${kbNames.get(job.knowledgeBaseId) ?? 'knowledge-base'}.zip`);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('kb.transfer.downloadFailed'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (job: ExportJob) => {
    if (busyId) return;
    setBusyId(job.id);
    try {
      await cancelKnowledgeExport(job.id);
      await invalidate();
    } catch (err) {
      toast(err instanceof Error ? err.message : t('kb.transfer.actionFailed'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (job: ExportJob) => {
    if (busyId) return;
    setBusyId(job.id);
    try {
      await deleteKnowledgeExport(job.id);
      await invalidate();
    } catch (err) {
      toast(err instanceof Error ? err.message : t('kb.transfer.actionFailed'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <MobileModal
      open={open}
      onClose={onClose}
      mode="sheet"
      size="lg"
      title={t('kb.transfer.exportCenterTitle')}
      footer={
        <div className="flex justify-end">
          <UiButton
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--kb-text)]"
          >
            {t('kb.transfer.close')}
          </UiButton>
        </div>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-xs leading-5 text-[var(--kb-muted)]">{t('kb.transfer.exportCenterHint')}</p>
        {jobsQuery.isLoading ? (
          <div className="py-8 text-center text-sm text-[var(--kb-muted)]">{t('kb.transfer.loading')}</div>
        ) : jobs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--kb-card-border)] px-4 py-10 text-center text-sm text-[var(--kb-muted)]">
            {t('kb.transfer.noExports')}
          </div>
        ) : (
          <div className="max-h-[60vh] space-y-2 overflow-y-auto">
            {jobs.map((job) => (
              <div
                key={job.id}
                className="rounded-lg border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium text-[var(--kb-text)]">
                        {kbNames.get(job.knowledgeBaseId) ?? job.knowledgeBaseId.slice(0, 8)}
                      </span>
                      <ExportStatusBadge status={job.status} />
                      <span className="text-xs text-[var(--kb-muted)]">
                        {t(`kb.transfer.preset.${job.preset}`, { defaultValue: job.preset })}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--kb-muted)]">
                      {job.createdAt ? new Date(job.createdAt).toLocaleString() : '—'}
                      {job.counts?.chunks !== undefined &&
                        ` · ${t('kb.transfer.counts', {
                          items: job.counts.items ?? 0,
                          chunks: job.counts.chunks ?? 0,
                          assets: job.counts.assets ?? job.counts.files ?? 0,
                        })}`}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {job.status === 'ready' && job.hasArtifact && (
                      <UiButton
                        type="button"
                        disabled={busyId === job.id}
                        onClick={() => void download(job)}
                        className="rounded border border-[var(--kb-card-border)] px-2.5 py-1 text-xs text-[var(--color-accent)]"
                      >
                        {t('kb.transfer.download')}
                      </UiButton>
                    )}
                    {isActive(job.status) && (
                      <UiButton
                        type="button"
                        disabled={busyId === job.id}
                        onClick={() => void cancel(job)}
                        className="rounded border border-[var(--kb-card-border)] px-2.5 py-1 text-xs text-[var(--kb-text)]"
                      >
                        {t('kb.transfer.cancel')}
                      </UiButton>
                    )}
                    <UiButton
                      type="button"
                      disabled={busyId === job.id}
                      onClick={() => void remove(job)}
                      className="rounded border border-[var(--kb-card-border)] px-2.5 py-1 text-xs text-[var(--color-danger)]"
                    >
                      {t('kb.transfer.delete')}
                    </UiButton>
                  </div>
                </div>
                {(isActive(job.status) || job.status === 'ready') && (
                  <div className="mt-2">
                    <ExportProgressBar percentage={job.progress?.percentage ?? 0} />
                    <div className="mt-1 text-xs text-[var(--kb-muted)]">{job.progress?.message}</div>
                  </div>
                )}
                {job.error && <div className="mt-1 text-xs text-[var(--color-danger)]">{job.error}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </MobileModal>
  );
}

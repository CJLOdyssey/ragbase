import { useEffect, useMemo, useState } from 'react';
import MobileModal from '../shared/MobileModal';
import UiButton from '@/ui/button';
import {
  cancelKnowledgeExport,
  createKnowledgeExport,
  deleteKnowledgeExport,
  downloadKnowledgeExport,
  getKnowledgeExport,
  listKnowledgeExports,
  type ExportJob,
  type ExportPreset,
} from '@/data/knowledge_transfer';
import type { KnowledgeBase } from '@/data/knowledge_bases';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useToast } from '../../utils/useToast';

interface KnowledgeExportModalProps {
  open: boolean;
  kb: KnowledgeBase | null;
  onClose: () => void;
}

const PRESETS: { key: ExportPreset; labelKey: string; hintKey: string }[] = [
  { key: 'archive', labelKey: 'kb.transfer.presetArchive', hintKey: 'kb.transfer.presetArchiveHint' },
  { key: 'originals', labelKey: 'kb.transfer.presetOriginals', hintKey: 'kb.transfer.presetOriginalsHint' },
  { key: 'csv', labelKey: 'kb.transfer.presetCsv', hintKey: 'kb.transfer.presetCsvHint' },
];

function safeArchiveName(name: string, preset: ExportPreset): string {
  const base = (name || 'knowledge-base').replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 80) || 'knowledge-base';
  const suffix = preset === 'archive' ? '.archive.zip' : preset === 'originals' ? '.originals.zip' : '.csv.zip';
  return `${base}${suffix}`;
}

function isActive(status: string): boolean {
  return status === 'queued' || status === 'running';
}

export function ExportStatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  const tone: Record<string, string> = {
    queued: 'bg-[var(--color-surface-hover)] text-[var(--kb-muted)]',
    running: 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]',
    ready: 'bg-[var(--color-success-soft,#e8f5e9)] text-[var(--color-success,#2e7d32)]',
    expired: 'bg-[var(--color-surface-hover)] text-[var(--kb-muted)]',
    failed: 'bg-[var(--danger-10)] text-[var(--color-danger)]',
    cancelled: 'bg-[var(--color-surface-hover)] text-[var(--kb-muted)]',
    completed: 'bg-[var(--color-success-soft,#e8f5e9)] text-[var(--color-success,#2e7d32)]',
    partial_failed: 'bg-[var(--color-warning-soft,#fff4e5)] text-[var(--color-warning,#b26a00)]',
  };
  const label = t(`kb.transfer.status.${status}`, { defaultValue: status });
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${tone[status] ?? tone.queued}`}>
      {label}
    </span>
  );
}

export function ExportProgressBar({ percentage }: { percentage: number }) {
  const width = Math.max(0, Math.min(100, Math.round(percentage || 0)));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-surface-hover)]">
      <div
        className="h-full rounded-full bg-[var(--color-accent)] transition-[width] duration-300"
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

export default function KnowledgeExportModal({ open, kb, onClose }: KnowledgeExportModalProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [preset, setPreset] = useState<ExportPreset>('archive');
  const [includeOriginals, setIncludeOriginals] = useState(true);
  const [includeDisabledChunks, setIncludeDisabledChunks] = useState(true);
  const [includeQA, setIncludeQA] = useState(true);
  const [includeFailedItems, setIncludeFailedItems] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [busyJobId, setBusyJobId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPreset('archive');
    setIncludeOriginals(true);
    setIncludeDisabledChunks(true);
    setIncludeQA(true);
    setIncludeFailedItems(false);
    setJobId(null);
    setCreating(false);
    setError('');
    setBusyJobId(null);
  }, [open, kb?.id]);

  const jobQuery = useQuery({
    queryKey: ['kb-export-job', jobId],
    queryFn: () => getKnowledgeExport(jobId as string),
    enabled: open && !!jobId,
    refetchInterval: (query) => {
      const status = (query.state.data as ExportJob | undefined)?.status;
      return open && status && isActive(status) ? 1500 : false;
    },
  });

  const historyQuery = useQuery({
    queryKey: ['kb-export-jobs', kb?.id],
    queryFn: () => listKnowledgeExports(kb?.id),
    enabled: open && !!kb?.id,
    refetchInterval: (query) => {
      const data = query.state.data as ExportJob[] | undefined;
      return open && data?.some((job) => isActive(job.status)) ? 2500 : false;
    },
  });

  const currentJob = jobId ? jobQuery.data : undefined;
  const history = useMemo(() => historyQuery.data ?? [], [historyQuery.data]);
  const isArchive = preset === 'archive';
  const isCsv = preset === 'csv';

  const invalidateJobs = async () => {
    await queryClient.invalidateQueries({ queryKey: ['kb-export-jobs'] });
    if (jobId) await queryClient.invalidateQueries({ queryKey: ['kb-export-job', jobId] });
  };

  const handleCreate = async () => {
    if (!kb || creating) return;
    setCreating(true);
    setError('');
    try {
      const job = await createKnowledgeExport({
        knowledgeBaseId: kb.id,
        preset,
        options: {
          includeOriginals: preset === 'originals' ? true : includeOriginals,
          includeDisabledChunks,
          includeQA,
          includeFailedItems,
        },
      });
      setJobId(job.id);
      await invalidateJobs();
      if (job.status === 'failed') {
        setError(job.error || t('kb.transfer.createFailed'));
      } else {
        toast(t('kb.transfer.exportStarted'), 'success');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t('kb.transfer.createFailed');
      setError(message);
      toast(message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleDownload = async (job: ExportJob) => {
    if (busyJobId) return;
    setBusyJobId(job.id);
    setError('');
    try {
      await downloadKnowledgeExport(job.id, safeArchiveName(kb?.name ?? 'knowledge-base', job.preset));
    } catch (err) {
      const message = err instanceof Error ? err.message : t('kb.transfer.downloadFailed');
      setError(message);
      toast(message, 'error');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleCancel = async (job: ExportJob) => {
    if (busyJobId) return;
    setBusyJobId(job.id);
    try {
      await cancelKnowledgeExport(job.id);
      await invalidateJobs();
    } catch (err) {
      const message = err instanceof Error ? err.message : t('kb.transfer.actionFailed');
      toast(message, 'error');
    } finally {
      setBusyJobId(null);
    }
  };

  const handleDelete = async (job: ExportJob) => {
    if (busyJobId) return;
    setBusyJobId(job.id);
    try {
      await deleteKnowledgeExport(job.id);
      if (jobId === job.id && !isActive(job.status)) setJobId(null);
      await invalidateJobs();
    } catch (err) {
      const message = err instanceof Error ? err.message : t('kb.transfer.actionFailed');
      toast(message, 'error');
    } finally {
      setBusyJobId(null);
    }
  };

  const checkbox = (checked: boolean, onChange: (value: boolean) => void, label: string, disabled = false) => (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--kb-text)]">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 accent-[var(--color-accent)]"
      />
      <span>{label}</span>
    </label>
  );

  return (
    <MobileModal
      open={open}
      onClose={onClose}
      mode="sheet"
      size="lg"
      title={t('kb.transfer.exportTitle', { name: kb?.name ?? '' })}
      footer={
        <div className="flex items-center justify-end gap-2">
          <UiButton
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--kb-text)]"
          >
            {t('kb.transfer.close')}
          </UiButton>
          <UiButton
            type="button"
            disabled={!kb || creating}
            onClick={() => void handleCreate()}
            className="inline-flex h-9 items-center rounded-md border-none bg-[var(--color-accent)] px-3 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {creating ? t('kb.transfer.creating') : t('kb.transfer.startExport')}
          </UiButton>
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-xs leading-5 text-[var(--kb-muted)]">
          {t('kb.transfer.exportIntro')}
        </p>

        <div className="space-y-2" role="radiogroup" aria-label={t('kb.transfer.presetLabel')}>
          {PRESETS.map((item) => (
            <label
              key={item.key}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                preset === item.key
                  ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]'
                  : 'border-[var(--kb-card-border)] bg-[var(--kb-card-bg)]'
              }`}
            >
              <input
                type="radio"
                name="kb-export-preset"
                checked={preset === item.key}
                onChange={() => setPreset(item.key)}
                className="mt-1 h-4 w-4 accent-[var(--color-accent)]"
              />
              <span className="min-w-0">
                <span className="block font-medium text-[var(--kb-text)]">{t(item.labelKey)}</span>
                <span className="mt-1 block text-xs leading-5 text-[var(--kb-muted)]">{t(item.hintKey)}</span>
              </span>
            </label>
          ))}
        </div>

        <div className="rounded-lg border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] p-3">
          <div className="mb-2 text-xs font-medium text-[var(--kb-muted)]">{t('kb.transfer.advancedOptions')}</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {!isCsv && checkbox(
              preset === 'originals' ? true : includeOriginals,
              setIncludeOriginals,
              t('kb.transfer.includeOriginals'),
              preset === 'originals',
            )}
            {!isCsv && checkbox(includeDisabledChunks, setIncludeDisabledChunks, t('kb.transfer.includeDisabled'))}
            {!isCsv && checkbox(includeQA, setIncludeQA, t('kb.transfer.includeQA'))}
            {isArchive && checkbox(includeFailedItems, setIncludeFailedItems, t('kb.transfer.includeFailed'))}
          </div>
          <p className="mt-2 text-xs leading-5 text-[var(--kb-muted)]">
            {t(isArchive ? 'kb.transfer.archiveNotice' : isCsv ? 'kb.transfer.csvNotice' : 'kb.transfer.originalsNotice')}
          </p>
        </div>

        {error && (
          <div role="alert" className="rounded-md border border-[var(--color-danger)]/30 bg-[var(--danger-10)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        {currentJob && (
          <div className="rounded-lg border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="font-medium text-[var(--kb-text)]">{t('kb.transfer.currentExport')}</span>
              <ExportStatusBadge status={currentJob.status} />
            </div>
            <ExportProgressBar percentage={currentJob.progress?.percentage ?? 0} />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--kb-muted)]">
              <span>{currentJob.progress?.message || currentJob.error || ''}</span>
              {currentJob.counts?.chunks !== undefined && (
                <span>
                  {t('kb.transfer.counts', {
                    items: currentJob.counts.items ?? 0,
                    chunks: currentJob.counts.chunks ?? 0,
                    assets: currentJob.counts.assets ?? currentJob.counts.files ?? 0,
                  })}
                </span>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {currentJob.status === 'ready' && currentJob.hasArtifact && (
                <UiButton
                  type="button"
                  disabled={busyJobId === currentJob.id}
                  onClick={() => void handleDownload(currentJob)}
                  className="inline-flex h-8 items-center rounded-md border-none bg-[var(--color-accent)] px-3 text-sm font-medium text-white"
                >
                  {t('kb.transfer.download')}
                </UiButton>
              )}
              {isActive(currentJob.status) && (
                <UiButton
                  type="button"
                  disabled={busyJobId === currentJob.id}
                  onClick={() => void handleCancel(currentJob)}
                  className="inline-flex h-8 items-center rounded-md border border-[var(--kb-card-border)] px-3 text-sm text-[var(--kb-text)]"
                >
                  {t('kb.transfer.cancel')}
                </UiButton>
              )}
            </div>
          </div>
        )}

        {history.length > 0 && (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--kb-muted)]">{t('kb.transfer.history')}</span>
              <UiButton
                type="button"
                onClick={() => void historyQuery.refetch()}
                className="text-xs text-[var(--color-accent)]"
              >
                {t('kb.transfer.refresh')}
              </UiButton>
            </div>
            <div className="max-h-52 space-y-2 overflow-y-auto">
              {history.slice(0, 8).map((job) => (
                <div
                  key={job.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--kb-card-border)] px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <ExportStatusBadge status={job.status} />
                      <span className="truncate text-xs text-[var(--kb-muted)]">
                        {t(`kb.transfer.preset.${job.preset}`, { defaultValue: job.preset })}
                        {' · '}
                        {job.createdAt ? new Date(job.createdAt).toLocaleString() : '—'}
                      </span>
                    </div>
                    {isActive(job.status) && (
                      <div className="mt-1.5">
                        <ExportProgressBar percentage={job.progress?.percentage ?? 0} />
                      </div>
                    )}
                    {job.error && <div className="mt-1 text-xs text-[var(--color-danger)]">{job.error}</div>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {job.status === 'ready' && job.hasArtifact && (
                      <UiButton
                        type="button"
                        disabled={busyJobId === job.id}
                        onClick={() => void handleDownload(job)}
                        className="rounded border border-[var(--kb-card-border)] px-2 py-1 text-xs text-[var(--color-accent)]"
                      >
                        {t('kb.transfer.download')}
                      </UiButton>
                    )}
                    {isActive(job.status) && (
                      <UiButton
                        type="button"
                        disabled={busyJobId === job.id}
                        onClick={() => void handleCancel(job)}
                        className="rounded border border-[var(--kb-card-border)] px-2 py-1 text-xs text-[var(--kb-text)]"
                      >
                        {t('kb.transfer.cancel')}
                      </UiButton>
                    )}
                    <UiButton
                      type="button"
                      disabled={busyJobId === job.id}
                      onClick={() => void handleDelete(job)}
                      className="rounded border border-[var(--kb-card-border)] px-2 py-1 text-xs text-[var(--color-danger)]"
                    >
                      {t('kb.transfer.delete')}
                    </UiButton>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </MobileModal>
  );
}

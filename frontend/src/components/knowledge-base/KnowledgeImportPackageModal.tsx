import { useEffect, useMemo, useRef, useState } from 'react';
import MobileModal from '../shared/MobileModal';
import UiButton from '@/ui/button';
import {
  cancelKnowledgeImport,
  commitKnowledgeImport,
  downloadKnowledgeImportErrors,
  getKnowledgeImport,
  preflightKnowledgeImport,
  retryKnowledgeImport,
  uploadKnowledgeImport,
  type ConflictPolicy,
  type ImportJob,
  type ImportMode,
  type ImportPlan,
} from '@/data/knowledge_transfer';
import { listKnowledgeBases } from '@/data/knowledge_bases';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../utils/useToast';
import { ExportProgressBar, ExportStatusBadge } from './KnowledgeExportModal';

interface KnowledgeImportPackageModalProps {
  open: boolean;
  onClose: () => void;
}

type Phase = 'select' | 'preparing' | 'preflight' | 'running' | 'done';

const ACTIVE_IMPORT_STATUSES = new Set(['queued', 'importing', 'reindexing']);
const MODE_OPTIONS: Exclude<ImportMode, 'auto'>[] = ['restore_chunks', 'reparse'];
const POLICY_OPTIONS: ConflictPolicy[] = ['skip', 'overwrite', 'create_copy'];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function KnowledgeImportPackageModal({ open, onClose }: KnowledgeImportPackageModalProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>('select');
  const [file, setFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<ImportJob | null>(null);
  const [targetChoice, setTargetChoice] = useState<'new' | 'existing'>('new');
  const [targetKbId, setTargetKbId] = useState('');
  const [mode, setMode] = useState<ImportMode>('auto');
  const [policy, setPolicy] = useState<ConflictPolicy>('skip');
  const [overrides, setOverrides] = useState<Record<string, ConflictPolicy | ''>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [downloadBusy, setDownloadBusy] = useState(false);

  const kbsQuery = useQuery({
    queryKey: ['knowledge-bases'],
    queryFn: listKnowledgeBases,
    enabled: open,
  });
  const kbs = useMemo(() => kbsQuery.data ?? [], [kbsQuery.data]);

  useEffect(() => {
    if (!open) return;
    setPhase('select');
    setFile(null);
    setUploadProgress(0);
    setJobId(null);
    setJob(null);
    setTargetChoice('new');
    setTargetKbId('');
    setMode('auto');
    setPolicy('skip');
    setOverrides({});
    setBusy(false);
    setError('');
    setDownloadBusy(false);
  }, [open]);

  const activePolling = open && !!jobId && phase === 'running';
  const pollQuery = useQuery({
    queryKey: ['kb-import-job', jobId],
    queryFn: () => getKnowledgeImport(jobId as string),
    enabled: activePolling,
    refetchInterval: (query) => {
      const status = (query.state.data as ImportJob | undefined)?.status;
      return activePolling && status && ACTIVE_IMPORT_STATUSES.has(status) ? 2000 : false;
    },
  });

  useEffect(() => {
    const incoming = pollQuery.data;
    if (!incoming || incoming.id !== jobId) return;
    setJob(incoming);
    if (['completed', 'partial_failed', 'failed', 'cancelled', 'expired'].includes(incoming.status)) {
      setPhase('done');
      if (incoming.status === 'completed' || incoming.status === 'partial_failed') {
        void queryClient.invalidateQueries({ queryKey: ['knowledge-bases'] });
        void queryClient.invalidateQueries({ queryKey: ['knowledgeItems'] });
        void queryClient.invalidateQueries({ queryKey: ['knowledge-item-detail'] });
      }
    }
  }, [pollQuery.data, jobId, queryClient]);

  const plan = useMemo<ImportPlan | null>(() => {
    const raw = job?.plan as ImportPlan | undefined;
    return raw && Array.isArray(raw.items) ? raw : null;
  }, [job?.plan]);

  const resetForAnother = () => {
    setPhase('select');
    setFile(null);
    setUploadProgress(0);
    setJobId(null);
    setJob(null);
    setMode('auto');
    setOverrides({});
    setError('');
  };

  const requestTarget = (): string | null => (targetChoice === 'existing' ? targetKbId || null : null);

  const runPreflight = async (existingJobId: string | null = jobId) => {
    if (!existingJobId || busy) return;
    if (targetChoice === 'existing' && !targetKbId) {
      setError(t('kb.transfer.importSelectTarget'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const planned = await preflightKnowledgeImport(existingJobId, {
        targetKbId: requestTarget(),
        conflictPolicy: policy,
        mode,
      });
      setJobId(planned.id);
      setJob(planned);
      setPhase('preflight');
      setOverrides({});
      const nextPlan = planned.plan as ImportPlan;
      if (nextPlan?.availableModes && mode !== 'auto' && !nextPlan.availableModes.includes(mode)) {
        setMode('auto');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t('kb.transfer.preflightFailed');
      setError(message);
      toast(message, 'error');
      if (jobId) setPhase('preflight');
    } finally {
      setBusy(false);
    }
  };

  const handleFileSubmit = async () => {
    if (!file || busy) return;
    if (targetChoice === 'existing' && !targetKbId) {
      setError(t('kb.transfer.importSelectTarget'));
      return;
    }
    setBusy(true);
    setError('');
    setUploadProgress(0);
    setPhase('preparing');
    try {
      const uploaded = await uploadKnowledgeImport(file, setUploadProgress);
      setJobId(uploaded.id);
      setJob(uploaded);
      if (uploaded.status === 'failed') {
        throw new Error(uploaded.error || t('kb.transfer.preflightFailed'));
      }
      setPhase('preflight');
      // 上传成功后立即预检；setPhase 不影响显式传入的 jobId。
      setBusy(false);
      await runPreflightWithId(uploaded.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : t('kb.transfer.uploadFailed');
      setError(message);
      toast(message, 'error');
      setPhase(jobId ? 'preflight' : 'select');
    } finally {
      setBusy(false);
    }
  };

  // 上传返回的新 jobId 需要显式传入，避免闭包中的旧 jobId 为空。
  const runPreflightWithId = async (id: string) => {
    setBusy(true);
    setError('');
    try {
      const planned = await preflightKnowledgeImport(id, {
        targetKbId: requestTarget(),
        conflictPolicy: policy,
        mode,
      });
      setJobId(planned.id);
      setJob(planned);
      setPhase('preflight');
      setOverrides({});
    } catch (err) {
      const message = err instanceof Error ? err.message : t('kb.transfer.preflightFailed');
      setError(message);
      toast(message, 'error');
      setPhase('preflight');
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!jobId || busy || !plan) return;
    if (targetChoice === 'existing' && !targetKbId) {
      setError(t('kb.transfer.importSelectTarget'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const filteredOverrides: Record<string, ConflictPolicy> = {};
      Object.entries(overrides).forEach(([key, value]) => {
        if (value) filteredOverrides[key] = value;
      });
      const started = await commitKnowledgeImport(jobId, {
        targetKbId: requestTarget(),
        conflictPolicy: policy,
        mode,
        itemOverrides: filteredOverrides,
      });
      setJob(started);
      setPhase('running');
      if (started.status === 'failed') {
        setError(started.error || t('kb.transfer.importFailed'));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t('kb.transfer.commitFailed');
      setError(message);
      toast(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!jobId || busy) return;
    setBusy(true);
    try {
      const cancelled = await cancelKnowledgeImport(jobId);
      setJob(cancelled);
      setPhase('done');
    } catch (err) {
      toast(err instanceof Error ? err.message : t('kb.transfer.actionFailed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRetry = async () => {
    if (!jobId || busy) return;
    setBusy(true);
    setError('');
    try {
      const retried = await retryKnowledgeImport(jobId);
      setJob(retried);
      setPhase('running');
    } catch (err) {
      const message = err instanceof Error ? err.message : t('kb.transfer.actionFailed');
      setError(message);
      toast(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadErrors = async () => {
    if (!job || downloadBusy) return;
    setDownloadBusy(true);
    try {
      await downloadKnowledgeImportErrors(job.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : t('kb.transfer.downloadFailed'), 'error');
    } finally {
      setDownloadBusy(false);
    }
  };

  const viewKb = () => {
    const kbId = (job?.summary?.targetKbId as string | undefined) || job?.targetKbId;
    if (!kbId) return;
    onClose();
    navigate(`/knowledge-bases/${kbId}?tab=dataset`);
  };

  const summary = job?.summary ?? {};
  const failedCount = Number(summary.failed ?? 0);
  const targetKbName =
    kbs.find((kb) => kb.id === targetKbId)?.name ?? t('kb.transfer.targetNewDefault');

  const footer = (() => {
    if (phase === 'preflight') {
      return (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <UiButton
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--kb-text)]"
          >
            {t('kb.transfer.close')}
          </UiButton>
          <UiButton
            type="button"
            disabled={busy}
            onClick={() => void runPreflight()}
            className="inline-flex h-9 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--kb-text)] disabled:opacity-50"
          >
            {busy ? t('kb.transfer.working') : t('kb.transfer.rePreflight')}
          </UiButton>
          <UiButton
            type="button"
            disabled={busy || !plan}
            onClick={() => void handleCommit()}
            className="inline-flex h-9 items-center rounded-md border-none bg-[var(--color-accent)] px-3 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? t('kb.transfer.working') : t('kb.transfer.startImport')}
          </UiButton>
        </div>
      );
    }
    if (phase === 'running') {
      return (
        <div className="flex items-center justify-end gap-2">
          <UiButton
            type="button"
            disabled={busy}
            onClick={() => void handleCancel()}
            className="inline-flex h-9 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--color-danger)] disabled:opacity-50"
          >
            {t('kb.transfer.cancel')}
          </UiButton>
          <UiButton
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--kb-text)]"
          >
            {t('kb.transfer.close')}
          </UiButton>
        </div>
      );
    }
    if (phase === 'done') {
      const active = job ? ACTIVE_IMPORT_STATUSES.has(job.status) : false;
      const canRetry = job ? job.status === 'partial_failed' || job.status === 'failed' : false;
      const hasTarget = Boolean((summary.targetKbId as string | undefined) || job?.targetKbId);
      return (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!active && (
            <UiButton
              type="button"
              disabled={busy}
              onClick={resetForAnother}
              className="inline-flex h-9 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--kb-text)]"
            >
              {t('kb.transfer.importAnother')}
            </UiButton>
          )}
          {job?.hasErrorReport && !active && (
            <UiButton
              type="button"
              disabled={downloadBusy}
              onClick={() => void handleDownloadErrors()}
              className="inline-flex h-9 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--kb-text)]"
            >
              {t('kb.transfer.downloadErrors')}
            </UiButton>
          )}
          {canRetry && (
            <UiButton
              type="button"
              disabled={busy}
              onClick={() => void handleRetry()}
              className="inline-flex h-9 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--color-accent)]"
            >
              {t('kb.transfer.retryFailed')}
            </UiButton>
          )}
          {!active && hasTarget && job?.status !== 'failed' && (
            <UiButton
              type="button"
              onClick={viewKb}
              className="inline-flex h-9 items-center rounded-md border-none bg-[var(--color-accent)] px-3 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)]"
            >
              {t('kb.transfer.viewKnowledgeBase')}
            </UiButton>
          )}
          <UiButton
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-sm text-[var(--kb-text)]"
          >
            {t('kb.transfer.close')}
          </UiButton>
        </div>
      );
    }
    return (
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
          disabled={!file || busy}
          onClick={() => void handleFileSubmit()}
          className="inline-flex h-9 items-center rounded-md border-none bg-[var(--color-accent)] px-3 text-sm font-medium text-white hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? t('kb.transfer.working') : t('kb.transfer.uploadAndPreflight')}
        </UiButton>
      </div>
    );
  })();

  return (
    <MobileModal
      open={open}
      onClose={onClose}
      mode="sheet"
      size="xl"
      title={t('kb.transfer.importTitle')}
      footer={footer}
    >
      <div className="space-y-4 text-sm">
        {error && (
          <div role="alert" className="rounded-md border border-[var(--color-danger)]/30 bg-[var(--danger-10)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        {phase === 'select' && (
          <>
            <p className="text-xs leading-5 text-[var(--kb-muted)]">{t('kb.transfer.importIntro')}</p>
            <div
              className="rounded-lg border border-dashed border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] p-4 text-center"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                const dropped = event.dataTransfer.files?.[0];
                if (dropped) setFile(dropped);
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(event) => {
                  const selected = event.target.files?.[0] ?? null;
                  setFile(selected);
                  setError('');
                }}
              />
              <div className="text-sm text-[var(--kb-text)]">{t('kb.transfer.selectArchive')}</div>
              <div className="mt-1 text-xs text-[var(--kb-muted)]">{t('kb.transfer.dropHint')}</div>
              <UiButton
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-3 inline-flex h-8 items-center rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 text-xs text-[var(--kb-text)]"
              >
                {t('kb.transfer.chooseFile')}
              </UiButton>
              {file && (
                <div className="mt-2 text-xs text-[var(--color-accent)]">
                  {file.name} · {formatFileSize(file.size)}
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs text-[var(--kb-muted)]">
                <span className="block font-medium">{t('kb.transfer.targetLabel')}</span>
                <select
                  value={targetChoice}
                  onChange={(event) => setTargetChoice(event.target.value as 'new' | 'existing')}
                  className="h-9 w-full rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2 text-sm text-[var(--kb-text)]"
                >
                  <option value="new">{t('kb.transfer.targetNew')}</option>
                  <option value="existing">{t('kb.transfer.targetExisting')}</option>
                </select>
              </label>
              {targetChoice === 'existing' ? (
                <label className="space-y-1.5 text-xs text-[var(--kb-muted)]">
                  <span className="block font-medium">{t('kb.transfer.existingKbLabel')}</span>
                  <select
                    value={targetKbId}
                    onChange={(event) => setTargetKbId(event.target.value)}
                    className="h-9 w-full rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2 text-sm text-[var(--kb-text)]"
                  >
                    <option value="">{t('kb.transfer.selectKbPlaceholder')}</option>
                    {kbs.map((kb) => (
                      <option key={kb.id} value={kb.id}>
                        {kb.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-3 py-2 text-xs text-[var(--kb-muted)]">
                  {t('kb.transfer.targetNewHint')}
                </div>
              )}
              <label className="space-y-1.5 text-xs text-[var(--kb-muted)]">
                <span className="block font-medium">{t('kb.transfer.modeLabel')}</span>
                <select
                  value={mode}
                  onChange={(event) => setMode(event.target.value as ImportMode)}
                  className="h-9 w-full rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2 text-sm text-[var(--kb-text)]"
                >
                  <option value="auto">{t('kb.transfer.mode.auto')}</option>
                  <option value="restore_chunks">{t('kb.transfer.mode.restore_chunks')}</option>
                  <option value="reparse">{t('kb.transfer.mode.reparse')}</option>
                </select>
              </label>
              <label className="space-y-1.5 text-xs text-[var(--kb-muted)]">
                <span className="block font-medium">{t('kb.transfer.conflictLabel')}</span>
                <select
                  value={policy}
                  onChange={(event) => setPolicy(event.target.value as ConflictPolicy)}
                  className="h-9 w-full rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2 text-sm text-[var(--kb-text)]"
                >
                  {POLICY_OPTIONS.map((item) => (
                    <option key={item} value={item}>
                      {t(`kb.transfer.conflict.${item}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </>
        )}

        {phase === 'preparing' && (
          <div className="space-y-3 py-4">
            <div className="text-sm font-medium text-[var(--kb-text)]">
              {uploadProgress < 100 ? t('kb.transfer.uploading') : t('kb.transfer.preflighting')}
            </div>
            <ExportProgressBar percentage={uploadProgress} />
            <div className="text-xs text-[var(--kb-muted)]">
              {file?.name} · {uploadProgress}%
            </div>
          </div>
        )}

        {phase === 'preflight' && plan && (
          <>
            <div className="rounded-lg border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium text-[var(--kb-text)]">{plan.knowledgeBase.name}</div>
                <span className="text-xs text-[var(--kb-muted)]">
                  {t('kb.transfer.packageMeta', {
                    items: plan.counts.items,
                    chunks: plan.counts.chunks,
                    assets: plan.counts.assets,
                  })}
                </span>
              </div>
              {plan.knowledgeBase.description && (
                <p className="mt-1 text-xs leading-5 text-[var(--kb-muted)]">{plan.knowledgeBase.description}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--kb-muted)]">
                <span>
                  {t('kb.transfer.embedModel')}: {plan.resolvedEmbedModel || '—'}
                </span>
                {plan.exportedAt && (
                  <span>
                    {t('kb.transfer.exportedAt')}: {new Date(plan.exportedAt).toLocaleString()}
                  </span>
                )}
                <span>{t('kb.transfer.targetLabel')}: {targetKbName}</span>
              </div>
            </div>

            {plan.warnings.length > 0 && (
              <div className="rounded-lg border border-[var(--color-warning,#b26a00)]/30 bg-[var(--color-warning-soft,#fff4e5)] p-3">
                <div className="mb-1 text-xs font-medium text-[var(--color-warning,#b26a00)]">
                  {t('kb.transfer.warningsTitle')}
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs leading-5 text-[var(--kb-text)]">
                  {plan.warnings.map((warning, index) => (
                    <li key={`${warning.code}-${index}`}>{warning.message}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs text-[var(--kb-muted)]">
                <span className="block font-medium">{t('kb.transfer.targetLabel')}</span>
                <select
                  value={targetChoice}
                  onChange={(event) => setTargetChoice(event.target.value as 'new' | 'existing')}
                  className="h-9 w-full rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2 text-sm text-[var(--kb-text)]"
                >
                  <option value="new">{t('kb.transfer.targetNew')}</option>
                  <option value="existing">{t('kb.transfer.targetExisting')}</option>
                </select>
              </label>
              {targetChoice === 'existing' && (
                <label className="space-y-1.5 text-xs text-[var(--kb-muted)]">
                  <span className="block font-medium">{t('kb.transfer.existingKbLabel')}</span>
                  <select
                    value={targetKbId}
                    onChange={(event) => setTargetKbId(event.target.value)}
                    className="h-9 w-full rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2 text-sm text-[var(--kb-text)]"
                  >
                    <option value="">{t('kb.transfer.selectKbPlaceholder')}</option>
                    {kbs.map((kb) => (
                      <option key={kb.id} value={kb.id}>
                        {kb.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="space-y-1.5 text-xs text-[var(--kb-muted)]">
                <span className="block font-medium">{t('kb.transfer.modeLabel')}</span>
                <div className="flex flex-wrap gap-3 py-2">
                  <label className="flex cursor-pointer items-center gap-1.5 text-sm text-[var(--kb-text)]">
                    <input
                      type="radio"
                      name="kb-import-mode"
                      checked={mode === 'auto'}
                      onChange={() => setMode('auto')}
                      className="accent-[var(--color-accent)]"
                    />
                    {t('kb.transfer.mode.auto')}
                  </label>
                  {MODE_OPTIONS.map((item) => {
                    const available = plan.availableModes.includes(item);
                    return (
                      <label
                        key={item}
                        className={`flex items-center gap-1.5 text-sm ${
                          available ? 'cursor-pointer text-[var(--kb-text)]' : 'cursor-not-allowed text-[var(--kb-muted)] opacity-50'
                        }`}
                        title={t(`kb.transfer.modeHint.${item}`)}
                      >
                        <input
                          type="radio"
                          name="kb-import-mode"
                          disabled={!available}
                          checked={mode === item}
                          onChange={() => setMode(item)}
                          className="accent-[var(--color-accent)]"
                        />
                        {t(`kb.transfer.mode.${item}`)}
                      </label>
                    );
                  })}
                </div>
                <p className="text-xs leading-5 text-[var(--kb-muted)]">
                  {t(`kb.transfer.modeHint.${mode}`)}
                </p>
              </div>
              <label className="space-y-1.5 text-xs text-[var(--kb-muted)]">
                <span className="block font-medium">{t('kb.transfer.conflictLabel')}</span>
                <select
                  value={policy}
                  onChange={(event) => setPolicy(event.target.value as ConflictPolicy)}
                  className="h-9 w-full rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2 text-sm text-[var(--kb-text)]"
                >
                  {POLICY_OPTIONS.map((item) => (
                    <option key={item} value={item}>
                      {t(`kb.transfer.conflict.${item}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {plan.conflicts.length > 0 && (
              <div className="rounded-lg border border-[var(--kb-card-border)] p-3">
                <div className="mb-2 text-xs font-medium text-[var(--kb-text)]">
                  {t('kb.transfer.conflictsTitle', { count: plan.conflicts.length })}
                </div>
                <div className="max-h-44 space-y-2 overflow-y-auto">
                  {plan.conflicts.map((conflict) => (
                    <div
                      key={conflict.sourceItemId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[var(--color-surface-hover)] px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1 text-xs">
                        <div className="truncate font-medium text-[var(--kb-text)]">{conflict.newName}</div>
                        <div className="truncate text-[var(--kb-muted)]">
                          {t('kb.transfer.conflictExisting', { name: conflict.existingName })}
                        </div>
                      </div>
                      <select
                        aria-label={t('kb.transfer.itemActionLabel', { name: conflict.newName })}
                        value={overrides[conflict.sourceItemId] ?? ''}
                        onChange={(event) =>
                          setOverrides((prev) => ({
                            ...prev,
                            [conflict.sourceItemId]: event.target.value as ConflictPolicy | '',
                          }))
                        }
                        className="h-8 rounded-md border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] px-2 text-xs text-[var(--kb-text)]"
                      >
                        <option value="">{t('kb.transfer.followPolicy')}</option>
                        {POLICY_OPTIONS.map((item) => (
                          <option key={item} value={item}>
                            {t(`kb.transfer.conflict.${item}`)}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {plan.items.length > 0 && (
              <div>
                <div className="mb-1.5 text-xs font-medium text-[var(--kb-muted)]">
                  {t('kb.transfer.itemPreview', { count: plan.items.length })}
                </div>
                <div className="max-h-32 space-y-1 overflow-y-auto rounded-md border border-[var(--kb-card-border)] p-2 text-xs">
                  {plan.items.slice(0, 50).map((item) => (
                    <div key={item.sourceItemId} className="flex items-center justify-between gap-2">
                      <span className="truncate text-[var(--kb-text)]">{item.name}</span>
                      <span className="shrink-0 text-[var(--kb-muted)]">
                        {item.hasAsset ? t('kb.transfer.hasAsset') : t('kb.transfer.noAsset')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {(phase === 'running' || phase === 'done') && job && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[var(--kb-text)]">
                {job.filename}
              </span>
              <ExportStatusBadge status={job.status} />
            </div>
            {(ACTIVE_IMPORT_STATUSES.has(job.status) || job.status === 'uploaded' || job.status === 'planned') && (
              <div>
                <ExportProgressBar percentage={job.progress?.percentage ?? 0} />
                <div className="mt-1.5 text-xs text-[var(--kb-muted)]">{job.progress?.message}</div>
              </div>
            )}
            {job.error && (
              <div className="rounded-md border border-[var(--color-danger)]/30 bg-[var(--danger-10)] px-3 py-2 text-xs text-[var(--color-danger)]">
                {job.error}
              </div>
            )}
            {Object.keys(job.summary ?? {}).length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {(['created', 'overwritten', 'skipped', 'failed', 'total'] as const).map((key) => (
                  <div
                    key={key}
                    className="rounded-lg border border-[var(--kb-card-border)] bg-[var(--kb-card-bg)] p-2.5 text-center"
                  >
                    <div className="text-lg font-semibold text-[var(--kb-text)]">
                      {Number(summary[key] ?? 0)}
                    </div>
                    <div className="text-xs text-[var(--kb-muted)]">
                      {t(`kb.transfer.summary.${key}`)}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {failedCount > 0 && job.status !== 'failed' && (
              <div className="text-xs text-[var(--color-warning,#b26a00)]">
                {t('kb.transfer.partialFailedHint', { count: failedCount })}
              </div>
            )}
          </div>
        )}
      </div>
    </MobileModal>
  );
}

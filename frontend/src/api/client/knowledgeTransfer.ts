import api from './instance';

export type ExportPreset = 'archive' | 'originals' | 'csv';
export type ExportStatus = 'queued' | 'running' | 'ready' | 'expired' | 'failed' | 'cancelled';
export type ConflictPolicy = 'skip' | 'overwrite' | 'create_copy';
export type ImportMode = 'auto' | 'restore_chunks' | 'reparse';
export type ImportStatus =
  | 'uploaded'
  | 'preflighting'
  | 'planned'
  | 'queued'
  | 'importing'
  | 'reindexing'
  | 'completed'
  | 'partial_failed'
  | 'failed'
  | 'cancelled'
  | 'expired';

export interface TransferProgress {
  stage: string;
  percentage: number;
  message: string;
  itemsDone?: number;
  itemsTotal?: number;
  chunksDone?: number;
}

export interface ExportJob {
  id: string;
  userId?: string;
  knowledgeBaseId: string;
  preset: ExportPreset;
  status: ExportStatus;
  options: Record<string, boolean>;
  progress: TransferProgress;
  counts: { items?: number; chunks?: number; qa?: number; assets?: number; files?: number };
  artifactSha256?: string | null;
  artifactSize?: number | null;
  hasArtifact: boolean;
  error?: string | null;
  createdAt: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  expiresAt?: string | null;
  updatedAt?: string | null;
}

export interface ExportCreatePayload {
  knowledgeBaseId: string;
  preset: ExportPreset;
  options?: {
    includeOriginals?: boolean;
    includeDisabledChunks?: boolean;
    includeQA?: boolean;
    includeFailedItems?: boolean;
  };
}

export interface ImportPlanWarning {
  code: string;
  message: string;
}

export interface ImportConflict {
  sourceItemId: string;
  existingItemId: string;
  existingName: string;
  newName: string;
  reason: string;
}

export interface ImportPlanItem {
  sourceItemId: string;
  name: string;
  format?: string | null;
  hasAsset: boolean;
  source: string;
  tags: string[];
}

export interface ImportPlan {
  exportId: string;
  schemaVersion: string;
  packageType: string;
  exportedAt?: string;
  source?: { app?: string; version?: string };
  knowledgeBase: {
    name: string;
    description: string;
    embedModel?: string | null;
    parserConfig?: Record<string, unknown>;
  };
  counts: { items: number; chunks: number; qa: number; assets: number };
  options?: Record<string, boolean>;
  extensions?: Record<string, unknown>;
  items: ImportPlanItem[];
  conflicts: ImportConflict[];
  warnings: ImportPlanWarning[];
  availableModes: Exclude<ImportMode, 'auto'>[];
  defaultMode: Exclude<ImportMode, 'auto'>;
  requestedMode?: ImportMode;
  resolvedEmbedModel?: string;
  targetKbId?: string | null;
  conflictPolicy: ConflictPolicy;
  checkedAt?: string;
}

export interface ImportJob {
  id: string;
  userId?: string;
  filename: string;
  packageSha256?: string | null;
  packageSize: number;
  status: ImportStatus;
  targetKbId?: string | null;
  plan: ImportPlan | Record<string, never>;
  options: Record<string, unknown>;
  progress: TransferProgress;
  summary: Record<string, unknown>;
  error?: string | null;
  hasErrorReport: boolean;
  retryCount: number;
  createdAt: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  expiresAt?: string | null;
  updatedAt?: string | null;
}

export interface PreflightPayload {
  targetKbId?: string | null;
  conflictPolicy?: ConflictPolicy;
  mode?: ImportMode;
}

export interface CommitPayload {
  targetKbId?: string | null;
  conflictPolicy?: ConflictPolicy;
  mode?: ImportMode;
  itemOverrides?: Record<string, ConflictPolicy>;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** 列出当前用户的导出任务；可按知识库过滤。 */
export async function listKnowledgeExports(kbId?: string): Promise<ExportJob[]> {
  const { data } = await api.get('/knowledge-exports', {
    params: kbId ? { kbId } : undefined,
  });
  return Array.isArray(data) ? data : [];
}

/** 创建异步导出任务。 */
export async function createKnowledgeExport(payload: ExportCreatePayload): Promise<ExportJob> {
  const { data } = await api.post('/knowledge-exports', payload);
  return data;
}

/** 查询单个导出任务进度。 */
export async function getKnowledgeExport(jobId: string): Promise<ExportJob> {
  const { data } = await api.get(`/knowledge-exports/${jobId}`);
  return data;
}

/** 取消排队中/运行中的导出任务。 */
export async function cancelKnowledgeExport(jobId: string): Promise<ExportJob> {
  const { data } = await api.post(`/knowledge-exports/${jobId}/cancel`);
  return data;
}

/** 删除导出记录（运行中会先取消）。 */
export async function deleteKnowledgeExport(
  jobId: string,
): Promise<{ deleted: boolean; cancelled?: boolean }> {
  const { data } = await api.delete(`/knowledge-exports/${jobId}`);
  return data;
}

/** 下载导出归档包（带认证 Cookie 的二进制请求）。 */
export async function downloadKnowledgeExport(jobId: string, filename: string): Promise<void> {
  const { data } = await api.get(`/knowledge-exports/${jobId}/download`, {
    responseType: 'blob',
    timeout: 0,
  });
  triggerDownload(data as Blob, filename);
}

/** 上传归档包，返回 uploaded 状态的任务。 */
export async function uploadKnowledgeImport(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<ImportJob> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await api.post('/knowledge-imports/uploads', form, {
    headers: { 'Content-Type': undefined },
    timeout: 0,
    onUploadProgress: (event) => {
      if (!onProgress) return;
      const total = event.total ?? file.size;
      if (total > 0) onProgress(Math.min(100, Math.round((event.loaded / total) * 100)));
    },
  });
  return data;
}

/** 只读预检归档包并生成冲突/警告/可用模式计划。 */
export async function preflightKnowledgeImport(
  jobId: string,
  payload: PreflightPayload = {},
): Promise<ImportJob> {
  const { data } = await api.post(`/knowledge-imports/${jobId}/preflight`, payload, {
    timeout: 120000,
  });
  return data;
}

/** 提交导入计划，异步执行内容导入与嵌入。 */
export async function commitKnowledgeImport(
  jobId: string,
  payload: CommitPayload = {},
): Promise<ImportJob> {
  const { data } = await api.post(`/knowledge-imports/${jobId}/commit`, payload);
  return data;
}

/** 列出当前用户的导入任务。 */
export async function listKnowledgeImports(): Promise<ImportJob[]> {
  const { data } = await api.get('/knowledge-imports');
  return Array.isArray(data) ? data : [];
}

/** 查询导入任务进度/结果。 */
export async function getKnowledgeImport(jobId: string): Promise<ImportJob> {
  const { data } = await api.get(`/knowledge-imports/${jobId}`);
  return data;
}

/** 取消运行中的导入任务。 */
export async function cancelKnowledgeImport(jobId: string): Promise<ImportJob> {
  const { data } = await api.post(`/knowledge-imports/${jobId}/cancel`);
  return data;
}

/** 重试失败/部分失败条目。 */
export async function retryKnowledgeImport(jobId: string): Promise<ImportJob> {
  const { data } = await api.post(`/knowledge-imports/${jobId}/retry`);
  return data;
}

/** 删除已完成/终态导入记录。 */
export async function deleteKnowledgeImport(jobId: string): Promise<{ deleted: boolean }> {
  const { data } = await api.delete(`/knowledge-imports/${jobId}`);
  return data;
}

/** 下载逐条错误报告（JSONL）。 */
export async function downloadKnowledgeImportErrors(
  jobId: string,
  filename = `import-errors-${jobId.slice(0, 8)}.jsonl`,
): Promise<void> {
  const { data } = await api.get(`/knowledge-imports/${jobId}/errors`, {
    responseType: 'blob',
    timeout: 0,
  });
  triggerDownload(data as Blob, filename);
}

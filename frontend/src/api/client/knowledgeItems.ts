import type { KnowledgeItemIndexResult, KnowledgeItem } from '../../types/knowledgeItems';
import api from './instance';

export interface KnowledgeItemListParams {
  sort_by?: 'usage_count' | 'updated_at' | 'name' | 'size' | 'created_at';
  order?: 'asc' | 'desc';
  page?: number;
  page_size?: number;
  knowledge_base_id?: string;
}

export async function listKnowledgeItems(params?: KnowledgeItemListParams): Promise<KnowledgeItem[]> {
  const { data } = await api.get('/knowledge-items', {
    params: { page: 1, page_size: 100, ...params },
  });
  return data.items;
}

export async function getKnowledgeItem(id: string): Promise<KnowledgeItem> {
  const { data } = await api.get(`/knowledge-items/${id}`);
  return data;
}

export async function uploadKnowledgeItem(
  file: File,
  name?: string,
  onProgress?: (percent: number) => void,
): Promise<KnowledgeItem> {
  const form = new FormData();
  form.append('file', file);
  if (name) form.append('name', name);
  const { data } = await api.post('/knowledge-items', form, {
    headers: { 'Content-Type': undefined },
    onUploadProgress: (event) => {
      if (!onProgress) return;
      const total = event.total ?? file.size;
      if (total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / total) * 100)));
      }
    },
  });
  return data;
}

export async function renameKnowledgeItem(
  knowledgeItemId: string,
  name: string,
): Promise<KnowledgeItem> {
  const { data } = await api.put(`/knowledge-items/${knowledgeItemId}`, undefined, {
    params: { name },
  });
  return data;
}

export async function deleteKnowledgeItem(
  knowledgeItemId: string,
): Promise<{ deleted: boolean }> {
  const { data } = await api.delete(`/knowledge-items/${knowledgeItemId}`);
  return data;
}

export async function indexKnowledgeItem(knowledgeItemId: string): Promise<KnowledgeItemIndexResult> {
  const { data } = await api.post(`/knowledge-items/${knowledgeItemId}/index`);
  return data;
}

export async function importUrl(
  url: string,
  name?: string,
): Promise<KnowledgeItem> {
  const { data } = await api.post(
    '/knowledge-items/import-url',
    { url, name },
    { timeout: 60000 },
  );
  return data;
}

export interface IndexProgress {
  stage: string | null;
  percentage: number;
  message: string;
}

export async function getIndexProgress(
  knowledgeItemId: string,
): Promise<IndexProgress> {
  const { data } = await api.get(`/knowledge-items/${knowledgeItemId}/progress`);
  return data;
}

export async function getIndexProgressBatch(
  knowledgeItemIds: string[],
): Promise<Record<string, IndexProgress>> {
  if (knowledgeItemIds.length === 0) return {};
  const { data } = await api.get('/knowledge-items/progress/batch', {
    params: { ids: knowledgeItemIds.join(',') },
  });
  return data.progress as Record<string, IndexProgress>;
}

export async function retryIndexKnowledgeItem(
  knowledgeItemId: string,
): Promise<{ retrying: boolean }> {
  const { data } = await api.post(`/knowledge-items/${knowledgeItemId}/retry-index`);
  return data;
}

export interface KnowledgeItemChunk {
  id?: string;
  enabled?: boolean;
  text: string;
  tags: string[];
  metadata: Record<string, unknown>;
}

export async function listKnowledgeItemChunks(knowledgeItemId: string): Promise<KnowledgeItemChunk[]> {
  const { data } = await api.get(`/knowledge-items/${knowledgeItemId}/chunks`);
  return data;
}

export async function addKnowledgeItemChunk(
  knowledgeItemId: string,
  text: string,
): Promise<KnowledgeItemChunk> {
  const { data } = await api.post(`/knowledge-items/${knowledgeItemId}/chunks`, { text });
  return data;
}

export async function updateKnowledgeItemChunk(
  knowledgeItemId: string,
  chunkId: string,
  text: string,
): Promise<KnowledgeItemChunk> {
  const { data } = await api.patch(`/knowledge-items/${knowledgeItemId}/chunks/${chunkId}`, {
    text,
  });
  return data;
}

export async function deleteKnowledgeItemChunk(
  knowledgeItemId: string,
  chunkId: string,
): Promise<void> {
  await api.delete(`/knowledge-items/${knowledgeItemId}/chunks/${chunkId}`);
}

export async function toggleKnowledgeItemChunk(
  knowledgeItemId: string,
  chunkId: string,
  enabled: boolean,
): Promise<void> {
  await api.post(`/knowledge-items/${knowledgeItemId}/chunks/${chunkId}/toggle`, { enabled });
}

export async function getKnowledgeItemContent(
  knowledgeItemId: string,
): Promise<{ content: string; truncated: boolean; knowledgeItemType: string }> {
  const { data } = await api.get(`/knowledge-items/${knowledgeItemId}/content`);
  return data;
}

export interface ParsePreviewChunk {
  index: number;
  text: string;
  tags: string[];
  metadata: Record<string, unknown>;
  length: number;
}

export interface ParsePreviewResult {
  total: number;
  truncated: boolean;
  textLength: number;
  chunkSize: number;
  overlap: number;
  chunkCondition: string;
  processingMode: string;
  chunks: ParsePreviewChunk[];
}

export interface ParsePreviewOptions {
  limit?: number;
  chunkSize?: number;
  overlap?: number;
  chunkCondition?: string;
  chunkLengthThreshold?: number;
  processingMode?: string;
  pdfEnhancedParsing?: boolean;
}

/** 数据预览：只解析分块，不嵌入、不落库（导入向导第 3 步）。 */
export async function previewKnowledgeItemParse(
  knowledgeItemId: string,
  options: ParsePreviewOptions = {},
): Promise<ParsePreviewResult> {
  const { data } = await api.post(
    `/knowledge-items/${knowledgeItemId}/parse-preview`,
    {
      limit: options.limit ?? 10,
      ...(options.chunkSize !== undefined && { chunkSize: options.chunkSize }),
      ...(options.overlap !== undefined && { overlap: options.overlap }),
      ...(options.chunkCondition !== undefined && {
        chunkCondition: options.chunkCondition,
      }),
      ...(options.chunkLengthThreshold !== undefined && {
        chunkLengthThreshold: options.chunkLengthThreshold,
      }),
      ...(options.processingMode !== undefined && {
        processingMode: options.processingMode,
      }),
      ...(options.pdfEnhancedParsing !== undefined && {
        pdfEnhancedParsing: options.pdfEnhancedParsing,
      }),
    },
    { timeout: 120000 },
  );
  return data;
}

export async function touchKnowledgeItem(knowledgeItemId: string): Promise<KnowledgeItem> {
  const { data } = await api.post(`/knowledge-items/${knowledgeItemId}/touch`);
  return data;
}

export async function downloadKnowledgeItemFile(
  knowledgeItemId: string,
  fileName: string,
): Promise<void> {
  const resp = await api.get(`/knowledge-items/${knowledgeItemId}/file`, {
    responseType: 'blob',
  });
  const blob = resp.data as Blob;
  // 尝试从 Content-Disposition 取文件名，兜底用传入的 fileName
  const disposition: string | undefined = (
    resp.headers as Record<string, string>
  )?.['content-disposition'];
  let outName = fileName;
  if (disposition) {
    const m =
      /filename="([^"]+)"/.exec(disposition) ||
      /filename=([^;]+)/.exec(disposition);
    if (m?.[1]) {
      try {
        outName = decodeURIComponent(m[1].replace(/"/g, '').trim());
      } catch {
        // 文件名含非法转义序列（如 "100%.md" 中的裸 %）时
        // decodeURIComponent 抛 URIError——回退到传入的 fileName。
        outName = fileName;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = outName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function setKnowledgeItemTags(
  knowledgeItemId: string,
  tags: string[],
): Promise<KnowledgeItem> {
  const { data } = await api.put(`/knowledge-items/${knowledgeItemId}/tags`, { tags });
  return data;
}

export interface QAPair {
  question: string;
  answer: string;
}

export async function addQaChunks(
  knowledgeItemId: string,
  pairs: QAPair[],
): Promise<{ created: number }> {
  const { data } = await api.post(`/knowledge-items/${knowledgeItemId}/chunks/batch-qa`, {
    pairs,
  });
  return data;
}

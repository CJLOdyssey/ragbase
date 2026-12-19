import type { KnowledgeItemIndexResult, KnowledgeItem } from '../../types/knowledgeItems';
import api from './instance';

export interface KnowledgeItemListParams {
  sort_by?: 'usage_count' | 'updated_at' | 'name' | 'size' | 'created_at';
  order?: 'asc' | 'desc';
  page?: number;
  page_size?: number;
  knowledge_base_id?: string;
}

/** 获取知识条目列表；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function listKnowledgeItems(params?: KnowledgeItemListParams): Promise<KnowledgeItem[]> {
  const pageSize = params?.page_size ?? 100;
  let page = params?.page ?? 1;
  const all: KnowledgeItem[] = [];
  for (let guard = 0; guard < 100; guard += 1) {
    const { data } = await api.get('/knowledge-items', {
      params: { ...params, page, page_size: pageSize },
    });
    const items = Array.isArray(data.items) ? data.items : [];
    all.push(...items);
    const total = typeof data.total === 'number' ? data.total : all.length;
    if (all.length >= total || items.length < pageSize) break;
    page += 1;
  }
  return all;
}

/** 获取知识条目详情；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function getKnowledgeItem(id: string): Promise<KnowledgeItem> {
  const { data } = await api.get(`/knowledge-items/${id}`);
  return data;
}

/** 上传知识条目；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function uploadKnowledgeItem(
  file: File,
  name?: string,
  onProgress?: (percent: number) => void,
  knowledgeBaseId?: string,
): Promise<KnowledgeItem> {
  const form = new FormData();
  form.append('file', file);
  if (name) form.append('name', name);
  // 归属与上传同一请求原子完成，避免两步失败留下未分类条目。
  if (knowledgeBaseId) form.append('knowledge_base_id', knowledgeBaseId);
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

/** 重命名知识条目；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function renameKnowledgeItem(
  knowledgeItemId: string,
  name: string,
): Promise<KnowledgeItem> {
  const { data } = await api.put(`/knowledge-items/${knowledgeItemId}`, undefined, {
    params: { name },
  });
  return data;
}

/** 删除知识条目；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function deleteKnowledgeItem(
  knowledgeItemId: string,
): Promise<{ deleted: boolean }> {
  const { data } = await api.delete(`/knowledge-items/${knowledgeItemId}`);
  return data;
}

/** 本次索引携带的解析参数；不传则按知识库默认参数索引（不写库）。 */
export interface IndexParseOptions extends ParseAdvancedOptions {
  chunkSize?: number;
  overlap?: number;
  chunkCondition?: 'length' | 'model_pct' | 'force';
  chunkLengthThreshold?: number;
  processingMode?: 'chunk' | 'qa';
  pdfEnhancedParsing?: boolean;
}

/** 重建条目索引；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function indexKnowledgeItem(
  knowledgeItemId: string,
  options?: IndexParseOptions,
): Promise<KnowledgeItemIndexResult> {
  const url = `/knowledge-items/${knowledgeItemId}/index`;
  // 不带参数时不发请求体：服务端按知识库默认参数索引（列表页重建/重试）。
  const { data } = options
    ? await api.post(url, options)
    : await api.post(url);
  return data;
}

/** URL 导入知识条目；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function importUrl(
  url: string,
  name?: string,
  knowledgeBaseId?: string,
): Promise<KnowledgeItem> {
  const { data } = await api.post(
    '/knowledge-items/import-url',
    {
      url,
      name,
      ...(knowledgeBaseId && { knowledge_base_id: knowledgeBaseId }),
    },
    { timeout: 60000 },
  );
  return data;
}

export interface IndexProgress {
  stage: string | null;
  percentage: number;
  message: string;
}

/** 获取索引进度；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function getIndexProgress(
  knowledgeItemId: string,
): Promise<IndexProgress> {
  const { data } = await api.get(`/knowledge-items/${knowledgeItemId}/progress`);
  return data;
}

/** 批量获取索引进度；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function getIndexProgressBatch(
  knowledgeItemIds: string[],
): Promise<Record<string, IndexProgress>> {
  if (knowledgeItemIds.length === 0) return {};
  const { data } = await api.get('/knowledge-items/progress/batch', {
    params: { ids: knowledgeItemIds.join(',') },
  });
  return data.progress as Record<string, IndexProgress>;
}

/** 重试条目索引；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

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

/** 分页获取分块列表；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function listKnowledgeItemChunks(
  knowledgeItemId: string,
  params?: { limit?: number; offset?: number },
): Promise<KnowledgeItemChunk[]> {
  const { data } = await api.get(`/knowledge-items/${knowledgeItemId}/chunks`, { params });
  return data;
}

/** 逐页拉取全部分块（详情页统计/搜索/导出需要完整数据，不受单页 200 条上限截断）。 */

export async function listAllKnowledgeItemChunks(
  knowledgeItemId: string,
): Promise<KnowledgeItemChunk[]> {
  const pageSize = 500;
  const maxPages = 100;
  const all: KnowledgeItemChunk[] = [];
  let offset = 0;
  for (let page = 0; page < maxPages; page += 1) {
    const batch = await listKnowledgeItemChunks(knowledgeItemId, {
      limit: pageSize,
      offset,
    });
    all.push(...batch);
    if (batch.length < pageSize) break;
    offset += batch.length;
  }
  return all;
}

/** 新增知识条目分块；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function addKnowledgeItemChunk(
  knowledgeItemId: string,
  text: string,
): Promise<KnowledgeItemChunk> {
  const { data } = await api.post(`/knowledge-items/${knowledgeItemId}/chunks`, { text });
  return data;
}

/** 更新分块；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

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

/** 删除分块；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function deleteKnowledgeItemChunk(
  knowledgeItemId: string,
  chunkId: string,
): Promise<void> {
  await api.delete(`/knowledge-items/${knowledgeItemId}/chunks/${chunkId}`);
}

/** 启用/停用分块；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function toggleKnowledgeItemChunk(
  knowledgeItemId: string,
  chunkId: string,
  enabled: boolean,
): Promise<void> {
  await api.post(`/knowledge-items/${knowledgeItemId}/chunks/${chunkId}/toggle`, { enabled });
}

/** 获取条目原文内容；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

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
  /** 解析引擎标签（如 pdf-ocr / docx+image-ocr），用于预览页展示解析来源。 */
  parseEngine?: string;
  chunks: ParsePreviewChunk[];
}

/** 自定义分块与索引增强相关的可选字段（预览与索引两处共用）。 */
export interface ParseAdvancedOptions {
  titleIndex?: boolean;
  autoSuppIndex?: boolean;
  imageIndex?: boolean;
  paramMode?: 'default' | 'custom';
  chunkMode?: 'paragraph' | 'length' | 'delimiter';
  paragraphDetect?: 'auto' | 'off' | 'force';
  maxParagraphDepth?: number;
  maxChunkSize?: number;
  delimiterPreset?: string;
  delimiterCustom?: string;
  indexSize?: number;
  qaPrompt?: string;
}

export interface ParsePreviewOptions extends ParseAdvancedOptions {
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
      ...(options.titleIndex !== undefined && { titleIndex: options.titleIndex }),
      ...(options.autoSuppIndex !== undefined && {
        autoSuppIndex: options.autoSuppIndex,
      }),
      ...(options.imageIndex !== undefined && { imageIndex: options.imageIndex }),
      ...(options.paramMode !== undefined && { paramMode: options.paramMode }),
      ...(options.chunkMode !== undefined && { chunkMode: options.chunkMode }),
      ...(options.paragraphDetect !== undefined && {
        paragraphDetect: options.paragraphDetect,
      }),
      ...(options.maxParagraphDepth !== undefined && {
        maxParagraphDepth: options.maxParagraphDepth,
      }),
      ...(options.maxChunkSize !== undefined && {
        maxChunkSize: options.maxChunkSize,
      }),
      ...(options.delimiterPreset !== undefined && {
        delimiterPreset: options.delimiterPreset,
      }),
      ...(options.delimiterCustom !== undefined && {
        delimiterCustom: options.delimiterCustom,
      }),
      ...(options.indexSize !== undefined && { indexSize: options.indexSize }),
      ...(options.qaPrompt !== undefined && { qaPrompt: options.qaPrompt }),
    },
    { timeout: 120000 },
  );
  return data;
}

/** 刷新条目时间戳；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function touchKnowledgeItem(knowledgeItemId: string): Promise<KnowledgeItem> {
  const { data } = await api.post(`/knowledge-items/${knowledgeItemId}/touch`);
  return data;
}

/** 下载条目文件；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */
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

/** 设置条目标签；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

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

/** 批量追加问答对分块；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function addQaChunks(
  knowledgeItemId: string,
  pairs: QAPair[],
): Promise<{ created: number }> {
  const { data } = await api.post(`/knowledge-items/${knowledgeItemId}/chunks/batch-qa`, {
    pairs,
  });
  return data;
}

/**
 * 导出分块 XLSX（后端生成，q/a 两列）并触发浏览器下载。
 * 与 FastGPT 的「导出分块」单按钮行为一致，不再弹格式下拉菜单。
 */
export async function exportKnowledgeItemChunks(
  knowledgeItemId: string,
  fileName: string,
): Promise<void> {
  const { data } = await api.get(`/knowledge-items/${knowledgeItemId}/export`, {
    responseType: 'blob',
  });
  const blob = new Blob([data], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stem = fileName.replace(/\.[^.]+$/, '') || 'chunks';
  a.href = url;
  a.download = `${stem}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

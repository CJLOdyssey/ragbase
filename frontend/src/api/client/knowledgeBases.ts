import api from './instance';

export interface KbParserConfig {
  chunk_size: number;
  overlap: number;
  contextual_retrieval?: boolean;
  /** 知识库头像：emoji、图片 URL 或前端压缩后的 data URL。 */
  avatar?: string | null;
  /** 语言模型；空值表示跟随对话模型。 */
  text_model?: string | null;
  /** 图片理解模型；空值表示未配置。 */
  image_model?: string | null;
  /** 详情页展示开关：将标题加入索引（当前仅存储 + 展示）。 */
  title_index?: boolean;
  /** 详情页展示开关：图片索引（当前仅存储 + 展示）。 */
  image_index?: boolean;
  /** 详情页展示开关：自动生成补充索引（当前仅存储 + 展示）。 */
  auto_supp_index?: boolean;
  /** PDF 增强解析：显式走 OCR（影响索引结果）。 */
  pdf_enhanced_parsing?: boolean;
  /** 处理方式：分块存储 / 问答对提取（影响索引结果）。 */
  processing_mode?: 'chunk' | 'qa';
  /** 分块条件：原文长度阈值 / 模型上下文 70% / 强制分块。 */
  chunk_condition?: 'length' | 'model_pct' | 'force';
  /** 分块条件的长度阈值（chunk_condition = length 时生效）。 */
  chunk_length_threshold?: number;
  /** 分块处理参数：默认 / 自定义。 */
  param_mode?: 'default' | 'custom';
  /** 自定义分块模式：按段落 / 按长度 / 按指定分割符。 */
  chunk_mode?: 'paragraph' | 'length' | 'delimiter';
  /** 模型识别段落：自动 / 禁用 / 强制处理。 */
  paragraph_detect?: 'auto' | 'off' | 'force';
  max_paragraph_depth?: number;
  max_chunk_size?: number;
  delimiter_preset?: string;
  delimiter_custom?: string;
  index_size?: number;
  qa_prompt?: string;
}

export interface KnowledgeBase {
  id: string;
  name: string;
  description: string;
  embedModel?: string | null;
  parserConfig?: KbParserConfig | null;
  knowledgeItemCount?: number;
  createdAt: string;
  updatedAt: string;
}

/** 面向前端的 KbParserConfig 的 camelCase 形式。 */
export interface ParserConfigForm {
  chunkSize: number;
  overlap: number;
  contextualRetrieval?: boolean;
  avatar?: string | null;
  textModel?: string | null;
  imageModel?: string | null;
  titleIndex?: boolean;
  imageIndex?: boolean;
  autoSuppIndex?: boolean;
  pdfEnhancedParsing?: boolean;
  processingMode?: 'chunk' | 'qa';
  chunkCondition?: 'length' | 'model_pct' | 'force';
  chunkLengthThreshold?: number;
}

function toBackendConfig(c: ParserConfigForm): KbParserConfig {
  return {
    chunk_size: c.chunkSize,
    overlap: c.overlap,
    contextual_retrieval: c.contextualRetrieval,
    ...(c.avatar !== undefined ? { avatar: c.avatar || null } : {}),
    ...(c.textModel !== undefined ? { text_model: c.textModel || null } : {}),
    ...(c.imageModel !== undefined
      ? { image_model: c.imageModel || null }
      : {}),
    ...(c.titleIndex !== undefined ? { title_index: c.titleIndex } : {}),
    ...(c.imageIndex !== undefined ? { image_index: c.imageIndex } : {}),
    ...(c.autoSuppIndex !== undefined
      ? { auto_supp_index: c.autoSuppIndex }
      : {}),
    ...(c.pdfEnhancedParsing !== undefined
      ? { pdf_enhanced_parsing: c.pdfEnhancedParsing }
      : {}),
    ...(c.processingMode !== undefined
      ? { processing_mode: c.processingMode }
      : {}),
    ...(c.chunkCondition !== undefined
      ? { chunk_condition: c.chunkCondition }
      : {}),
    ...(c.chunkLengthThreshold !== undefined
      ? { chunk_length_threshold: c.chunkLengthThreshold }
      : {}),
  };
}

/** 获取知识库列表；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function listKnowledgeBases(): Promise<KnowledgeBase[]> {
  const { data } = await api.get('/knowledge-bases');
  return data;
}

/** 获取知识库详情；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function getKnowledgeBase(id: string): Promise<KnowledgeBase> {
  const { data } = await api.get(`/knowledge-bases/${id}`);
  return data;
}

/** 新建知识库；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function createKnowledgeBase(
  name: string,
  description: string,
  embedModel: string,
  parserConfig?: ParserConfigForm,
): Promise<KnowledgeBase> {
  const { data } = await api.post('/knowledge-bases', {
    name,
    description,
    embedModel,
    ...(parserConfig && { parserConfig: toBackendConfig(parserConfig) }),
  });
  return data;
}

/** 更新知识库；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function updateKnowledgeBase(
  id: string,
  name: string,
  description: string,
  embedModel?: string | null,
  parserConfig?: ParserConfigForm,
): Promise<KnowledgeBase> {
  const { data } = await api.put(`/knowledge-bases/${id}`, {
    name,
    description,
    ...(embedModel != null && embedModel !== '' ? { embedModel } : {}),
    ...(parserConfig && { parserConfig: toBackendConfig(parserConfig) }),
  });
  return data;
}

/** 只更新解析参数（导入向导第 2 步）：不动名称/描述/嵌入模型。 */
export async function updateKbParserConfig(
  id: string,
  parserConfig: ParserConfigForm,
): Promise<KnowledgeBase> {
  const { data } = await api.put(`/knowledge-bases/${id}`, {
    parserConfig: toBackendConfig(parserConfig),
  });
  return data;
}

/** 删除知识库；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function deleteKnowledgeBase(id: string): Promise<void> {
  await api.delete(`/knowledge-bases/${id}`);
}

/** 将知识条目划入指定知识库；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function assignKnowledgeItemToKb(
  knowledgeItemId: string,
  kbId: string | null,
): Promise<void> {
  await api.post(`/knowledge-items/${knowledgeItemId}/assign-kb`, {
    knowledge_base_id: kbId,
  });
}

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
  };
}

export async function listKnowledgeBases(): Promise<KnowledgeBase[]> {
  const { data } = await api.get('/knowledge-bases');
  return data;
}

export async function getKnowledgeBase(id: string): Promise<KnowledgeBase> {
  const { data } = await api.get(`/knowledge-bases/${id}`);
  return data;
}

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

export async function deleteKnowledgeBase(id: string): Promise<void> {
  await api.delete(`/knowledge-bases/${id}`);
}

export async function assignKnowledgeItemToKb(
  knowledgeItemId: string,
  kbId: string | null,
): Promise<void> {
  await api.post(`/knowledge-items/${knowledgeItemId}/assign-kb`, {
    knowledge_base_id: kbId,
  });
}

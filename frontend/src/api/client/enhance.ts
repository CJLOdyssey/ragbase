import api from './instance';

export interface EnhanceRequest {
  text: string;
  /** 用于改写的对话模型 id；缺省由后端取默认模型 */
  model?: string;
}

export interface EnhanceResponse {
  text: string;
}

/**
 * 把口语化输入改写为更清晰的提问。
 * 后端未提供该端点时返回 404，调用方需保留原文并提示，不得伪造结果。
 */
export async function enhancePrompt(
  req: EnhanceRequest,
): Promise<EnhanceResponse> {
  const { data } = await api.post('/prompt/enhance', req);
  return data;
}

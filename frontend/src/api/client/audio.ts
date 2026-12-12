import api from './instance';

export interface SpeechRequest {
  key_id?: string;
  model: string;
  input: string;
  voice?: string;
  speed?: number;
  response_format?: 'mp3' | 'opus' | 'aac' | 'flac' | 'wav' | 'pcm';
}

export interface TranscriptionRequest {
  key_id?: string;
  model: string;
  file: File;
  language?: string;
  prompt?: string;
}

/** 语音合成；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function synthesizeSpeech(
  payload: SpeechRequest,
): Promise<{ blob: Blob; contentType: string }> {
  const { data, headers } = await api.post('/audio/speech', payload, {
    responseType: 'blob',
    timeout: 120000,
  });
  return {
    blob: data as Blob,
    contentType:
      (headers['content-type'] as string | undefined) || 'audio/mpeg',
  };
}

/** 语音转写；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function transcribeAudio(
  payload: TranscriptionRequest,
): Promise<{ text: string }> {
  const form = new FormData();
  form.append('file', payload.file);
  form.append('model', payload.model);
  if (payload.key_id) form.append('key_id', payload.key_id);
  if (payload.language) form.append('language', payload.language);
  if (payload.prompt) form.append('prompt', payload.prompt);

  const { data } = await api.post('/audio/transcriptions', form, {
    // 覆盖实例默认的 application/json，让 axios 走 FormData 分支并自动带 boundary。
    headers: { 'Content-Type': undefined },
    timeout: 120000,
  });
  return data as { text: string };
}

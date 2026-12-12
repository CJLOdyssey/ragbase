import api from './instance';

export interface Attachment {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  session_id?: string | null;
  run_id?: string | null;
  has_extracted_text: boolean;
  created_at: string;
}

/**
 * 上传单个文件。session_id 可选：会话前上传（在会话建立前，
 * 首条消息携带文件）按用户作用域存储，并在提交消息时绑定到该运行。
 */
export async function uploadAttachment(
  file: File,
  session_id?: string | null,
  run_id?: string | null,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<Attachment> {
  const form = new FormData();
  form.append('file', file);
  if (session_id) form.append('session_id', session_id);
  if (run_id) form.append('run_id', run_id);
  const { data } = await api.post('/attachments', form, {
    // 覆盖实例默认的 application/json：否则 axios 会把 FormData 序列化成
    // JSON 字符串（{"file":{}}），后端 multipart 解析 422。置 undefined 让
    // axios 走 FormData 分支自动设置 multipart boundary。
    headers: { 'Content-Type': undefined },
    onUploadProgress: (e) => {
      if (onProgress && e.total)
        onProgress(Math.round((e.loaded / e.total) * 100));
    },
    signal,
  });
  return data;
}

/** 删除附件；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function deleteAttachment(attachmentId: string): Promise<void> {
  await api.delete(`/attachments/${attachmentId}`);
}

/**
 * 输入组件系统的共享类型。
 *
 * 所有与输入相关的组件和钩子都依赖这单一文件，
 * 而非相互导入 —— 零循环依赖。
 */

// ── Model ──

export interface ModelOption {
  id: string;
  label: string;
  provider: string;
  status?: 'deprecated' | 'sunset';
}

// ── Command ──

export interface CommandOption {
  id: string;
  name: string;
  description?: string;
  source?: 'local' | 'assistant';
}

// ── File / Attachment ──

/**
 * 附加到消息的文件。选中后立即开始上传 ——
 * `status` 跟踪进行中的上传（'uploading' → 'done'），
 * `attachmentId` 保存已发送消息所引用的服务端 id。
 */
export interface AttachedFile {
  id: string;
  name: string;
  size: number;
  type: string;
  file?: File;
  status?: 'uploading' | 'done' | 'error';
  progress?: number;
  attachmentId?: string;
}

export interface FileRejection {
  file: File;
  reason: 'size_exceeded' | 'type_denied';
}

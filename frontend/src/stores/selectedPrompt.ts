/**
 * 选中的聊天角色提示词 —— 以 localStorage 为单一数据源。
 * 沿用所选模型的模式：选择器 UI 写入此处，
 * 提交路径读取此处；无需 React state 跨越组件树。
 */
export const PROMPT_STORAGE_KEY = 'ragbase-selected-prompt';

export function readSelectedPromptId(): string | undefined {
  try {
    return localStorage.getItem(PROMPT_STORAGE_KEY) || undefined;
  } catch {
    return undefined;
  }
}

export function writeSelectedPromptId(id: string | null): void {
  try {
    if (id) localStorage.setItem(PROMPT_STORAGE_KEY, id);
    else localStorage.removeItem(PROMPT_STORAGE_KEY);
  } catch {
    // 存储不可用 —— 选择仅在当前会话生效
  }
}

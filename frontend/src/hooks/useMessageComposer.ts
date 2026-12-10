import { useCallback, useRef, useState } from 'react';
import type * as React from 'react';
import { validateInput } from '../utils/validation';

interface UseMessageComposerOptions {
  /** 外部提交处理器 —— 接收经过净化的文本；返回 false 表示拒绝提交（保留输入） */
  onSend: (text: string) => boolean | void;
  /** 允许的最大字符数 */
  maxLength?: number;
  /** 发送模式：'enter' = Enter 发送，'ctrl-enter' = Ctrl+Enter 发送 */
  sendMode?: 'enter' | 'ctrl-enter';
}

interface UseMessageComposerReturn {
  value: string;
  setValue: (v: string) => void;
  submit: () => boolean;
  handleKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  /** 当输入包含非空白内容时为 true */
  hasContent: boolean;
  charCount: number;
  maxLength: number;
}

/**
 * 自包含的消息输入状态机。
 *
 * 所有输入状态都置于此处 —— 每次按键都不会导致父组件重新渲染。
 * 使用 ref 在回调中始终读取最新值，避免闭包陈旧问题。
 */
export function useMessageComposer({
  onSend,
  maxLength = 10000,
  sendMode = 'enter',
}: UseMessageComposerOptions): UseMessageComposerReturn {
  const [value, setValue] = useState('');
  const valueRef = useRef(value);
  // 渲染期间保持 ref 同步 —— 有意为之，避免回调闭包过期
  valueRef.current = value; // eslint-disable-line react-hooks/refs

  const hasContent = value.trim().length > 0;
  const charCount = value.length;

  const submit = useCallback((): boolean => {
    const text = valueRef.current;
    const { valid, sanitized } = validateInput(text);
    if (!valid) {
      // 总是清空纯空白输入，避免误按 Enter 产生噪声
      if (!text.trim()) setValue('');
      return false;
    }
    // 仅当 onSend 明确返回 false（如运行中/附件未就绪被拒绝）时保留输入，
    // 避免「输入框被清空但消息未发出」。
    if (onSend(sanitized) === false) return false;
    setValue('');
    return true;
  }, [onSend]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // 忽略输入法组合事件 —— 按 Enter 确认候选字时
      // （中文/日文/韩文）不得发送消息。
      if (e.nativeEvent.isComposing) return;

      if (sendMode === 'enter') {
        if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          submit();
        }
      } else {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
          e.preventDefault();
          submit();
        }
      }
    },
    [submit, sendMode],
  );

  return {
    value,
    setValue,
    submit,
    handleKeyDown,
    hasContent,
    charCount,
    maxLength,
  };
}

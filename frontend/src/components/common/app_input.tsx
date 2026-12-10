import { forwardRef } from 'react';
import type { ComponentProps, ComponentRef } from 'react';
import { Input } from 'antd';
import type { InputRef } from 'antd';

/**
 * AntD 文本输入的统一入口。
 *
 * 为什么要这一层：项目里有两套输入外观 —— `@/ui/input`（无外观，靠 Tailwind 摆样子）、
 * AntD Input（自带尺寸/状态/prefix/allowClear）。这里不消灭差异，只做两件事：
 *   1. 把 `invalid` 统一成与 `@/ui/input` 同名的入参，业务侧不必记 `status="error"`；
 *   2. 让 antd Input 在全项目只有一个 import 点，未来换实现只改这个文件。
 *
 * 允许继续使用 AntD 特性：`prefix` / `suffix` / `allowClear` / `size` / `maxLength`。
 */

type AntInputProps = ComponentProps<typeof Input>;
type AntTextAreaProps = ComponentProps<typeof Input.TextArea>;

export interface AppInputProps extends Omit<AntInputProps, 'status'> {
  /** 校验失败：等价于 AntD 的 `status="error"`，与 `@/ui/input` 的 `invalid` 同名。 */
  invalid?: boolean;
  status?: AntInputProps['status'];
}

export const AppInput = forwardRef<InputRef, AppInputProps>(
  function AppInput({ invalid, status, ...rest }, ref) {
    return (
      <Input
        ref={ref}
        {...rest}
        status={status ?? (invalid ? 'error' : undefined)}
      />
    );
  },
);

export interface AppTextAreaProps extends Omit<AntTextAreaProps, 'status'> {
  invalid?: boolean;
  status?: AntTextAreaProps['status'];
}

export const AppTextArea = forwardRef<
  ComponentRef<typeof Input.TextArea>,
  AppTextAreaProps
>(function AppTextArea({ invalid, status, ...rest }, ref) {
  return (
    <Input.TextArea
      ref={ref}
      {...rest}
      status={status ?? (invalid ? 'error' : undefined)}
    />
  );
});

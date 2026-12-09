import { forwardRef } from 'react';
import type { ReactNode } from 'react';
import Button, { type ButtonProps } from './button';

export interface IconButtonProps
  extends Omit<ButtonProps, 'children' | 'iconOnly' | 'aria-label'> {
  'aria-label': string;
  children: ReactNode;
}

/**
 * 图标按钮强制 aria-label，并保证 36×36 / 44×44 两档触达尺寸。
 */
const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton({ size = 'md', className = '', children, ...rest }, ref) {
    return (
      <Button
        ref={ref}
        size={size}
        iconOnly
        className={`h-9 w-9 p-0 ${className}`.trim()}
        {...rest}
      >
        {children}
      </Button>
    );
  },
);

export default IconButton;

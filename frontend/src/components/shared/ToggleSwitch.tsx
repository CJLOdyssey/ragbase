import Switch from '@/ui/switch';

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
  size?: 'sm' | 'md';
  label?: string;
}

/**
 * 开关包装组件；实际交互与焦点环由 `@/ui/switch` 统一。
 */
export default function ToggleSwitch({
  checked,
  onChange,
  size = 'md',
  label,
}: Props) {
  return (
    <Switch
      checked={checked}
      onCheckedChange={onChange}
      size={size}
      label={label || 'Toggle switch'}
    />
  );
}

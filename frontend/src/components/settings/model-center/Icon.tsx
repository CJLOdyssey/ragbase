import {
  AlertCircle,
  ArrowLeft,
  Box,
  Check,
  ChevronDown,
  KeyRound,
  Link,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
  type LucideIcon,
} from '../../icons/modules';

/** 模型中心内部的功能图标映射：统一改用 Lucide，不再维护自绘 sprite。 */
const MODEL_CENTER_ICONS: Record<string, LucideIcon> = {
  'i-alert': AlertCircle,
  'i-arrow-left': ArrowLeft,
  'i-box': Box,
  'i-check': Check,
  'i-chev-down': ChevronDown,
  'i-key-round': KeyRound,
  'i-link': Link,
  'i-loader': Loader2,
  'i-pencil': Pencil,
  'i-plus': Plus,
  'i-search': Search,
  'i-trash': Trash2,
  'i-x': X,
};

export function Icon({
  name,
  className = 'i-14',
}: {
  name: string;
  className?: string;
}) {
  const Glyph = MODEL_CENTER_ICONS[name] ?? Box;
  return (
    <Glyph
      className={className}
      strokeWidth={1.5}
      aria-hidden="true"
      focusable="false"
    />
  );
}

export { ProviderIcon as BrandMark } from '../../icons/model/ProviderIcon';

export function TypeBadge({
  purpose,
  label,
}: {
  purpose: string;
  label: string;
}) {
  return <span className={`v7-type is-${purpose}`}>{label}</span>;
}

import type { ReactNode } from 'react';
import '../../styles/kb-avatar.css';

interface KbAvatarProps {
  avatar?: string | null;
  size?: number;
  radius?: number;
  background?: string;
  fallback?: ReactNode;
  className?: string;
}

/** 统一渲染知识库头像：图片 data URL / URL、emoji，或默认图标。 */
export default function KbAvatar({
  avatar,
  size = 32,
  radius = 8,
  background = 'var(--color-accent-soft)',
  fallback,
  className = '',
}: KbAvatarProps) {
  const value = avatar?.trim() ?? '';
  const isImage = /^(data:image\/|https?:\/\/|\/)/i.test(value);

  return (
    <span
      className={`kb-avatar ${className}`.trim()}
      style={{ width: size, height: size, borderRadius: radius, background }}
      aria-hidden="true"
    >
      {isImage ? (
        <img className="kb-avatar__img" src={value} alt="" />
      ) : value ? (
        <span
          className="kb-avatar__glyph"
          style={{ fontSize: Math.max(12, Math.round(size * 0.55)) }}
        >
          {value}
        </span>
      ) : (
        fallback
      )}
    </span>
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import KbAvatar from '../KbAvatar';
import { Upload } from '@/components/icons/modules';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import { AVATAR_PRESETS } from './avatar_presets';

/** 将上传图片中心裁切为 64×64，避免把原图 data URL 写进知识库配置。 */
function readAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read'));
    reader.onload = () => {
      const source = String(reader.result ?? '');
      const image = new Image();
      image.onerror = () => reject(new Error('decode'));
      image.onload = () => {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('canvas'));
          return;
        }
        const scale = Math.max(size / image.width, size / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        ctx.drawImage(
          image,
          (size - width) / 2,
          (size - height) / 2,
          width,
          height,
        );
        resolve(canvas.toDataURL('image/png'));
      };
      image.src = source;
    };
    reader.readAsDataURL(file);
  });
}

/** 头像触发器 + 自定义面板：emoji、图片上传、恢复默认。 */
export default function AvatarPicker({
  avatar,
  onSave,
  disabled,
  size,
  radius,
  fallback,
}: {
  avatar?: string | null;
  onSave?: (avatar: string | null) => void;
  disabled?: boolean;
  size: number;
  radius: number;
  fallback: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | undefined>(avatar ?? undefined);
  const [error, setError] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setError('');
  };

  const openPanel = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = 252;
    setPos({
      top: Math.min(rect.bottom + 8, window.innerHeight - 320),
      left: Math.max(
        8,
        Math.min(rect.left - 12, window.innerWidth - width - 8),
      ),
    });
    setDraft(avatar ?? undefined);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popRef.current?.contains(target)
      ) {
        return;
      }
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError(
        t('kb.createModal.avatarInvalid', {
          defaultValue: '请选择 PNG、JPG 或 WebP 图片',
        }),
      );
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError(
        t('kb.createModal.avatarTooLarge', {
          defaultValue: '图片不能超过 2MB',
        }),
      );
      return;
    }
    try {
      setDraft(await readAvatarFile(file));
    } catch {
      setError(
        t('kb.createModal.avatarInvalid', {
          defaultValue: '请选择 PNG、JPG 或 WebP 图片',
        }),
      );
    }
  };

  return (
    <>
      <UiButton
        ref={triggerRef}
        type="button"
        className="kb-info__avatar-button"
        aria-label={t('kb.detail.changeAvatar', {
          defaultValue: '设置知识库头像',
        })}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled || !onSave}
        onClick={() => (open ? close() : openPanel())}
      >
        <KbAvatar
          avatar={avatar}
          size={size}
          radius={radius}
          background="var(--color-accent)"
          fallback={fallback}
          className="kb-info__avatar"
        />
      </UiButton>

      {open &&
        pos &&
        createPortal(
          <div
            ref={popRef}
            className="kb-info-avatar-pop"
            role="dialog"
            aria-label={t('kb.createModal.avatarTitle', {
              defaultValue: '设置头像',
            })}
            style={{ top: pos.top, left: pos.left }}
          >
            <div className="kb-info-avatar-pop__head">
              <strong>
                {t('kb.createModal.avatarTitle', { defaultValue: '设置头像' })}
              </strong>
              <span>
                {draft
                  ? t('kb.createModal.avatarSelected', {
                      defaultValue: '已选择',
                    })
                  : t('kb.createModal.avatarDefault', {
                      defaultValue: '默认图标',
                    })}
              </span>
            </div>
            <div className="kb-info-avatar-pop__preview">
              <KbAvatar
                avatar={draft}
                size={48}
                radius={10}
                background="var(--color-accent)"
                fallback={fallback}
              />
            </div>
            <div className="kb-info-avatar-pop__grid">
              {AVATAR_PRESETS.map((preset) => (
                <UiButton
                  key={preset}
                  type="button"
                  className={`kb-info-avatar-pop__emoji${
                    draft === preset ? ' is-active' : ''
                  }`}
                  aria-label={`${t('kb.createModal.avatarChoose', {
                    defaultValue: '选择头像',
                  })} ${preset}`}
                  aria-pressed={draft === preset}
                  onClick={() => {
                    setDraft(preset);
                    setError('');
                  }}
                >
                  {preset}
                </UiButton>
              ))}
            </div>
            {error && (
              <p className="kb-info-avatar-pop__error" role="alert">
                {error}
              </p>
            )}
            <div className="kb-info-avatar-pop__actions">
              <label className="kb-info-avatar-pop__upload">
                <Upload size={13} aria-hidden="true" />
                {t('kb.createModal.avatarUpload', {
                  defaultValue: '上传图片',
                })}
                <UiInput
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => {
                    void handleFile(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
              </label>
              {draft !== undefined && (
                <UiButton
                  type="button"
                  className="kb-info-avatar-pop__reset"
                  onClick={() => {
                    setDraft(undefined);
                    setError('');
                  }}
                >
                  {t('kb.createModal.avatarReset', {
                    defaultValue: '恢复默认',
                  })}
                </UiButton>
              )}
            </div>
            <div className="kb-info-avatar-pop__footer">
              <UiButton type="button" onClick={close}>
                {t('confirm.cancel', { defaultValue: '取消' })}
              </UiButton>
              <UiButton
                type="button"
                className="is-primary"
                disabled={disabled || !onSave}
                onClick={() => {
                  onSave?.(draft ?? null);
                  close();
                }}
              >
                {t('confirm.confirm', { defaultValue: '确定' })}
              </UiButton>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}



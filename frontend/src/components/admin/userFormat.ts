/** 用户管理日期格式：表格保持短格式，tooltip 保留完整时间。 */
export function formatUserDate(
  value: string | null | undefined,
  locale: string,
) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** 最近活跃显示到分钟，避免只显示日期时无法判断“今天是否来过”。 */
export function formatUserActivity(
  value: string | null | undefined,
  locale: string,
) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatUserTimestamp(
  value: string | null | undefined,
  locale: string,
) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export interface UserDisplayIdentity {
  /** 第一行：真实显示名，或邮箱本地部分。 */
  primary: string;
  /** 第二行：有真实显示名时为完整邮箱，否则只显示 @域名。 */
  secondary: string;
  /** 头像首字母，始终与第一行一致。 */
  initial: string;
  /** name 是否只是邮箱前缀的派生值（或为空）。 */
  derived: boolean;
}

/**
 * 用户列的展示身份。
 *
 * 注册不收集用户名；后端把 email 前缀写入唯一 username，并以 `name` 返回。
 * 因此 name 等于（或近似等于）邮箱前缀时，它只是派生值，再和完整邮箱并排展示会重复。
 * 这种情况下拆成 `local-part` + `@domain`，既消除重复，又保持两行行高不变。
 */
export function getUserDisplayIdentity(
  name: string | null | undefined,
  email: string,
): UserDisplayIdentity {
  const safeEmail = email || '';
  const at = safeEmail.indexOf('@');
  const localPart = at >= 0 ? safeEmail.slice(0, at) : safeEmail;
  const domain = at >= 0 ? safeEmail.slice(at + 1) : '';
  const explicit = (name ?? '').trim();

  const derived =
    !explicit || explicit.toLowerCase() === localPart.toLowerCase();
  const primary = derived ? localPart || explicit || '?' : explicit;
  const secondary = derived
    ? domain
      ? `@${domain}`
      : safeEmail
    : safeEmail;

  return {
    primary,
    secondary,
    initial: primary.trim().charAt(0).toUpperCase() || '?',
    derived,
  };
}

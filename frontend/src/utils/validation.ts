const MAX_INPUT_LENGTH = 10000;

// 刻意匹配并清洗控制字符：用户输入中的 \x00-\x1F 不可见、会污染检索与日志，规则本意是防误写，此处是清洗目标
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

/** 名称最大长度 */
const MAX_NAME_LENGTH = 64;

/** 系统保留名称（不允许用户手动使用） */
const RESERVED_NAMES = ['新建', '默认', 'new', 'default'];

/** 危险字符（XSS 风险） */
const DANGEROUS_CHARS = /[<>&"'/]/;

export type TranslateFn = (
  key: string,
  options?: Record<string, unknown>,
) => string;

export function validateInput(input: string): {
  valid: boolean;
  sanitized: string;
  error?: string;
} {
  const trimmed = input.trim();
  if (!trimmed)
    return { valid: false, sanitized: '', error: 'Input cannot be empty' };
  if (trimmed.length > MAX_INPUT_LENGTH) {
    return {
      valid: false,
      sanitized: '',
      error: `Input too long (max ${MAX_INPUT_LENGTH} characters)`,
    };
  }
  const sanitized = trimmed.replace(CONTROL_CHARS, '');
  return { valid: true, sanitized };
}

/**
 * 验证通用名称
 * @param t - i18n 翻译函数（依赖注入）
 * @param name - 输入的名称
 * @param existingNames - 同级已存在的名称列表（用于查重）
 * @param excludeId - 排除自身 ID（编辑时排除自己）
 * @returns 验证结果
 */
export function validateName(
  t: TranslateFn,
  name: string,
  existingNames: string[] = [],
  excludeId?: string,
): { valid: boolean; error?: string } {
  const trimmed = name.trim();
  if (!trimmed) {
    return { valid: false, error: t('validation.nameEmpty') };
  }

  if (trimmed.length > MAX_NAME_LENGTH) {
    return {
      valid: false,
      error: t('validation.nameTooLong', { max: MAX_NAME_LENGTH }),
    };
  }

  if (trimmed.length < 1) {
    return { valid: false, error: t('validation.nameTooShort') };
  }

  if (DANGEROUS_CHARS.test(trimmed)) {
    return { valid: false, error: t('validation.nameInvalidChars') };
  }

  if (RESERVED_NAMES.includes(trimmed)) {
    return {
      valid: false,
      error: t('validation.nameReserved', { name: trimmed }),
    };
  }

  const normalized = trimmed.toLowerCase();
  const duplicates = existingNames.filter(
    (n) => n.toLowerCase() === normalized,
  );
  if (duplicates.length > 0) {
    // 编辑模式下，如果只有一个重复且就是自己本身，则允许
    if (excludeId && duplicates.length === 1) {
      return { valid: true };
    }
    return { valid: false, error: t('validation.nameDuplicate') };
  }

  return { valid: true };
}

export function sanitizeMessageContent(content: string): string {
  return content.replace(CONTROL_CHARS, '');
}

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordRule =
  | 'TOO_SHORT'
  | 'TOO_LONG'
  | 'TOO_COMMON'
  | 'NEED_DIGIT'
  | 'NEED_LOWER'
  | 'NEED_UPPER'
  | 'NEED_SPECIAL'
  | 'SAME_AS_OLD';

const RULE_KEYS: Record<PasswordRule, string> = {
  TOO_SHORT: 'auth.passwordTooShort',
  TOO_LONG: 'auth.passwordRules.tooLong',
  TOO_COMMON: 'auth.passwordRules.tooCommon',
  NEED_DIGIT: 'auth.passwordRules.needDigit',
  NEED_LOWER: 'auth.passwordRules.needLower',
  NEED_UPPER: 'auth.passwordRules.needUpper',
  NEED_SPECIAL: 'auth.passwordRules.needSpecial',
  SAME_AS_OLD: 'auth.passwordRules.sameAsOld',
};

// 与后端 password_policy 的特殊字符集合保持一致
const SPECIAL_CHARS = "!@#$%^&*()_+-=[]{}|;':\",./<>?~\\";

// 仅校验格式规则，常见密码由后端判断
export function checkPassword(value: string): PasswordRule | null {
  if (value.length < PASSWORD_MIN_LENGTH) return 'TOO_SHORT';
  if (value.length > PASSWORD_MAX_LENGTH) return 'TOO_LONG';
  if (!/\d/.test(value)) return 'NEED_DIGIT';
  if (!/[a-z]/.test(value)) return 'NEED_LOWER';
  if (!/[A-Z]/.test(value)) return 'NEED_UPPER';
  if (![...value].some((char) => SPECIAL_CHARS.includes(char))) {
    return 'NEED_SPECIAL';
  }
  return null;
}

export function passwordRuleKey(rule: PasswordRule): string {
  return RULE_KEYS[rule];
}

// 从 ApiError.details 中读取后端返回的规则标识
export function passwordRuleFromError(err: unknown): PasswordRule | null {
  const details = (err as { details?: unknown } | null)?.details as
    | { detail?: { error?: { rule?: unknown } } }
    | undefined;
  const rule = details?.detail?.error?.rule;
  if (typeof rule !== 'string' || !(rule in RULE_KEYS)) return null;
  return rule as PasswordRule;
}

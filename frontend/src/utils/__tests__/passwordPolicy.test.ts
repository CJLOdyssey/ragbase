import { describe, expect, it } from 'vitest';
import {
  checkPassword,
  passwordRuleFromError,
  passwordRuleKey,
} from '../passwordPolicy';

describe('checkPassword', () => {
  it('accepts a password meeting all rules', () => {
    expect(checkPassword('Abcdef1!')).toBeNull();
  });

  it('reports length rules', () => {
    expect(checkPassword('A1!a')).toBe('TOO_SHORT');
    expect(checkPassword('A1!' + 'a'.repeat(126))).toBe('TOO_LONG');
  });

  it('reports missing character types in backend order', () => {
    expect(checkPassword('Abcdefgh!')).toBe('NEED_DIGIT');
    expect(checkPassword('ABCDEF1!')).toBe('NEED_LOWER');
    expect(checkPassword('abcdef1!')).toBe('NEED_UPPER');
    expect(checkPassword('Abcdef12')).toBe('NEED_SPECIAL');
    expect(checkPassword('12345678')).toBe('NEED_LOWER');
  });

  it('maps every rule to an i18n key', () => {
    expect(passwordRuleKey('TOO_SHORT')).toBe('auth.passwordTooShort');
    expect(passwordRuleKey('TOO_COMMON')).toBe('auth.passwordRules.tooCommon');
    expect(passwordRuleKey('NEED_UPPER')).toBe('auth.passwordRules.needUpper');
    expect(passwordRuleKey('SAME_AS_OLD')).toBe(
      'auth.passwordRules.sameAsOld',
    );
  });
});

describe('passwordRuleFromError', () => {
  it('extracts a known rule', () => {
    const err = {
      details: { detail: { error: { code: 'AUTH_009', rule: 'TOO_COMMON' } } },
    };
    expect(passwordRuleFromError(err)).toBe('TOO_COMMON');
  });

  it('ignores unknown or missing rules', () => {
    expect(
      passwordRuleFromError({
        details: { detail: { error: { rule: 'UNKNOWN' } } },
      }),
    ).toBeNull();
    expect(passwordRuleFromError(new Error('boom'))).toBeNull();
    expect(passwordRuleFromError(null)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { getUserDisplayIdentity } from '../userFormat';

describe('getUserDisplayIdentity', () => {
  it('保留真实显示名，并显示完整邮箱', () => {
    const result = getUserDisplayIdentity('张伟', 'zhangwei@example.com');
    expect(result).toEqual({
      primary: '张伟',
      secondary: 'zhangwei@example.com',
      initial: '张',
      derived: false,
    });
  });

  it('name 等于邮箱前缀时拆成 local-part + @domain', () => {
    const result = getUserDisplayIdentity('admin', 'admin@example.com');
    expect(result).toEqual({
      primary: 'admin',
      secondary: '@example.com',
      initial: 'A',
      derived: true,
    });
  });

  it('忽略大小写判断派生名', () => {
    const result = getUserDisplayIdentity('Layout_Test_6', 'layout_test_6@example.com');
    expect(result.derived).toBe(true);
    expect(result.secondary).toBe('@example.com');
  });

  it('name 为空时按派生值处理', () => {
    const result = getUserDisplayIdentity(undefined, 'newuser@example.com');
    expect(result.derived).toBe(true);
    expect(result.primary).toBe('newuser');
    expect(result.initial).toBe('N');
  });

  it('邮箱缺少 @ 时仍安全显示', () => {
    const result = getUserDisplayIdentity('', 'localonly');
    expect(result).toEqual({
      primary: 'localonly',
      secondary: 'localonly',
      initial: 'L',
      derived: true,
    });
  });
});

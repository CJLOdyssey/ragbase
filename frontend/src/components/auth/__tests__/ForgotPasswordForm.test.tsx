import ForgotPasswordForm from '@/components/auth/ForgotPasswordForm';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('ForgotPasswordForm', { tags: ['unit'] }, () => {
  const defaultProps = {
    onSendCode: vi.fn().mockResolvedValue(undefined),
    onReset: vi.fn().mockResolvedValue(undefined),
    onBack: vi.fn(),
    error: '',
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function goToResetScreen() {
    fireEvent.change(screen.getByPlaceholderText('邮箱地址'), {
      target: { value: 'test@example.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('验证码'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByText('下一步'));
  }

  it('renders email and code on the first screen', () => {
    render(<ForgotPasswordForm {...defaultProps} />);
    expect(screen.getByPlaceholderText('邮箱地址')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('验证码')).toBeInTheDocument();
    expect(screen.getByText('发送验证码')).toBeInTheDocument();
    expect(screen.getByText('下一步')).toBeInTheDocument();
    expect(screen.getByText('返回登录')).toBeInTheDocument();
  });

  it('shows an email error when pressing next with an empty email', async () => {
    render(<ForgotPasswordForm {...defaultProps} />);
    fireEvent.click(screen.getByText('下一步'));
    expect(await screen.findByText('请输入邮箱')).toBeInTheDocument();
  });

  it('sends the code from the inline button', async () => {
    render(<ForgotPasswordForm {...defaultProps} />);
    fireEvent.change(screen.getByPlaceholderText('邮箱地址'), {
      target: { value: 'test@example.com' },
    });
    fireEvent.click(screen.getByText('发送验证码'));
    await waitFor(() => {
      expect(defaultProps.onSendCode).toHaveBeenCalledWith('test@example.com');
    });
    expect(await screen.findByText('60s 后重发')).toBeInTheDocument();
  });

  it('shows a banner when sending the code fails', async () => {
    const onSendCode = vi.fn().mockRejectedValue(new Error('fail'));
    render(<ForgotPasswordForm {...defaultProps} onSendCode={onSendCode} />);
    fireEvent.change(screen.getByPlaceholderText('邮箱地址'), {
      target: { value: 'test@example.com' },
    });
    fireEvent.click(screen.getByText('发送验证码'));
    expect(await screen.findByText('发送失败')).toBeInTheDocument();
  });

  it('validates the code length before moving on', async () => {
    render(<ForgotPasswordForm {...defaultProps} />);
    fireEvent.change(screen.getByPlaceholderText('邮箱地址'), {
      target: { value: 'test@example.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('验证码'), {
      target: { value: '12' },
    });
    fireEvent.click(screen.getByText('下一步'));
    expect(
      await screen.findByText('请输入 6 位数字验证码'),
    ).toBeInTheDocument();
  });

  it('moves to the reset screen after valid email and code', async () => {
    render(<ForgotPasswordForm {...defaultProps} />);
    goToResetScreen();
    expect(await screen.findByText('test@example.com')).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText('新密码'),
    ).toBeInTheDocument();
  });

  it('shows a mismatch error on the reset screen', async () => {
    render(<ForgotPasswordForm {...defaultProps} />);
    goToResetScreen();

    fireEvent.change(screen.getByPlaceholderText('新密码'), {
      target: { value: 'NewPass1!' },
    });
    fireEvent.change(screen.getByPlaceholderText('确认新密码'), {
      target: { value: 'DifferentPass1!' },
    });
    fireEvent.click(screen.getByText('重置密码'));

    expect(await screen.findByText('两次密码输入不一致')).toBeInTheDocument();
    expect(defaultProps.onReset).not.toHaveBeenCalled();
  });

  it('calls onReset with correct params on valid reset', async () => {
    render(<ForgotPasswordForm {...defaultProps} />);
    goToResetScreen();

    fireEvent.change(screen.getByPlaceholderText('新密码'), {
      target: { value: 'NewPass1!' },
    });
    fireEvent.change(screen.getByPlaceholderText('确认新密码'), {
      target: { value: 'NewPass1!' },
    });
    fireEvent.click(screen.getByText('重置密码'));

    await waitFor(() => {
      expect(defaultProps.onReset).toHaveBeenCalledWith(
        'test@example.com',
        '123456',
        'NewPass1!',
      );
    });
  });

  it('shows the success state after reset', async () => {
    render(<ForgotPasswordForm {...defaultProps} />);
    goToResetScreen();

    fireEvent.change(screen.getByPlaceholderText('新密码'), {
      target: { value: 'NewPass1!' },
    });
    fireEvent.change(screen.getByPlaceholderText('确认新密码'), {
      target: { value: 'NewPass1!' },
    });
    fireEvent.click(screen.getByText('重置密码'));

    expect((await screen.findAllByText('密码已重置')).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/请使用新密码重新登录/),
    ).toBeInTheDocument();
    expect(screen.getByText('返回登录')).toBeInTheDocument();
  });

  it('calls onBack from the first screen', () => {
    render(<ForgotPasswordForm {...defaultProps} />);
    fireEvent.click(screen.getByText('返回登录'));
    expect(defaultProps.onBack).toHaveBeenCalled();
  });

  it('displays the external error prop', () => {
    render(<ForgotPasswordForm {...defaultProps} error="Server error" />);
    expect(screen.getByText('Server error')).toBeInTheDocument();
  });
});

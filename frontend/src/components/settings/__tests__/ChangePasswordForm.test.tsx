import { changePassword } from '../../../api/client/auth';
import ChangePasswordForm from '../ChangePasswordForm';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../api/client/auth', () => ({
  changePassword: vi.fn(),
}));

vi.mock('../../../utils/useToast', () => ({
  useToast: () => ({
    toast: vi.fn(),
  }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      changeLanguage: vi.fn(),
      language: 'zh-CN',
    },
  }),
}));

function fillForm(values: {
  oldPassword: string;
  newPassword: string;
  confirmPassword: string;
}) {
  const inputs = document.querySelectorAll<HTMLInputElement>(
    'input[type="password"]',
  );
  fireEvent.change(inputs[0], { target: { value: values.oldPassword } });
  fireEvent.change(inputs[1], { target: { value: values.newPassword } });
  fireEvent.change(inputs[2], { target: { value: values.confirmPassword } });
}

describe('ChangePasswordForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders password form fields', () => {
    render(<ChangePasswordForm />);

    expect(
      screen.getByText('settings.changePassword.oldPassword'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('settings.changePassword.newPassword'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('settings.changePassword.confirmPassword'),
    ).toBeInTheDocument();
  });

  it('renders submit button', () => {
    render(<ChangePasswordForm />);

    const submitButton = screen.getByRole('button', {
      name: 'settings.changePassword.submit',
    });
    expect(submitButton).toBeInTheDocument();
  });

  it('shows field errors when submitting empty fields', async () => {
    render(<ChangePasswordForm />);

    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    expect(await screen.findByText('auth.enterPassword')).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('enables submit button when all fields are filled', async () => {
    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: 'NewPass1!',
      confirmPassword: 'NewPass1!',
    });

    await waitFor(() => {
      const submitButton = screen.getByRole('button', {
        name: 'settings.changePassword.submit',
      });
      expect(submitButton).not.toBeDisabled();
    });
  });

  it('shows the password rule hint', () => {
    render(<ChangePasswordForm />);

    expect(screen.getByText('auth.passwordRuleHint')).toBeInTheDocument();
  });

  it('calls changePassword with correct values', async () => {
    vi.mocked(changePassword).mockResolvedValue({
      message: 'ok',
    } as never);

    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: 'NewPass1!',
      confirmPassword: 'NewPass1!',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    await waitFor(() => {
      expect(changePassword).toHaveBeenCalledWith('OldPass1!', 'NewPass1!');
    });
  });

  it('clears fields and shows a success banner after change', async () => {
    vi.mocked(changePassword).mockResolvedValue({
      message: 'ok',
    } as never);

    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: 'NewPass1!',
      confirmPassword: 'NewPass1!',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    await waitFor(() => {
      const inputs = document.querySelectorAll<HTMLInputElement>(
        'input[type="password"]',
      );
      expect(inputs[0]).toHaveValue('');
      expect(inputs[1]).toHaveValue('');
      expect(inputs[2]).toHaveValue('');
    });
    expect(
      screen.getByText('settings.changePassword.success'),
    ).toBeInTheDocument();
  });

  it('notifies the caller after a successful change so the session can end', async () => {
    vi.mocked(changePassword).mockResolvedValue({
      message: 'ok',
    } as never);
    const onSuccess = vi.fn();

    render(<ChangePasswordForm onSuccess={onSuccess} />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: 'NewPass1!',
      confirmPassword: 'NewPass1!',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });
  });

  it('rejects a new password shorter than 8 characters', async () => {
    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: 'short',
      confirmPassword: 'short',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    expect(
      await screen.findByText('auth.passwordTooShort'),
    ).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('rejects a password with only digits', async () => {
    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: '12345678',
      confirmPassword: '12345678',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    expect(
      await screen.findByText('auth.passwordRules.needLower'),
    ).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('rejects a new password equal to the current password', async () => {
    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'SamePass1!',
      newPassword: 'SamePass1!',
      confirmPassword: 'SamePass1!',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    expect(
      await screen.findByText('settings.changePassword.sameAsCurrent'),
    ).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('does not call the API when passwords do not match', async () => {
    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: 'NewPass1!',
      confirmPassword: 'Different1!',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    expect(
      await screen.findByText('auth.passwordMismatch'),
    ).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it('maps a backend password rule to the new password field', async () => {
    vi.mocked(changePassword).mockRejectedValue(
      Object.assign(new Error('密码不符合安全要求'), {
        status: 400,
        details: {
          detail: {
            error: { code: 'AUTH_009', rule: 'TOO_COMMON' },
          },
        },
      }),
    );

    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: 'NewPass1!',
      confirmPassword: 'NewPass1!',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    expect(
      await screen.findByText('auth.passwordRules.tooCommon'),
    ).toBeInTheDocument();
  });

  it('shows a wrong current password under the old password field', async () => {
    vi.mocked(changePassword).mockRejectedValue(
      Object.assign(new Error('原密码错误'), { status: 401 }),
    );

    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: 'NewPass1!',
      confirmPassword: 'NewPass1!',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    expect(await screen.findByText('原密码错误')).toBeInTheDocument();
  });

  it('shows other API errors in the form banner', async () => {
    vi.mocked(changePassword).mockRejectedValue(new Error('Failed'));

    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: 'NewPass1!',
      confirmPassword: 'NewPass1!',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    await waitFor(() => {
      expect(changePassword).toHaveBeenCalled();
    });
    expect(await screen.findByText('Failed')).toBeInTheDocument();
  });

  it('shows submitting state while request is in progress', async () => {
    vi.mocked(changePassword).mockImplementation(
      () => new Promise((resolve) => setTimeout(resolve, 100)),
    );

    render(<ChangePasswordForm />);

    fillForm({
      oldPassword: 'OldPass1!',
      newPassword: 'NewPass1!',
      confirmPassword: 'NewPass1!',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'settings.changePassword.submit' }),
    );

    await waitFor(() => {
      expect(
        screen.getByText('settings.changePassword.submitting'),
      ).toBeInTheDocument();
    });
  });
});

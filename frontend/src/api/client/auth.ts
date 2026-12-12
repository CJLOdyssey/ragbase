import api from './instance';

export interface AuthConfigResponse {
  enabled: boolean;
  mode: string;
}

export interface UserResponse {
  id: string;
  email: string;
  username: string | null;
  roles: string[];
  is_verified: boolean;
}

export interface AuthTokensResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: UserResponse;
}

export interface MessageResponse {
  message: string;
}

export interface EmailHintResponse {
  message: string;
  email_hint: string;
}

/** 登录；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function login(
  email: string,
  password: string,
  rememberMe?: boolean,
): Promise<AuthTokensResponse> {
  const { data } = await api.post<AuthTokensResponse>('/auth/login', {
    email,
    password,
    remember_me: rememberMe,
  });
  return data;
}

/** 发送注册验证码；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function sendRegisterCode(
  email: string,
): Promise<EmailHintResponse> {
  const { data } = await api.post<EmailHintResponse>(
    '/auth/send-register-code',
    { email },
  );
  return data;
}

/** 注册；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function register(
  email: string,
  code: string,
  password: string,
): Promise<AuthTokensResponse> {
  const { data } = await api.post<AuthTokensResponse>('/auth/register', {
    email,
    code,
    password,
  });
  return data;
}

/** 校验令牌；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function verify(
  email: string,
  code: string,
): Promise<AuthTokensResponse> {
  const { data } = await api.post<AuthTokensResponse>('/auth/verify', {
    email,
    code,
  });
  return data;
}

/** 刷新令牌对；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function refreshTokens(): Promise<void> {
  // refresh_token 在 httpOnly cookie，axios withCredentials 自动携带
  await api.post('/auth/refresh');
}

/** 发起密码找回；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function forgotPassword(email: string): Promise<MessageResponse> {
  const { data } = await api.post<MessageResponse>('/auth/forgot-password', {
    email,
  });
  return data;
}

/** 重置密码；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function resetPassword(
  email: string,
  code: string,
  newPassword: string,
): Promise<MessageResponse> {
  const { data } = await api.post<MessageResponse>('/auth/reset-password', {
    email,
    code,
    new_password: newPassword,
  });
  return data;
}

/** 登出；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function logout(): Promise<void> {
  await api.post('/auth/logout');
}

/** 获取当前用户信息；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function getMe(): Promise<UserResponse> {
  const { data } = await api.get<UserResponse>('/auth/me');
  return data;
}

/** 获取登录配置；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function getAuthConfig(): Promise<AuthConfigResponse> {
  const { data } = await api.get<AuthConfigResponse>('/auth/config');
  return data;
}

/** 重发验证邮件；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function resendVerification(
  email: string,
): Promise<MessageResponse> {
  const { data } = await api.post<MessageResponse>(
    '/auth/resend-verification',
    { email },
  );
  return data;
}

/** 修改当前用户密码；失败 reject ApiError(拦截器已归一化)，调用方按 isError/ErrorCode 降级。 */

export async function changePassword(
  oldPassword: string,
  newPassword: string,
): Promise<MessageResponse> {
  const { data } = await api.post<MessageResponse>('/auth/change-password', {
    old_password: oldPassword,
    new_password: newPassword,
  });
  return data;
}

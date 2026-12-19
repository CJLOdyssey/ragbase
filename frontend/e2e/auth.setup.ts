import { expect, test as setup } from '@playwright/test';

const authFile = '.auth/user.json';

const API_BASE = process.env.E2E_API_BASE ?? 'http://localhost:8081';
const USER = {
  email: process.env.E2E_USER_EMAIL ?? 'e2e-user@example.com',
  password: process.env.E2E_USER_PASSWORD ?? 'Test1234!',
};

setup('登录并保存认证状态', async ({ page }) => {
  // 登录响应 Set-Cookie（httpOnly access/refresh token）自动落入 page context
  const res = await page.request.post(`${API_BASE}/api/auth/login`, {
    data: { email: USER.email, password: USER.password },
  });
  expect(res.ok()).toBeTruthy();

  await page.goto('/');
  await page.locator('[data-ai="userMenu.account"]').waitFor({ timeout: 10000 });
  await page.context().storageState({ path: authFile });
});

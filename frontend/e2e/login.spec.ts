import { expect, test } from '@playwright/test';

test('登录后可进入对话页', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-ai="userMenu.account"]')).toBeVisible();
  await expect(page.getByRole('textbox', { name: /向知识库提问/ })).toBeVisible();
});

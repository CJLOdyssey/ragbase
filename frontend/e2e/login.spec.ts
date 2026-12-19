import { expect, test } from '@playwright/test';

test('登录后可进入工作台', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-ai="userMenu.account"]')).toBeVisible();
  await expect(page.getByRole('textbox', { name: /向知识库提问/ })).toBeVisible();
});

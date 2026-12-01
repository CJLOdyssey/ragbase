import { expect, test } from '@playwright/test';

test('上传素材并建立索引', async ({ page }) => {
  const kbRes = await page.request.get('/api/knowledge-bases');
  expect(kbRes.ok()).toBeTruthy();
  const kbs = (await kbRes.json()) as { id: string }[];
  expect(kbs.length).toBeGreaterThan(0);

  await page.goto('/assets');
  const name = `e2e-${Date.now()}.md`;
  await page.locator('input[type=file]').setInputFiles({
    name,
    mimeType: 'text/markdown',
    buffer: Buffer.from('# E2E 测试素材\n用于验证上传与索引。'),
  });
  await expect(page.getByText(name)).toBeVisible();

  const assetsRes = await page.request.get('/api/assets');
  const assets = (await assetsRes.json()) as { id: string; name: string }[];
  const asset = assets.find((item) => item.name === name);
  expect(asset).toBeTruthy();

  await page.request.post(`/api/assets/${asset!.id}/assign-kb`, {
    data: { knowledge_base_id: kbs[0].id },
  });
  await page.request.post(`/api/assets/${asset!.id}/index`);
  await expect(page.getByText(name)).toBeVisible();
});

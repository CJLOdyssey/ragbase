import { expect, test } from '@playwright/test';

test('上传知识条目并建立索引', async ({ page }) => {
  const kbRes = await page.request.get('/api/knowledge-bases');
  expect(kbRes.ok(), `${kbRes.status()} ${await kbRes.text()}`).toBeTruthy();
  const kbs = (await kbRes.json()) as { id: string }[];
  expect(kbs.length).toBeGreaterThan(0);

  await page.goto('/knowledge-items');
  const name = `e2e-${Date.now()}.md`;
  await page.locator('input[type=file]').setInputFiles({
    name,
    mimeType: 'text/markdown',
    buffer: Buffer.from('# E2E 测试知识条目\n用于验证上传与索引。'),
  });
  await expect(page.getByText(name)).toBeVisible();

  const knowledge_itemsRes = await page.request.get('/api/knowledge-items');
  const knowledge_itemsBody = (await knowledge_itemsRes.json()) as {
    items: { id: string; name: string }[];
  };
  const knowledge_item = knowledge_itemsBody.items.find((item) => item.name === name);
  expect(knowledge_item).toBeTruthy();

  await page.request.post(`/api/knowledge-items/${knowledge_item!.id}/assign-kb`, {
    data: { knowledge_base_id: kbs[0].id },
  });
  await page.request.post(`/api/knowledge-items/${knowledge_item!.id}/index`);
  await expect(page.getByText(name)).toBeVisible();
});

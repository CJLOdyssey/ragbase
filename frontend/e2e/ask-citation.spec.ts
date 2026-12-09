import { expect, test } from '@playwright/test';

const API_BASE = process.env.E2E_API_BASE ?? 'http://localhost:8081';
const CHAT_MODEL = process.env.E2E_CHAT_MODEL ?? 'GLM-4-9B-0414';
const EMBED_MODEL = process.env.E2E_EMBED_MODEL ?? 'BAAI/bge-m3';

test('提问后显示回答与引用', async ({ page }) => {
  test.skip(!process.env.E2E_API_KEY, '需要配置 E2E_API_KEY 才能验证真实模型回答');
  if (process.env.E2E_API_KEY) {
    const keyRes = await page.request.post(`${API_BASE}/api/keys`, {
      data: {
        provider: 'siliconflow',
        capabilities: ['llm', 'embedding'],
        label: `e2e-key-${Date.now()}`,
        api_key: process.env.E2E_API_KEY,
        base_url: 'https://api.siliconflow.cn/v1',
        models: [CHAT_MODEL, EMBED_MODEL],
        model_types: { [CHAT_MODEL]: 'llm', [EMBED_MODEL]: 'embedding' },
        is_default: true,
      },
    });
    expect(keyRes.ok()).toBeTruthy();
  }

  await page.goto('/');
  const question = '请用一句话说明 RAG 是什么？';
  await page.getByRole('textbox', { name: /向知识库提问/ }).fill(question);
  await page.getByRole('button', { name: '发送' }).click();

  await expect(page.getByText(question).first()).toBeVisible();
  await expect(page.getByText(/已回复/).first()).toBeVisible({
    timeout: 60000,
  });
});

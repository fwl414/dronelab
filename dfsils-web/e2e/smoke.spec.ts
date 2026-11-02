import { expect, test } from '@playwright/test';

const USER_KEY = 'dfsils.userId';

test.describe('DFSILS 核心链路', () => {
  test('首次访问自动注册并连上后端', async ({ page }) => {
    await page.goto('/');

    // 后端在线时不应出现降级提示条
    await expect(page.getByText('后端服务未连接')).toHaveCount(0);

    // 自动注册成功后会写入本地用户 ID
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), USER_KEY), { timeout: 15_000 })
      .toMatch(/^u_[0-9a-f]{8}$/);

    await expect(page.getByRole('link', { name: '实验室', exact: true })).toBeVisible();
  });

  test('实验室点击部件打开知识抽屉', async ({ page }) => {
    await page.goto('/lab');
    await expect(page.getByText('场景部件')).toBeVisible();

    // 右侧图例可作为 3D 点击的等价入口
    await page.getByRole('button', { name: /prop_fr/ }).click();
    await expect(page.getByRole('heading', { name: '前右螺旋桨（CCW）' })).toBeVisible();
    await expect(page.getByRole('button', { name: '关闭' })).toBeVisible();
  });

  test('悬浮 AI 导师提问返回知识库摘录', async ({ page }) => {
    await page.goto('/');
    // 等自动注册完成，保证提问带上用户 ID
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), USER_KEY), { timeout: 15_000 })
      .not.toBeNull();

    await page.getByRole('button', { name: 'AI 导师' }).click();
    const panel = page.getByRole('dialog', { name: 'AI 导师' });
    await expect(panel).toBeVisible();

    await panel.locator('#mentor-question').fill('串口 UART 接线为什么必须交叉？');
    await panel.getByRole('button', { name: '提问' }).click();

    await expect(panel.getByText('你的问题')).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByText(/^知识库原文摘录$|^模型作答（基于知识库片段）$/)).toBeVisible();
  });
});

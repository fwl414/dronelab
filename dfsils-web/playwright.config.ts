import { defineConfig, devices } from '@playwright/test';

/** E2E 使用独立端口与独立数据库，避免污染本地开发数据 */
const API_PORT = 8010;
const WEB_PORT = 5174;
const WEB_ORIGIN = `http://127.0.0.1:${WEB_PORT}`;
/** 本机未安装 Playwright 自带浏览器时改用系统 Edge（可用环境变量覆盖） */
const channel = process.env.PLAYWRIGHT_CHANNEL ?? 'msedge';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'smoke.spec.ts',
  timeout: 30_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: WEB_ORIGIN,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'edge',
      use: { ...devices['Desktop Chrome'], channel },
    },
  ],
  webServer: [
    {
      // 独立后端：临时 SQLite + 强制关闭大模型，保证回答走本地检索
      command: '.venv\\Scripts\\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8010',
      cwd: '../backend',
      url: `http://127.0.0.1:${API_PORT}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        APP_ENV: 'e2e',
        DATABASE_URL: 'sqlite:///./e2e.db',
        AUTO_CREATE_TABLES: 'true',
        CORS_ORIGINS: WEB_ORIGIN,
        DFSILS_LLM_API_KEY: '',
      },
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      cwd: '.',
      url: WEB_ORIGIN,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        VITE_API_BASE: `http://127.0.0.1:${API_PORT}`,
      },
    },
  ],
});

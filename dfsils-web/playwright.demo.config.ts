import { defineConfig } from '@playwright/test';

const WEB_PORT = 4175;
const WEB_ORIGIN = `http://127.0.0.1:${WEB_PORT}`;
const OUTPUT_ROOT = '../.scratch/qoder-demo-e2e';

/** 独立生产静态演示：不启动后端，不复用开发服务，不覆盖项目 dist/test-results。 */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'demo.spec.ts',
  outputDir: `${OUTPUT_ROOT}/results`,
  timeout: 45_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    ['json', { outputFile: `${OUTPUT_ROOT}/results/report.json` }],
  ],
  use: {
    baseURL: WEB_ORIGIN,
    browserName: 'chromium',
    channel: 'msedge',
    viewport: { width: 1440, height: 1000 },
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: `vite build --outDir ${OUTPUT_ROOT}/dist --emptyOutDir && vite preview --outDir ${OUTPUT_ROOT}/dist --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
    url: WEB_ORIGIN,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      VITE_DEMO: '1',
      VITE_API_BASE: '',
    },
  },
});

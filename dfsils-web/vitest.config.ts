import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// 测试环境：jsdom + React 插件；只跑 src 下的 *.test.ts(x)
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});

import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Vitest 未开启 globals，RTL 不会自动清理，这里手动卸载
afterEach(() => {
  cleanup();
});

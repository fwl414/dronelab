import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 依赖分块：默认 Rollup 会把 Three.js、drei 与 React 一起塞进按路由切出的
 * 懒加载包，单个 chunk 过大且命中率低。这里按「基础框架 / 3D 内核 / 3D 附加件」
 * 拆成三类，3D 相关仍然只在进入实验室时加载，不增加首屏体积。
 */
function manualChunks(id: string): string | undefined {
  if (id.indexOf('node_modules') === -1) return undefined;

  if (/node_modules[\\/]three[\\/]/.test(id)) return 'three-core';
  if (
    id.indexOf('@react-three') !== -1 ||
    id.indexOf('three-stdlib') !== -1 ||
    id.indexOf('troika') !== -1 ||
    id.indexOf('maath') !== -1 ||
    id.indexOf('meshline') !== -1
  ) {
    return 'three-addons';
  }
  if (
    /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)
  ) {
    return 'react-vendor';
  }

  return undefined;
}

// Vite 配置：React 插件 + 开发服务器端口 + 产物分块
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    // three-core 是单个 ES 模块，无法再按语义拆分；它只在进入 3D 实验室时加载，
    // 因此把告警阈值放宽到该体积，避免每次构建都报一条无法处理的警告。
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
});

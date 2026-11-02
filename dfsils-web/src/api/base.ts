// 后端地址单点配置：开发环境走本机 FastAPI，可用 VITE_API_BASE 覆盖
export const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://127.0.0.1:8000';

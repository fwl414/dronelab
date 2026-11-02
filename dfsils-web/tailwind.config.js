/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // 深色科技风：以 Slate-900 为底，Cyan-500 为强调色
        base: '#0b1120',
        panel: '#0f172a',
        line: '#1e293b',
        accent: '#06b6d4',
      },
      boxShadow: {
        glow: '0 0 24px rgba(6, 182, 212, 0.25)',
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};

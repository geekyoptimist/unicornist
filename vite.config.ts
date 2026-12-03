import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const RENDER_ORIGIN = 'https://unicornist.onrender.com';

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '');
  // Shell env wins over .env files, matching Vite's own rule, so a Pages build can set the public URL.
  const site = (process.env.VITE_SITE_URL || fileEnv.VITE_SITE_URL || RENDER_ORIGIN).trim().replace(/\/$/, '');
  return {
    plugins: [
      react(),
      {
        name: 'site-origin',
        transformIndexHtml(html: string) {
          return html.replaceAll('{{SITE_ORIGIN}}', site);
        },
      },
    ],
    base: './',
    build: { chunkSizeWarningLimit: 2000 },
    server: { host: true },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
    },
  };
});

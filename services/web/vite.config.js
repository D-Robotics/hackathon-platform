import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const design = fileURLToPath(new URL('../../design', import.meta.url))

// The app is served under /app/ next to the site (/), /api and /graphql.
// `npm run dev` proxies /api to the backend: the local dev backend by default,
// override DDC_API_TARGET when using another local port.
export default defineConfig({
  // PUBLIC_PATH sets the site prefix. Older builds can still use DDC_PUBLIC_PATH.
  base: (process.env.PUBLIC_PATH || process.env.DDC_PUBLIC_PATH || '') + '/',
  define: process.env.EVENT_SLUG ? {
    'import.meta.env.VITE_DDC_EVENT_SLUG': JSON.stringify(process.env.EVENT_SLUG),
  } : {},
  plugins: [react()],
  server: {
    port: 5173,
    host: '127.0.0.1',
    // Shared design tokens and fonts live outside this package
    fs: { allow: [fileURLToPath(new URL('.', import.meta.url)), design] },
    proxy: { '/api': { target: process.env.DDC_API_TARGET || 'http://127.0.0.1:4190' } },
  },
  preview: { port: 5174, host: '127.0.0.1' },
  build: { assetsDir: 'platform-assets', outDir: 'dist', emptyOutDir: true },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{js,jsx}'],
    setupFiles: ['tests/setup.js'],
  },
})

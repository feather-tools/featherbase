/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  // Shop Floor's components use this app's one React, wherever the package sits.
  resolve: { dedupe: ['react', 'react-dom'] },
  build: { outDir: 'dist/client', emptyOutDir: true },
  // platform-test/ runs inside a featherbase checkout (npm run test:platform).
  // The bulk comparison at 1,500 and 10,000 people (about 34 s) runs nightly, in the backend coverage profile
  // (vitest.backend.config.ts, npm run test:coverage:backend), not on every merge.
  test: { include: ['src/**/*.test.ts', 'src/**/*.test.tsx'], exclude: ['src/access-changes-bulk.test.ts'], server: { deps: { inline: [/shop-floor/, /lucide-react/] } } },
})

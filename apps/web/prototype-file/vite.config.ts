// #2034: builds the Admin as one script and one stylesheet, for tools/prototype.mjs to put into a single HTML file.
// Run in the mode `prototype`, which is what keeps the prototypes in this build (src/router.tsx).
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 100_000_000, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 10_000, rolldownOptions: { output: { codeSplitting: false } } },
})

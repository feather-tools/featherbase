import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { featherbasePackage } from '@featherbase/sdk/vite'

// ADR 0030 §4: React and the platform's UI come from the platform at run time; the preset leaves them out.
export default defineConfig({
  plugins: [react(), tailwindcss(), featherbasePackage()],
  build: { outDir: 'dist/client', emptyOutDir: true },
})

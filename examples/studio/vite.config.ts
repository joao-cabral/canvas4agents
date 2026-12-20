import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const src = (path: string) =>
  fileURLToPath(new URL(`../../packages/canvas4agents/src/${path}`, import.meta.url))

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: 'canvas4agents/react/styles.css', replacement: src('react/styles.css') },
      { find: 'canvas4agents/react/library', replacement: src('react/library/index.ts') },
      { find: 'canvas4agents/react', replacement: src('react/index.ts') },
      { find: 'canvas4agents/agent/findings', replacement: src('agent/findings.ts') },
      { find: 'canvas4agents/export', replacement: src('export/index.ts') },
      { find: 'canvas4agents/agent', replacement: src('agent/index.ts') },
      { find: /^canvas4agents$/, replacement: src('index.ts') },
      {
        find: /^@canvas4agents\/studio$/,
        replacement: fileURLToPath(new URL('../../packages/studio/src/index.ts', import.meta.url)),
      },
    ],
  },
})

import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Two pages: / (any MCP agent) and /opencode/ (the OpenCode plugin). The demo is built after
// them into dist/demo (see build:site in the root package.json).
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        opencode: resolve(import.meta.dirname, 'opencode/index.html'),
      },
    },
  },
})

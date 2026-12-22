import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Three pages: / (any MCP agent), /opencode/ (the OpenCode plugin) and /privacy/. The demo is
// built after them into dist/demo (see build:site in the root package.json).
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        opencode: resolve(import.meta.dirname, 'opencode/index.html'),
        privacy: resolve(import.meta.dirname, 'privacy/index.html'),
      },
    },
  },
})

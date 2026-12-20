import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

// The Studio as an MCP App View (dist/mcp-app/studio.html, `STUDIO_MCP_APP_HTML`): one HTML file
// with its scripts and styles inline, as hosts serve it from a sandbox that loads nothing else.

const version = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string
  }
).version

/** Moves the built scripts and style sheets into the HTML, and fails if anything stays outside. */
function singleFile(): Plugin {
  return {
    name: 'c4a-single-file',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const page = Object.values(bundle).find(
        (file) => file.type === 'asset' && file.fileName.endsWith('.html'),
      )
      if (page?.type !== 'asset') return this.error('No HTML page in the build.')
      let html = String(page.source)
      for (const file of Object.values(bundle)) {
        const name = file.fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        if (file.type === 'chunk') {
          const code = file.code.replaceAll('</script', '<\\/script')
          html = html.replace(
            new RegExp(`<script[^>]*src="[^"]*${name}"[^>]*></script>`),
            () => `<script type="module">${code}</script>`,
          )
          delete bundle[file.fileName]
        } else if (file.fileName.endsWith('.css')) {
          const css = String(file.source).replaceAll('</style', '<\\/style')
          html = html.replace(
            new RegExp(`<link[^>]*href="[^"]*${name}"[^>]*>`),
            () => `<style>${css}</style>`,
          )
          delete bundle[file.fileName]
        }
      }
      if (/<script[^>]+\bsrc=|<link[^>]+\bhref=/i.test(html)) {
        return this.error('studio.html still loads a file: hosts would block it.')
      }
      page.source = html
    },
  }
}

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  define: { __STUDIO_VERSION__: JSON.stringify(version) },
  plugins: [singleFile()],
  build: {
    outDir: fileURLToPath(new URL('../dist/mcp-app', import.meta.url)),
    emptyOutDir: true,
    target: 'es2022',
    modulePreload: false,
    assetsInlineLimit: Number.POSITIVE_INFINITY,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 2000,
    rollupOptions: { input: fileURLToPath(new URL('./studio.html', import.meta.url)) },
  },
})

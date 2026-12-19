// The Studio on a backend kept in memory, seeded with the React demo's samples: no server, no
// agent. Edits, files, comments and "Keep this" work until the page reloads.
import 'canvas4agents/react/styles.css'
import '../../packages/studio/src/styles.css'
import './style.css'
import { memoryStudioApi, mountStudio } from '@canvas4agents/studio'
import { SAMPLE_ARTBOARDS } from '../react/samples.js'

const proposal = (accent: string, title: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 64px 48px; font-family: system-ui, sans-serif; background: #fafafa; }
  h1 { margin: 0 0 12px; font-size: 40px; }
  p { margin: 0 0 24px; color: #52525b; font-size: 18px; }
  a { display: inline-block; padding: 12px 24px; border-radius: 999px; background: ${accent}; color: #fff; text-decoration: none; font-weight: 600; }
</style>
</head>
<body>
  <h1>${title}</h1>
  <p>Fresh coffee, roasted every morning and delivered before you wake up.</p>
  <a href="#">Start a subscription</a>
</body>
</html>
`

const api = memoryStudioApi({
  projects: [
    {
      name: 'Demo',
      files: [
        {
          name: 'Main',
          artboards: SAMPLE_ARTBOARDS.map(({ id, name, html, width }) => ({
            id,
            name,
            html,
            ...(width ? { width } : {}),
          })),
        },
        {
          name: 'Proposals',
          artboards: [
            {
              id: 'hero-a',
              name: 'Proposal A',
              group: 'Hero',
              html: proposal('#7c2d12', 'Wake up to better coffee'),
            },
            {
              id: 'hero-b',
              name: 'Proposal B',
              group: 'Hero',
              html: proposal('#2563eb', 'Coffee, on your schedule'),
            },
          ],
        },
      ],
    },
  ],
})

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root')
mountStudio(root, { api, pollInterval: 500 })

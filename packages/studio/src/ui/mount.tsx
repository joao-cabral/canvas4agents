import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { StudioApp, type StudioAppProps } from './studio-app.js'

export type MountStudioOptions = StudioAppProps

/**
 * Renders the Studio into `element` (give it a height: the Studio fills it). Import
 * `canvas4agents/react/styles.css` and `@canvas4agents/studio/styles.css` once.
 *
 * ```ts
 * const studio = mountStudio(document.getElementById('root')!, { api: httpStudioApi() })
 * studio.unmount()
 * ```
 */
export function mountStudio(
  element: Element,
  options: MountStudioOptions,
): { unmount: () => void } {
  const root = createRoot(element)
  root.render(
    <StrictMode>
      <StudioApp {...options} />
    </StrictMode>,
  )
  return { unmount: () => root.unmount() }
}

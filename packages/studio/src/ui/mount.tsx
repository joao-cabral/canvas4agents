import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { startPageZoomInput } from './page-zoom-input.js'
import {
  isPageZoomFrame,
  type PageZoomShell,
  type PageZoomShellOptions,
  pageZoomSrcdoc,
  startPageZoomShell,
} from './page-zoom-shell.js'
import { StudioApp, type StudioAppProps } from './studio-app.js'

export type MountStudioOptions = StudioAppProps & {
  /**
   * For a host that zooms the whole page on Cmd/Ctrl + = / -, a ctrl wheel or a pinch (an app
   * that embeds the page in its own browser engine): the page becomes a shell that keeps the
   * Studio at 100% in a frame and zooms the canvas instead (`startPageZoomShell`). The frame
   * loads this page's address again (`srcdoc` of this document when it has none), and
   * `mountStudio` there mounts the Studio. `true` or the shell's options. Default off.
   */
  pageZoom?: boolean | Omit<PageZoomShellOptions, 'container'>
}

export type MountedStudio = {
  unmount: () => void
  /** The page zoom shell, in the top document with `pageZoom`. */
  pageZoom?: PageZoomShell
}

/**
 * Renders the Studio into `element` (give it a height: the Studio fills it). Import
 * `canvas4agents/react/styles.css` and `@canvas4agents/studio/styles.css` once.
 *
 * ```ts
 * const studio = mountStudio(document.getElementById('root')!, { api: httpStudioApi() })
 * studio.unmount()
 * ```
 */
export function mountStudio(element: Element, options: MountStudioOptions): MountedStudio {
  const { pageZoom, ...props } = options
  if (pageZoom && !isPageZoomFrame()) {
    const shellOptions = pageZoom === true ? {} : pageZoom
    const web = location.protocol === 'http:' || location.protocol === 'https:'
    const shell = startPageZoomShell({
      ...(shellOptions.src === undefined && shellOptions.srcdoc === undefined
        ? web
          ? { src: location.href }
          : { srcdoc: pageZoomSrcdoc() }
        : {}),
      ...shellOptions,
    })
    return { unmount: () => shell.dispose(), pageZoom: shell }
  }
  const stopInput = pageZoom ? startPageZoomInput() : undefined
  const root = createRoot(element)
  root.render(
    <StrictMode>
      <StudioApp {...props} />
    </StrictMode>,
  )
  return {
    unmount: () => {
      root.unmount()
      stopInput?.()
    },
  }
}

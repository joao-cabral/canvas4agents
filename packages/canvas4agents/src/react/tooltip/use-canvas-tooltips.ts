import { useEffect, useRef } from 'react'
import { useCanvasHost } from '../host.js'
import { installTooltips } from './tooltips.js'

/** The canvas's own controls: everything it renders carries `.c4a-root`, popovers included. */
const CANVAS_SCOPE = '.c4a-root'

type Listener = { current: ((shown: boolean) => void) | undefined }
type Shared = { users: number; cleanup: () => void; listeners: Set<Listener> }
const shared = new WeakMap<Document, Shared>()

/**
 * Tooltips for the canvas's controls, one install per document however many canvases and
 * inspectors mount. Off with `CanvasHostProvider tooltips={false}`.
 */
export function useCanvasTooltips() {
  const { tooltips = true, onTooltipChange } = useCanvasHost()
  const changeRef = useRef(onTooltipChange)
  changeRef.current = onTooltipChange
  useEffect(() => {
    if (!tooltips || typeof document === 'undefined') return
    const doc = document
    let entry = shared.get(doc)
    if (!entry) {
      const listeners = new Set<Listener>()
      const cleanup = installTooltips(doc, {
        scope: CANVAS_SCOPE,
        // Once per callback: a canvas and an inspector of the same host pass the same one.
        onChange: (shown) => {
          const calls = new Set([...listeners].map((listener) => listener.current))
          for (const call of calls) call?.(shown)
        },
      })
      entry = { users: 0, cleanup, listeners }
      shared.set(doc, entry)
    }
    entry.users++
    entry.listeners.add(changeRef)
    const current = entry
    return () => {
      current.listeners.delete(changeRef)
      if (--current.users > 0) return
      current.cleanup()
      shared.delete(doc)
    }
  }, [tooltips])
}

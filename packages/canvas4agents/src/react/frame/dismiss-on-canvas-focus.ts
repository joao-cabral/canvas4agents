import { useEffect } from 'react'
import { canvasViewportOf } from './keep-inside.js'

/**
 * Closes open popovers and menus when the person clicks a page. The click lands in the artboard
 * iframe and the app never sees that `pointerdown`, so "click outside" layers stayed open. What
 * the app does see is focus moving into the iframe (the window blurs): it then dispatches the same
 * outside `pointerdown` on `<body>`, which closes every such layer at once. Only for iframes
 * inside a canvas: focus in some other iframe of the app closes nothing.
 */
export function useDismissOnCanvasFocus() {
  useEffect(() => {
    let timer = 0
    const onBlur = () => {
      // On `blur` the iframe is not the `activeElement` yet: check on the next tick.
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const active = document.activeElement
        if (!(active instanceof HTMLIFrameElement) || !canvasViewportOf(active)) return
        document.body.dispatchEvent(
          new PointerEvent('pointerdown', {
            bubbles: true,
            cancelable: true,
            pointerType: 'mouse',
          }),
        )
      }, 0)
    }
    window.addEventListener('blur', onBlur)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('blur', onBlur)
    }
  }, [])
}

# Changelog

Both packages (`canvas4agents` and `@canvas4agents/mcp`) are released together with the same
version.

## 0.1.0-alpha.1

Host options for apps that put their own controls around the canvas. No breaking changes.

- `ArtboardCanvas`:
  - `toolbarHistory: 'toolbar' | 'none'` leaves undo and redo out of the bottom toolbar (draw your
    own with `editor.stepFromBar`; the keys keep working).
  - `renderBubbleActions(selection)` adds host buttons to the selected element's bubble, before ⋯.
  - `onHandleHover(hovering)` fires when the pointer enters or leaves a resize handle.
- `SelectionBubble`: `actions` prop.
- `useCanvasEditor`: `keyHandlers`, extra handlers for keys on the canvas and inside artboards,
  run after undo/redo and before the canvas's own keys.
- `CanvasInsertable.toolbar: false` keeps a kind insertable without a toolbar button.
- Bridge option `maxInsertHtml` (default `DEFAULT_MAX_INSERT_HTML`, 4000 characters).
- The artboard height counts the body's own px `min-height`: a page centered in a
  `min-height: 100vh` body is no longer cut at its content.
- Resize handles have a hit area about three times the mark and fill on hover.
- The comment composer's @mention sits on the first line and the text wraps under it.
- Exports: every icon (`*Icon`, `IconProps`), `MenuSeparator` and `MenuLabel`.

## 0.1.0-alpha.0

First alpha: the core, `canvas4agents/react`, `canvas4agents/agent` and `@canvas4agents/mcp`.

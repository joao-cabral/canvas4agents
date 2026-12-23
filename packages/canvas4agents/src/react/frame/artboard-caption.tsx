import { useState } from 'react'

/**
 * An artboard's caption, under its name: two lines at most, the whole text as its tooltip. With
 * `onChange`, a double click (or Enter on it) edits it: Enter or leaving the field saves, Escape
 * does not, and an empty text removes it.
 */
export function ArtboardCaption({
  caption,
  hint,
  onChange,
}: {
  caption: string
  hint: string
  onChange?: ((caption: string) => void) | undefined
}) {
  const [draft, setDraft] = useState<string>()
  if (!onChange) {
    return (
      <p className="c4a-artboard-caption" title={caption}>
        <span>{caption}</span>
      </p>
    )
  }
  if (draft === undefined) {
    return (
      <button
        className="c4a-artboard-caption"
        // A click from the keyboard (`detail` 0): the mouse needs two, as the name does.
        onClick={(event) => {
          if (event.detail === 0) setDraft(caption)
        }}
        onDoubleClick={() => setDraft(caption)}
        title={`${caption}\n${hint}`}
        type="button"
      >
        <span>{caption}</span>
      </button>
    )
  }
  const finish = (save: boolean) => {
    setDraft(undefined)
    const text = draft.replace(/\s+/g, ' ').trim()
    if (save && text !== caption) onChange(text)
  }
  return (
    <textarea
      aria-label={hint}
      // biome-ignore lint/a11y/noAutofocus: the person just asked to edit this text.
      autoFocus
      className="c4a-artboard-caption c4a-artboard-caption-edit"
      maxLength={280}
      onBlur={() => finish(true)}
      onChange={(event) => setDraft(event.target.value)}
      onFocus={(event) => event.target.select()}
      onKeyDown={(event) => {
        // The canvas's shortcuts (Delete, Space, ⌘Z) are not for this field.
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault()
          finish(event.key === 'Enter')
        }
      }}
      onKeyUp={(event) => event.stopPropagation()}
      rows={2}
      value={draft}
    />
  )
}

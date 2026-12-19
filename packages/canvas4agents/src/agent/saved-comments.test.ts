import { describe, expect, it } from 'vitest'
import { replySavedComment, toLiveComments } from './saved-comments.js'

// With no editor open, the agent's reply is written into the saved comments as the editor writes
// it, so the editor shows it once it opens the file.

describe('replySavedComment', () => {
  it('adds the reply to the comment with the id, and nothing without one', () => {
    const saved = [
      { id: 'c1', artboardId: 'home', body: 'Bigger', path: '0', extra: true },
      { id: 'c2', artboardId: 'home', body: 'Other', replies: [{ author: 'user', body: 'Hm' }] },
    ]
    const now = new Date('2026-12-19T10:00:00Z')
    const next = replySavedComment(saved, 'c2', 'Done', now)
    expect(next?.[0]).toBe(saved[0])
    expect(next?.[1]).toMatchObject({
      replies: [
        { author: 'user', body: 'Hm' },
        { author: 'assistant', authorName: null, body: 'Done', createdAt: now.toISOString() },
      ],
    })
    expect(toLiveComments(next ?? [])[1]?.replies.at(-1)).toEqual({
      author: 'assistant',
      authorName: null,
      body: 'Done',
    })
    expect(replySavedComment(saved, 'nope', 'Done')).toBeUndefined()
  })
})

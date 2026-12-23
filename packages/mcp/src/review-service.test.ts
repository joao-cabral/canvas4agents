// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { REVIEW_SERVICE_URL, reviewServiceUrl } from './review-service.js'

const withSetting = (value?: string, http = false) =>
  reviewServiceUrl({ http, env: { CANVAS4AGENTS_REVIEW_URL: value } })

describe('reviewServiceUrl', () => {
  it('is the public service unless another one is set', () => {
    expect(withSetting()).toBe(REVIEW_SERVICE_URL)
    expect(withSetting('')).toBe(REVIEW_SERVICE_URL)
    expect(withSetting('http://localhost:8787')).toBe('http://localhost:8787')
  })

  it('is off with "off", and always over HTTP', () => {
    expect(withSetting('off')).toBeUndefined()
    expect(withSetting(' OFF ')).toBeUndefined()
    expect(withSetting(undefined, true)).toBeUndefined()
    expect(withSetting('https://review.example', true)).toBeUndefined()
  })
})

import { describe, expect, test } from 'vitest'
import { pageBreakpoints } from './breakpoints.js'

const page = (css: string) => `<html><head><style>${css}</style></head><body></body></html>`

describe('pageBreakpoints', () => {
  test('both ways of writing one breakpoint are the same width', () => {
    expect(
      pageBreakpoints(
        page(`@media (max-width: 767px) { a { color: red } }
          @media (max-width: 767.98px) { a { color: red } }
          @media (min-width: 768px) { a { color: blue } }
          @media (width < 48em) { a { color: green } }`),
      ),
    ).toEqual([768])
  })

  test('reads range syntax in both directions, sorted', () => {
    expect(pageBreakpoints(page('@media (30rem <= width < 1024px) { a { color: red } }'))).toEqual([
      480, 1024,
    ])
    expect(pageBreakpoints(page('@media (width > 600px) { a { color: red } }'))).toEqual([601])
  })

  test('finds queries nested in other rules', () => {
    expect(
      pageBreakpoints(
        page('@layer x { .a { color: red; @media (min-width: 640px) { color: blue } } }'),
      ),
    ).toEqual([640])
  })

  test('leaves out print, heights, containers, comments and empty blocks', () => {
    expect(
      pageBreakpoints(
        page(`/* @media (min-width: 100px) { a { color: red } } */
          @media print and (min-width: 200px) { a { color: red } }
          @media (max-height: 300px) { a { color: red } }
          @media (max-width: 400px) { }
          @container card (min-width: 500px) { a { color: red } }`),
      ),
    ).toEqual([])
    expect(pageBreakpoints('<p>@media (min-width: 900px) { a { color: red } }</p>')).toEqual([])
  })
})

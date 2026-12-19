import { describe, expect, it } from 'vitest'
import { draftInput, PartialJsonReader, type PartialNode } from './partial-json.js'

/** The plain value of a node, open strings and containers included. */
function plain(node: PartialNode | undefined): unknown {
  if (!node) return undefined
  switch (node.kind) {
    case 'object':
      return Object.fromEntries([...node.entries].map(([key, value]) => [key, plain(value)]))
    case 'array':
      return node.items.map(plain)
    default:
      return node.value
  }
}

function read(chunks: readonly string[]) {
  const reader = new PartialJsonReader()
  for (const chunk of chunks) reader.push(chunk)
  return reader
}

/** Every way to cut `text` in pieces of `size`, starting at each offset below `size`. */
function cuts(text: string, size: number): string[][] {
  const all: string[][] = []
  for (let offset = 0; offset < size; offset++) {
    const pieces = [text.slice(0, offset)]
    for (let i = offset; i < text.length; i += size) pieces.push(text.slice(i, i + size))
    all.push(pieces)
  }
  return all
}

const INPUT = {
  group: 'Pricing "card"',
  artboards: [
    {
      name: 'Calm ✨',
      html: '<!doctype html><html><head><style>body{font:16px "Inter"}</style></head><body><h1>Prix\\été 😀</h1>\n\t<p>a/b</p></body></html>',
      width: 480,
    },
    { name: 'Bold', html: '<p>\u0001\u2028</p>', width: 1.5e3 },
  ],
}

describe('partial JSON reader', () => {
  it('reads the whole value however the text is cut', () => {
    const text = JSON.stringify(INPUT, null, 1)
    for (const size of [1, 2, 3, 7]) {
      for (const pieces of cuts(text, size)) {
        const reader = read(pieces)
        expect(reader.failed).toBe(false)
        expect(plain(reader.root)).toEqual(INPUT)
      }
    }
  })

  it('reads escapes cut anywhere, including \\u escapes and surrogate pairs', () => {
    const text = '{"html":"\\u00e9\\ud83d\\ude00\\"\\\\\\/\\n"}'
    for (const pieces of cuts(text, 1)) {
      expect(plain(read(pieces).root)).toEqual({ html: 'é😀"\\/\n' })
    }
  })

  it('shows open strings, containers and numbers as far as they go', () => {
    const reader = read(['{"artboards":[{"name":"Ho', 'me","html":"<h1>Hel'])
    const root = reader.root
    expect(root?.kind).toBe('object')
    expect(plain(root)).toEqual({ artboards: [{ name: 'Home', html: '<h1>Hel' }] })
    reader.push('lo</h1>","width":12')
    expect(plain(reader.root)).toEqual({
      artboards: [{ name: 'Home', html: '<h1>Hello</h1>', width: 12 }],
    })
    reader.push('80}]}')
    expect(plain(reader.root)).toEqual({
      artboards: [{ name: 'Home', html: '<h1>Hello</h1>', width: 1280 }],
    })
    expect(reader.root?.done).toBe(true)
  })

  it('stops at text that is not JSON and keeps what it read', () => {
    const reader = read(['{"artboards":[{"name":"A"', '} oops'])
    expect(reader.failed).toBe(true)
    expect(plain(reader.root)).toEqual({ artboards: [{ name: 'A' }] })
    reader.push('{"more":1}')
    expect(plain(reader.root)).toEqual({ artboards: [{ name: 'A' }] })
    expect(read(['{"a":tru,']).failed).toBe(true)
    expect(read(['{"a":"\\x"}']).failed).toBe(true)
    expect(read(['[1,]']).failed).toBe(true)
  })

  it('reads empty containers and literals', () => {
    expect(plain(read(['{"a":[],"b":{},"c":true,"d":null,"e":false,"f":-0.5}']).root)).toEqual({
      a: [],
      b: {},
      c: true,
      d: null,
      e: false,
      f: -0.5,
    })
  })
})

describe('canvas_create draft', () => {
  it('names an artboard once its name is complete and keeps open html', () => {
    const at = (text: string) => draftInput(read([text]).root)
    expect(at('')).toEqual({ artboards: [] })
    expect(at('{"artboards":[{"name":"Ho')).toEqual({ artboards: [{ html: '', done: false }] })
    expect(at('{"group":"Hero","artboards":[{"name":"Home","html":"<p>a')).toEqual({
      group: 'Hero',
      artboards: [{ name: 'Home', html: '<p>a', done: false }],
    })
    expect(at('{"artboards":[{"name":" Home ","width":480,"html":"<p></p>"},{"na')).toEqual({
      artboards: [
        { name: 'Home', width: 480, html: '<p></p>', done: true },
        { html: '', done: false },
      ],
    })
    // A width is used once the number is complete.
    expect(at('{"artboards":[{"name":"A","width":4')).toEqual({
      artboards: [{ name: 'A', html: '', done: false }],
    })
  })

  it('ignores what is not the tool input shape', () => {
    expect(draftInput(read(['[1,2]']).root)).toEqual({ artboards: [] })
    expect(draftInput(read(['{"artboards":[1,{"html":2}]}']).root)).toEqual({
      artboards: [{ html: '', done: false }],
    })
  })
})

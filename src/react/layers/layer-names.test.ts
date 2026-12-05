import { describe, expect, test } from 'vitest'
import { canvasEn } from '../i18n/en.js'
import { elementLabel, layerName } from './layer-names.js'

const t = canvasEn.layer
const node = (tag: string, extra: Partial<Parameters<typeof elementLabel>[0]> = {}) => ({
  tag,
  id: '',
  marker: null,
  ...extra,
})

// The layer name is what people read in the tree, outlines and comments; a regression here shows
// raw tags ("<div>") or loses the section name an agent gave.
describe('layer names', () => {
  test('a contract marker names the block, with its value', () => {
    expect(layerName(node('div', { marker: { name: 'section', value: 'pricing' } }), t)).toBe(
      'Section · pricing',
    )
    expect(layerName(node('a', { marker: { name: 'cta', value: '' } }), t)).toBe('Button')
  })

  test('the role of the tag beats the raw tag; ids tell sections and groups apart', () => {
    expect(layerName(node('h2'), t)).toBe('Heading 2')
    expect(layerName(node('section', { id: 'faq' }), t)).toBe('Section #faq')
    expect(layerName(node('div'), t)).toBe('Group')
    expect(layerName(node('my-widget'), t)).toBe('<my-widget>')
  })

  test('an app kind label wins over the layer name, but only for known kinds', () => {
    const labels = { gallery: 'Gallery' }
    expect(elementLabel(node('div', { kind: 'gallery' }), t, labels)).toBe('Gallery')
    expect(elementLabel(node('div', { kind: 'other' }), t, labels)).toBe('Group')
  })
})

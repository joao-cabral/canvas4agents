import { describe, expect, test } from 'vitest'
import type { Draft } from '../../agent/activity.js'
import { createCanvasCopy } from '../i18n/index.js'
import {
  creatingLabel,
  failureText,
  firstSlotLeft,
  fitCamera,
  slotCount,
  slotLefts,
  slotWidth,
} from './drafts.js'

// A placeholder must stand exactly where the canvas will put the artboard, or the swap to the
// real artboard jumps; and its label must say what is being made as soon as the input names it.

const copy = createCanvasCopy('en').presence
const DRAFT: Draft = { call: 'c', project: 'p', state: 'writing', artboards: [], at: 1 }

describe('drafts', () => {
  test('say what is being made once the input names it', () => {
    expect(creatingLabel(DRAFT, copy)).toBe('Creating a new artboard')
    expect(creatingLabel({ ...DRAFT, artboards: [{ html: '', done: false }] }, copy)).toBe(
      'Creating a new artboard',
    )
    expect(
      creatingLabel({ ...DRAFT, artboards: [{ name: 'Home', html: '', done: false }] }, copy),
    ).toBe('Creating Home')
    expect(
      creatingLabel(
        { ...DRAFT, group: 'Hero', artboards: [{ name: 'Calm', html: '', done: false }] },
        copy,
      ),
    ).toBe('Creating Hero')
    expect(failureText({ ...DRAFT, reason: 'interrupted' }, copy, 'The agent')).toBe(
      'The agent stopped before creating the artboard',
    )
    expect(failureText({ ...DRAFT, group: 'Hero', reason: 'failed' }, copy, 'The agent')).toBe(
      'The agent could not create Hero',
    )
    expect(failureText({ ...DRAFT, group: 'Hero', reason: 'timeout' }, copy, 'Agent')).toBe(
      'Gave up waiting for Hero',
    )
  })

  test('lay placeholders out where the canvas puts new artboards', () => {
    expect(slotCount(DRAFT)).toBe(1)
    expect(firstSlotLeft(undefined)).toBe(0)
    expect(firstSlotLeft(1280)).toBe(1344)
    expect(slotLefts(1344, [slotWidth(480, 'desktop'), slotWidth(undefined, 'desktop')])).toEqual([
      1344, 1888,
    ])
    expect(slotWidth(480, 'mobile')).toBe(390)
    // A width the canvas would not take falls back to the default.
    expect(slotWidth(10, 'desktop')).toBe(1280)
    // The fit of an empty canvas: at most 100%, centered, below the view bar and headers.
    expect(fitCamera(1600, 1280)).toEqual({ zoom: 1, x: 160, y: 92 })
    expect(fitCamera(704, 1280)).toEqual({ zoom: 0.5, x: 32, y: 92 })
  })
})

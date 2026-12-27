import { expect, test } from 'vitest'
import { pageBackground } from './page-background.js'

// Shown before a page has an image: a wrong color flashes when the page appears, and anything but a
// color (a url) would load from the page into the app.
const page = (css: string, body = '<body>') => `<html><head><style>${css}</style></head>${body}`

test('the page background is read from its own rules', () => {
  expect(pageBackground(page('body{margin:0;background:#0b0b0c;color:#fff}'))).toBe('#0b0b0c')
  expect(
    pageBackground(
      page(':root{--bg:var(--ink);--ink:#101820} html,body{background-color:var(--bg)}'),
    ),
  ).toBe('#101820')
  expect(pageBackground(page('body{background:var(--none, rgb(1, 2, 3))}'))).toBe('rgb(1, 2, 3)')
  expect(pageBackground(page('', '<body style="background:#abc">'))).toBe('#abc')
  // The first color of a gradient; the address of an image never leaves.
  expect(
    pageBackground(
      page('body{background:url(https://x.example/a.png) , linear-gradient(180deg,#eef2ff,#fff)}'),
    ),
  ).toBe('#eef2ff')
})

test('another screen, a comment or no color leave it white', () => {
  expect(
    pageBackground(page('@media (max-width:600px){body{background:#000}} .body{background:#111}')),
  ).toBe('#ffffff')
  expect(pageBackground(page('/* body{background:#000} */ body{background:transparent}'))).toBe(
    '#ffffff',
  )
  expect(pageBackground('<p>No styles</p>')).toBe('#ffffff')
})

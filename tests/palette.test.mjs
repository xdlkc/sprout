import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runtime, personal } from './runtime.mjs'

const source = path => readFileSync(new URL('../miniprogram/' + path, import.meta.url), 'utf8')
const palette = source('templates/palette.wxss')

// Read the declarations used by the native WebView, including the selected-day overrides.
function colorsFor(selector) {
  const colors = {}
  for (const [, selectors, body] of palette.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    if (!selectors.split(',').some(s => s.trim() === selector)) continue
    for (const [, name, color] of body.matchAll(/--([\w-]+):\s*(#[\da-f]{6})/gi)) colors[name] = color
  }
  return colors
}

function luminance(hex) {
  assert.match(hex, /^#[\da-f]{6}$/i)
  const [r, g, b] = hex.slice(1).match(/../g).map(channel => {
    const c = parseInt(channel, 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(foreground, background, threshold) {
  const a = luminance(foreground), b = luminance(background)
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  assert.ok(ratio >= threshold, `${foreground} on ${background} has contrast ${ratio.toFixed(2)}, expected ≥ ${threshold}`)
}

const day = colorsFor('.screen')
const night = { ...day, ...colorsFor('.night') }
const plots = Object.keys(day).filter(name => name.startsWith('plot-'))

for (const [mode, colors] of Object.entries({ day, night })) {
  test(mode + ' primary and secondary text remain legible on journal surfaces', () => {
    for (const surface of ['paper', 'card', 'wash', 'sage', 'peach', 'wheat', 'lilac', 'sky', 'blush']) {
      for (const text of ['ink', 'muted', 'green']) contrast(colors[text], colors[surface], 4.5)
    }
    contrast('#fffef5', colors.action, 4.5)
    contrast(colors.alert, colors.peach, 4.5)
    contrast(colors.clay, colors.wheat, 4.5)
  })

  test(mode + ' trend columns, activity dots and selected days keep graphical contrast', () => {
    contrast(colors.column, colors.card, 3)
    assert.ok(plots.length >= 6)
    for (const plot of plots) {
      contrast(colors[plot], colors.card, 3)
      contrast(colors[plot], colors.wash, 3)
      contrast(colorsFor('.care-date.chosen')[plot], colors.action, 3)
      contrast(colorsFor('.care-legend .chosen')[plot], colors.action, 3)
    }
  })
}

test('pump, forecast and empty album panels use theme surfaces even when opened at night', () => {
  for (const [file, selector] of [
    ['pages/home/index.wxss', '.pump-summary-line'],
    ['pages/trends/index.wxss', '.trends-forecast-item'],
    ['templates/home-viewer.wxss', '.viewer-photo-empty']
  ]) {
    const block = source(file).split(selector + ' {')[1]?.split('}')[0]
    const token = block?.match(/background:\s*var\(--([\w-]+)\)/)?.[1]
    assert.ok(token, selector + ' must use a theme background')
    for (const color of ['ink', 'muted', 'green']) contrast(night[color], night[token], 4.5)
  }
})

test('night switch keeps the native header, background and tab icons synchronized', t => {
  const h = runtime(t)
  personal(h)
  const home = h.show('home')
  let header, background
  wx.setNavigationBarColor = opts => { header = opts.backgroundColor }
  wx.setBackgroundColor = opts => { background = opts.backgroundColor }
  const stroke = image => Buffer.from(image.split(',')[1], 'base64').toString().match(/stroke="(#[\da-f]+)"/i)[1]
  for (const colors of [night, day]) {
    home.toggleNight()
    assert.equal(header, colors.paper)
    assert.equal(background, colors.paper)
    const tab = home.getTabBar().data.tabs[0]
    contrast(stroke(tab.image), colors.card, 3)
    contrast(stroke(tab.active), colors.green, 3)
  }
})

const bands = require('./who-data')
const { days, dateKey, timeKey, epoch, shift, round, clamp } = require('./date')
const { measures } = require('./catalog')
const { svgURI } = require('./icons')
const DAYS_PER_MONTH = 30.4375
const zooms = [
  { key: '7d', label: '1周' }, { key: '1m', label: '1月' },
  { key: 3, label: '3月' }, { key: 6, label: '6月' }, { key: 12, label: '12月' }
]
function correction(b, corrected) {
  return corrected && b.gest < 37 ? (40 - b.gest) * 7 : 0
}
function age(b, day, corrected) {
  return (days(b.birth, day) - correction(b, corrected)) / DAYS_PER_MONTH
}
// The domain uses days on the age scale. Rolling windows include the entire selected calendar day.
function chartWindow(b, day, offset, zoom) {
  const actual = days(b.birth, day)
  let range = zoom
  if (range !== '7d' && range !== '1m') {
    const months = (actual - offset) / DAYS_PER_MONTH
    range = Number(zoom)
    if (![1, 3, 6, 12].includes(range))
      range = months <= 1 ? '1m' : [3, 6, 12].find((m) => m >= months) || 12
  }
  if (range === '7d' || (range === '1m' && actual > 30)) {
    const span = range === '7d' ? 7 : 30
    const first = Math.max(0, actual - span + 1)
    const last = actual === 0 ? 7 : actual
    const ticks = [...new Set([0, 1, 2, 3].map((i) => first + Math.round((last - first) * i / 3)))]
      .map((d) => ({ at: d - offset, label: shift(b.birth, d).slice(5) }))
    return { key: range, months: range === '7d' ? 7 / DAYS_PER_MONTH : 1, start: first - offset,
      end: last - offset + (actual === 0 ? 0 : 1), ticks }
  }
  // Numeric month arguments retain their original, birth-anchored range.
  const months = range === '1m' ? 1 : range
  const ticks = months === 1 ? [0, 10, 20, 30].map((d) => ({ at: d, label: d + '天' })) :
    [0, months / 3, months * 2 / 3, months].map((n) => ({ at: n * DAYS_PER_MONTH, label: n + '月' }))
  return { key: months === 1 ? '1m' : months, months, start: 0, end: months * DAYS_PER_MONTH, ticks }
}

function reference(rows, month) {
  if (month < 0 || month > rows.length - 1) return null
  const lo = Math.floor(month), hi = Math.ceil(month)
  return rows[lo].map((v, i) => v + (rows[hi][i] - v) * (month - lo))
}

function callout(point, unit) {
  if (!point) return null
  const text = point.value + unit + ' · ' + point.shortDay
  const width = 14 + text.length * 6.4, height = 20
  const left = clamp(point.x - width / 2, 34, 290 - width)
  const top = clamp(point.y < 12 + height + 8 ? point.y + 8 : point.y - height - 8, 12, 138 - height)
  return { text, left, top, width, height }
}

function chart(b, day, metric, corrected, zoom, selectedId) {
  const offset = correction(b, corrected), cutoff = epoch(shift(day, 1))
  const range = chartWindow(b, day, offset, zoom)
  const rows = bands[metric][b.sex], unit = measures[metric][1]
  const history = b.records.filter((r) => r.type === 'growth' && Number.isFinite(r[metric]) && r.at < cutoff)
    .sort((a, b) => a.at - b.at)
  const readings = []
  for (const [i, r] of history.entries()) {
    const day = dateKey(r.at), whole = days(b.birth, day) - offset
    if (whole < range.start || whole > range.end) continue
    const midnight = epoch(day)
    const at = whole + (r.at - midnight) / (epoch(shift(day, 1)) - midnight)
    const month = at / DAYS_PER_MONTH, ref = reference(rows, month)
    const delta = i ? round(r[metric] - history[i - 1][metric], 2) : 0
    readings.push({
      id: r.id, month, ageDays: at, value: r[metric], day, shortDay: day.slice(5), time: timeKey(r.at),
      ageLabel: (offset ? '纠正日龄 ' : '日龄 ') + whole + ' 天',
      deltaLabel: i ? '较上次 ' + (delta > 0 ? '+' : '') + delta + ' ' + unit : '首次记录',
      p3: ref && round(ref[0], 2), p50: ref && round(ref[1], 2), p97: ref && round(ref[2], 2)
    })
  }
  // Include late readings on the last date of a fixed month range, too.
  const end = Math.max(range.end, readings[readings.length - 1]?.ageDays ?? range.end)
  const first = Math.max(0, range.start / DAYS_PER_MONTH), last = Math.min(rows.length - 1, end / DAYS_PER_MONTH)
  const samples = []
  if (first <= last) samples.push(first)
  for (let month = Math.floor(first) + 1; month < last; month++) samples.push(month)
  if (last > first) samples.push(last)
  const refs = samples.map((m) => reference(rows, m))
  const bounds = refs.length ? refs : [rows[clamp(Math.floor(first), 0, rows.length - 1)]]
  const min = Math.floor(Math.min(...bounds.map((r) => r[0]), ...readings.map((r) => r.value)))
  const max = Math.ceil(Math.max(...bounds.map((r) => r[2]), ...readings.map((r) => r.value))) + 0.5
  const x = (d) => round(32 + (d - range.start) / (end - range.start) * 260, 2),
    y = (n) => round(146 - ((n - min) / (max - min)) * 125, 2)
  const lines = [0, 1, 2].map((p) => refs.map((r, i) => [x(samples[i] * DAYS_PER_MONTH), y(r[p])]))
  const points = readings.map((r) => ({ ...r, x: x(r.ageDays), y: y(r.value) }))
  const selected = points.find((p) => p.id === selectedId) || points[points.length - 1] || null
  const horizontal = [0, 1, 2, 3].map((i) => ({
    n: round(min + ((max - min) * i) / 3),
    y: y(min + ((max - min) * i) / 3)
  }))
  const ticks = range.ticks.map((t) => ({ n: t.at / DAYS_PER_MONTH, x: x(t.at), label: t.label }))
  return { months: range.months, rangeKey: range.key, lines, points, selected,
    horizontal, ticks, callout: callout(selected, unit) }
}
// Canvas and the SVG fallback share colors as well as coordinates.
const dayChart = {
  axis: '#696e6b',
  grid: '#e5e4df',
  range: '#eaf2ed',
  line: '#557e65',
  guide: '#a38b78',
  data: '#ac5c37',
  card: '#ffffff',
  border: '#cba689',
  label: '#73492e'
}
const nightChart = {
  axis: '#b8bfbb',
  grid: '#404a45',
  range: '#2b4037',
  line: '#92bd97',
  guide: '#c1a08b',
  data: '#ffb783',
  card: '#222d2a',
  border: '#cba689',
  label: '#efbd8e'
}
function fallback(g, night = false) {
  const color = night ? nightChart : dayChart
  const pill = g.callout
  const coords = (arr) => arr.map((p) => p.join(',')).join(' ')
  const poly = (points, color, width, dash = '') => points.length ?
    `<polyline points="${coords(points)}" stroke="${color}" fill="none" stroke-width="${width}" ${dash}/>` : ''
  const axes = g.horizontal.map((t) =>
    `<path d="M32 ${t.y}h260" stroke="${color.grid}" stroke-dasharray="2 3"/>` +
    `<text x="27" y="${t.y + 4}" text-anchor="end">${t.n}</text>`).join('')
  const outline = g.lines[0].concat(g.lines[2].slice().reverse())
  const band = outline.length ? `<polygon points="${coords(outline)}" fill="${color.range}"/>` : ''
  const lines = g.lines.map((line, i) =>
    poly(line, color.line, i === 1 ? 2 : 1, i === 1 ? '' : 'stroke-dasharray="4 3"')).join('')
  const guide = pill ? `<path d="M${g.selected.x} 18V146" stroke="${color.guide}" stroke-dasharray="3 3"/>` : ''
  const trace = poly(g.points.map((p) => [p.x, p.y]), color.data, 2.5)
  const dots = g.points.map((p) => {
    const style = p === g.selected ? `r="5" stroke="${color.card}" stroke-width="1.5"` : 'r="3"'
    return `<circle cx="${p.x}" cy="${p.y}" ${style} fill="${color.data}"/>`
  }).join('')
  const ticks = g.ticks.map((t) => `<text x="${t.x}" y="166" text-anchor="middle">${t.label}</text>`).join('')
  const label = pill ?
    `<rect x="${pill.left}" y="${pill.top}" width="${pill.width}" height="${pill.height}" rx="9" fill="${color.card}" stroke="${color.border}"/>` +
    `<text x="${pill.left + pill.width / 2}" y="${pill.top + 13.5}" text-anchor="middle" fill="${color.label}">${pill.text}</text>` : ''
  return svgURI(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 312 174" preserveAspectRatio="none" font-family="sans-serif" font-size="10" fill="${color.axis}">` +
    axes + band + lines + guide + trace + dots + ticks + label + '</svg>')
}
function draw(canvas, width, height, dpr, g, night = false) {
  const color = night ? nightChart : dayChart
  const w = Math.round(width * dpr), h = Math.round(height * dpr)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const c = canvas.getContext('2d')
  c.setTransform(w / 312, 0, 0, h / 174, 0, 0)
  c.clearRect(0, 0, 312, 174)
  c.lineWidth = 1
  c.font = '10px sans-serif'
  c.fillStyle = color.axis
  c.textAlign = 'right'
  function path(points) {
    c.beginPath()
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  }
  g.horizontal.forEach((t) => {
    c.fillText(String(t.n), 27, t.y + 4)
    path([
      [32, t.y],
      [292, t.y]
    ])
    c.strokeStyle = color.grid
    c.setLineDash([2, 3])
    c.stroke()
  })
  path(g.lines[0].concat(g.lines[2].slice().reverse()))
  c.closePath()
  c.fillStyle = color.range
  c.fill()
  g.lines.forEach((l, i) => {
    path(l)
    c.setLineDash(i === 1 ? [] : [4, 3])
    c.strokeStyle = color.line
    c.lineWidth = i === 1 ? 2 : 1
    c.stroke()
  })
  if (g.selected) {
    path([[g.selected.x, 18], [g.selected.x, 146]])
    c.setLineDash([3, 3])
    c.strokeStyle = color.guide
    c.lineWidth = 1
    c.stroke()
  }
  c.setLineDash([])
  path(g.points.map((p) => [p.x, p.y]))
  c.strokeStyle = color.data
  c.lineWidth = 2.5
  c.stroke()
  g.points.forEach((p) => {
    c.beginPath()
    c.arc(p.x, p.y, p === g.selected ? 5 : 3, 0, Math.PI * 2)
    c.fillStyle = color.data
    c.fill()
    if (p === g.selected) {
      c.strokeStyle = color.card
      c.lineWidth = 1.5
      c.stroke()
    }
  })
  c.fillStyle = color.axis
  c.textAlign = 'center'
  g.ticks.forEach((t) => c.fillText(t.label, t.x, 166))
  if (g.callout) {
    const { left, top, width, height, text } = g.callout
    const right = left + width, bottom = top + height
    c.beginPath()
    c.moveTo(left + 9, top)
    c.arcTo(right, top, right, bottom, 9)
    c.arcTo(right, bottom, left, bottom, 9)
    c.arcTo(left, bottom, left, top, 9)
    c.arcTo(left, top, right, top, 9)
    c.closePath()
    c.fillStyle = color.card
    c.fill()
    c.strokeStyle = color.border
    c.lineWidth = 1
    c.stroke()
    c.fillStyle = color.label
    c.fillText(text, left + width / 2, top + 13.5)
  }
}
module.exports = { bands, zooms, age, chart, fallback, draw }

const bands = require('./who-data')
const { days, dateKey, round } = require('./date')
const { svgURI } = require('./icons')
function age(b, day, corrected) {
  const actual = days(b.birth, day)
  return (actual - (corrected && b.gest < 37 ? (40 - b.gest) * 7 : 0)) / 30.4375
}
function chart(b, day, metric, corrected, zoom, selectedId) {
  const months = zoom || [3, 6, 12].find((v) => v >= age(b, day, corrected)) || 12
  const rows = bands[metric][b.sex].slice(0, months + 1)
  const measures = b.records
    .filter((r) => r.type === 'growth' && Number.isFinite(r[metric]) && dateKey(r.at) <= day)
    .map((r) => ({
      id: r.id,
      month: age(b, dateKey(r.at), corrected),
      value: r[metric],
      day: dateKey(r.at)
    }))
    .filter((r) => r.month >= 0 && r.month <= months)
    .sort((a, c) => a.month - c.month)
  const min = Math.floor(Math.min(...rows.map((r) => r[0]), ...measures.map((r) => r.value)))
  const max = Math.ceil(Math.max(...rows.map((r) => r[2]), ...measures.map((r) => r.value))) + 0.5
  const x = (m) => round(32 + (m / months) * 260, 2),
    y = (n) => round(146 - ((n - min) / (max - min)) * 125, 2)
  const lines = [0, 1, 2].map((p) => rows.map((r, m) => [x(m), y(r[p])]))
  const points = measures.map((r) => ({ ...r, x: x(r.month), y: y(r.value) }))
  const selected = points.find((p) => p.id === selectedId) || points[points.length - 1] || null
  const horizontal = [0, 1, 2, 3].map((i) => ({
    n: round(min + ((max - min) * i) / 3),
    y: y(min + ((max - min) * i) / 3)
  }))
  const ticks = [0, months / 3, (months * 2) / 3, months].map((m) => ({ n: m, x: x(m) }))
  return { months, lines, points, selected, horizontal, ticks }
}
function fallback(g) {
  const coords = (arr) => arr.map((p) => p.join(',')).join(' ')
  const poly = (points, color, dashed) =>
    '<polyline points="' +
    coords(points) +
    '" stroke="' +
    color +
    '" fill="none" stroke-width="1.8" ' +
    (dashed ? 'stroke-dasharray="4 3"' : '') +
    '/>'
  const axes = g.horizontal
    .map(
      (t) =>
        '<path d="M32 ' +
        t.y +
        'h260" stroke="#d9dfd3" stroke-dasharray="2 3"/><text x="27" y="' +
        (t.y + 4) +
        '" text-anchor="end">' +
        t.n +
        '</text>'
    )
    .join('')
  return svgURI(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 312 174" font-size="10" fill="#617168">' +
      axes +
      '<polygon points="' +
      coords(g.lines[0].concat(g.lines[2].slice().reverse())) +
      '" fill="#e5eddf"/>' +
      g.lines.map((l, i) => poly(l, '#709478', i !== 1)).join('') +
      poly(
        g.points.map((p) => [p.x, p.y]),
        '#ba7552'
      ) +
      g.points
        .map(
          (p) =>
            '<circle cx="' +
            p.x +
            '" cy="' +
            p.y +
            '" r="' +
            (p === g.selected ? 4.5 : 3) +
            '" fill="#ba7552"/>'
        )
        .join('') +
      g.ticks
        .map((t) => '<text x="' + t.x + '" y="166" text-anchor="middle">' + t.n + '月</text>')
        .join('') +
      '</svg>'
  )
}
function draw(canvas, width, height, dpr, g) {
  const w = Math.round(width * dpr), h = Math.round(height * dpr)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const c = canvas.getContext('2d')
  c.setTransform(w / 312, 0, 0, h / 174, 0, 0)
  c.clearRect(0, 0, 312, 174)
  c.lineWidth = 1
  c.font = '10px sans-serif'
  c.fillStyle = '#617168'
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
    c.strokeStyle = '#d9dfd3'
    c.setLineDash([2, 3])
    c.stroke()
  })
  path(g.lines[0].concat(g.lines[2].slice().reverse()))
  c.closePath()
  c.fillStyle = '#e5eddf'
  c.fill()
  g.lines.forEach((l, i) => {
    path(l)
    c.setLineDash(i === 1 ? [] : [4, 3])
    c.strokeStyle = '#709478'
    c.lineWidth = i === 1 ? 2 : 1
    c.stroke()
  })
  c.setLineDash([])
  path(g.points.map((p) => [p.x, p.y]))
  c.strokeStyle = '#ba7552'
  c.lineWidth = 2.5
  c.stroke()
  g.points.forEach((p) => {
    c.beginPath()
    c.arc(p.x, p.y, p === g.selected ? 4.5 : 3, 0, Math.PI * 2)
    c.fillStyle = '#ba7552'
    c.fill()
  })
  c.fillStyle = '#617168'
  c.textAlign = 'center'
  g.ticks.forEach((t) => c.fillText(t.n + '月', t.x, 166))
}
module.exports = { bands, age, chart, fallback, draw }

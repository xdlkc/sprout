const { clock } = require('./date')
function start(type, at, d = {}) {
  return {
    type,
    started: at,
    anchor: at,
    side: d.side || '左侧',
    method: d.method || '自主入睡',
    segments: []
  }
}
function intervals(t, now) {
  return t.segments.concat(t.anchor == null || now <= t.anchor ? [] : [[t.anchor, now, t.side]])
}
function elapsed(t, now = Date.now(), side) {
  return intervals(t, now).reduce((n, [a, b, s]) => n + (!side || s === side ? b - a : 0), 0)
}
function oppositeSide(side) {
  return side === '左侧' ? '右侧' : '左侧'
}
function change(t, action, now, side) {
  if (action === 'switch' && t.type === 'breast') {
    const nextSide = side || oppositeSide(t.side)
    return nextSide === t.side ? t : start('breast', now, { side: nextSide })
  }
  const running = t.anchor != null
  t.segments = intervals(t, now)
  if (action === 'switch') t.side = side || oppositeSide(t.side)
  t.anchor = (action === 'pause' ? !running : running) ? now : null
  return t
}
function record(t, now, completedSide) {
  const duration = elapsed(t, now)
  if (!duration) throw Error('请先开始计时')
  const base = { type: t.type, at: t.started, duration }
  if (t.type === 'breast') {
    // Finish can still receive a timer with both sides from an earlier app version.
    const sideTime = (side) => completedSide ? (completedSide === side ? duration : 0) : elapsed(t, now, side)
    return { ...base, side: t.side, drained: t.side, left: sideTime('左侧'), right: sideTime('右侧') }
  }
  return { ...base, end: now, method: t.method, segments: intervals(t, now).map(([a, b]) => [a, b]) }
}
function display(t, now = Date.now()) {
  if (!t) return null
  const total = clock(elapsed(t, now))
  const base = { type: t.type, side: t.side, running: t.anchor != null, total }
  if (t.type === 'breast') return { ...base, current: total }
  return {
    ...base,
    left: clock(elapsed(t, now, '左侧')),
    right: clock(elapsed(t, now, '右侧'))
  }
}
module.exports = { start, oppositeSide, change, elapsed, record, display }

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
function change(t, action, now, side) {
  const running = t.anchor != null
  t.segments = intervals(t, now)
  if (action === 'switch') t.side = side || (t.side === '左侧' ? '右侧' : '左侧')
  t.anchor = (action === 'pause' ? !running : running) ? now : null
}
function record(t, now) {
  const duration = elapsed(t, now)
  if (!duration) throw Error('请先开始计时')
  const base = { type: t.type, at: t.started, duration }
  if (t.type === 'breast')
    return {
      ...base,
      side: t.side,
      drained: t.side,
      left: elapsed(t, now, '左侧'),
      right: elapsed(t, now, '右侧')
    }
  return { ...base, end: now, method: t.method, segments: intervals(t, now).map(([a, b]) => [a, b]) }
}
function display(t, now = Date.now()) {
  if (!t) return null
  return {
    type: t.type,
    side: t.side,
    running: t.anchor != null,
    total: clock(elapsed(t, now)),
    left: clock(elapsed(t, now, '左侧')),
    right: clock(elapsed(t, now, '右侧'))
  }
}
module.exports = { start, change, elapsed, record, display }

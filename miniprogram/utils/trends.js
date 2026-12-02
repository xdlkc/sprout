const rec = require('./records')
const forecast = require('./forecast')
const { groups } = require('./catalog')
const { dateKey, timeKey, epoch, shift, days } = require('./date')
const barMetrics = ['奶量ml', '排便次数', '睡眠时长']
const barColors = ['#cf916c', '#cca755', '#ad99b5']
function lanes(b, day) {
  const start = epoch(day),
    end = epoch(shift(day, 1)),
    span = end - start,
    predicted = forecast.laneForecasts(b, day),
    laneForecasts = [predicted.feedBlocks || [], predicted.poopBlocks || [], [], []]
  return ['喝奶', '便尿', '睡眠', '护理'].map((label, i) => {
    const blocks = []
    b.records
      .filter((r) => groups[i + 1].includes(r.type))
      .forEach((r) => {
        const parts = r.type === 'sleep' ? rec.slices(r, day) : [[r.at, r.at + (r.duration || 8 * 60000)]]
        parts.forEach(([a, z], part) => {
          if (z <= start || a >= end) return
          const left = Math.min(99, Math.max(0, ((a - start) * 100) / span))
          blocks.push({
            key: r.id + '-' + part,
            id: r.id,
            left,
            width: Math.min(
              100 - left,
              Math.max(1, ((Math.min(end, z) - Math.max(start, a)) * 100) / span)
            ),
            label: timeKey(a) + ' ' + rec.describe(r).title
          })
        })
      })
    return {
      label,
      filter: i + 1,
      color: ['#cf916c', '#82a6b6', '#b5a0bc', '#709478'][i],
      blocks,
      forecastBlocks: laneForecasts[i]
    }
  })
}
function week(b, day, metric) {
  const i = barMetrics.indexOf(metric)
  const rows = Array.from({ length: 7 }, (_, j) => {
    const d = shift(day, j - 6),
      s = rec.stats(b, d)
    return { day: d, label: d.slice(5).replace('-', '/'), value: [s.ml, s.poop, s.sleep][i] }
  })
  const top = Math.max(1, ...rows.map((r) => r.value))
  return {
    rows: rows.map((r) => ({ ...r, height: (r.value / top) * 100 })),
    unit: ['ml', '次', '小时'][i],
    color: barColors[i],
    filter: [1, 2, 3][i]
  }
}
function visit(b, day) {
  const s = rec.stats(b, day)
  const recent = b.records
    .filter((r) => r.type === 'growth' && dateKey(r.at) <= day)
    .sort((a, c) => c.at - a.at)
    .slice(0, 3)
  const alerts = rec
    .onDay(b, day)
    .map((r) => rec.alerts(r, b))
    .filter(Boolean)
  const temps = rec.onDay(b, day).filter((r) => r.sub === '量体温')
  const lines = [
    b.name +
      (b.demo ? '（示例）' : '') +
      ' · ' +
      (b.sex === 'girls' ? '女宝' : '男宝') +
      ' · 出生 ' +
      days(b.birth, day) +
      ' 天',
    day + ' · 出生孕周 ' + b.gest + ' 周',
    '瓶喂 ' + s.ml + ' ml · 亲喂 ' + s.breast + ' 分钟' + (s.pumpedMl > 0 ? ' · 吸奶器 ' + s.pumpedMl + ' ml' : ''),
    '排便 ' + s.poop + ' 次 · 排尿 ' + s.pee + ' 次 · 睡眠 ' + s.sleep + ' 小时'
  ]
  if (temps.length) lines.push('当日最高体温 ' + Math.max(...temps.map((r) => r.temp)) + '℃')
  lines.push('近期生长测量')
  if (!recent.length) lines.push('暂无测量记录')
  recent.forEach((r) =>
    lines.push(dateKey(r.at) + '  ' + rec.growthReadings(r, { compactLength: true }).join(' / '))
  )
  return lines.concat([...new Set(alerts)])
}
module.exports = { barMetrics, lanes, week, visit }

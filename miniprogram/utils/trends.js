const rec = require('./records')
const forecast = require('./forecast')
const { groups } = require('./catalog')
const { dateKey, timeKey, epoch, shift, days, round } = require('./date')
const barMetrics = ['奶量ml', '吸奶ml', '排便次数', '睡眠时长']
const barColors = ['var(--plot-clay)', 'var(--plot-teal)', 'var(--plot-blue)', 'var(--plot-violet)']
function lanes(b, day) {
  const start = epoch(day),
    end = epoch(shift(day, 1)),
    span = end - start,
    predicted = forecast.laneForecasts(b, day),
    laneForecasts = [predicted.feedBlocks || [], predicted.poopBlocks || [], [], [], []]
  const defs = [
    ['喝奶', 1, 'var(--plot-clay)', (r) => r.type === 'bottle' || (r.type === 'breast' && r.way !== '吸奶器')],
    ['便尿', 2, 'var(--plot-blue)', (r) => groups[2].includes(r.type)],
    ['睡眠', 3, 'var(--plot-violet)', (r) => groups[3].includes(r.type)],
    ['护理', 4, 'var(--plot-green)', (r) => groups[4].includes(r.type)],
    ['吸奶', 1, 'var(--plot-teal)', (r) => r.type === 'breast' && r.way === '吸奶器']
  ]
  return defs.map(([label, filter, color, match], i) => {
    const blocks = []
    b.records
      .filter(match)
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
            label: i === 4
              ? timeKey(a) + ' 吸奶 ' + (r.pumpedMl || 0) + ' ml' + (r.duration ? ' · ' + rec.nursingDuration(r.duration) : '')
              : timeKey(a) + ' ' + rec.describe(r).title
          })
        })
      })
    return {
      label,
      filter,
      color,
      blocks,
      forecastBlocks: laneForecasts[i]
    }
  })
}
function week(b, day, metric) {
  const i = Math.max(0, barMetrics.indexOf(metric))
  let totalMl = 0, totalPumpedMl = 0, totalPumpedCount = 0, totalPumpedMs = 0
  const rows = Array.from({ length: 7 }, (_, j) => {
    const d = shift(day, j - 6),
      s = rec.stats(b, d)
    totalMl += s.ml
    totalPumpedMl += s.pumpedMl
    totalPumpedCount += s.pumpedCount
    totalPumpedMs += s.pumpedMs
    return {
      day: d,
      label: d.slice(5).replace('-', '/'),
      value: [s.ml, s.pumpedMl, s.poop, s.sleep][i],
      ml: s.ml,
      bottleCount: s.bottleCount,
      breast: s.breast,
      pumpedMl: s.pumpedMl,
      pumpedCount: s.pumpedCount,
      pumpedMinutes: s.pumpedMinutes,
      pumpedDuration: s.pumpedDuration
    }
  })
  const top = Math.max(1, ...rows.map((r) => r.value))
  return {
    rows: rows.map((r) => ({ ...r, height: (r.value / top) * 100 })),
    unit: ['ml', 'ml', '次', '小时'][i],
    color: barColors[i],
    filter: [1, 1, 2, 3][i],
    totalMl,
    totalPumpedMl,
    totalPumpedCount,
    totalPumpedMinutes: round(totalPumpedMs / 60000),
    totalPumpedDuration: totalPumpedMs > 0 ? rec.nursingDuration(totalPumpedMs) : ''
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
    '瓶喂 ' + s.ml + ' ml · 亲喂 ' + s.breast + ' 分钟' +
      (s.pumpedMl > 0 ? ' · 吸奶器 ' + s.pumpedMl + ' ml' + (s.pumpedDuration ? '（' + s.pumpedDuration + '）' : '') : ''),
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

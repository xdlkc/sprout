const { dateKey, epoch, shift, addMonths, days, pad, prettyDay, round, validDay } = require('./date')
const { growthKeys, growthReadings, sleepSegments } = require('./records')
const { hasMeal } = require('./nutrition')

const weekdays = ['日', '一', '二', '三', '四', '五', '六']
const activities = [
  { key: 'feed', label: '喂养', color: 'var(--plot-clay)' },
  { key: 'diaper', label: '便尿', color: 'var(--plot-blue)' },
  { key: 'sleep', label: '睡眠', color: 'var(--plot-violet)' },
  { key: 'milestone', label: '成长、照护与餐饮', color: 'var(--plot-green)' }
]
const hour = 3600000
const bound = (value, start, end) => value < start ? start : value > end ? end : value

function dayTotals(log) {
  const meals = (log?.meals || []).filter(hasMeal).length
  const waterMl = log?.water || 0
  return {
    totalEntries: meals + Number(waterMl > 0), meals, waterMl,
    feeds: 0, milkMl: 0, breastMs: 0, pumpedMl: 0, pumpedMs: 0, sleepMs: 0, poop: 0, pee: 0,
    moments: 0, growth: 0, care: 0, health: 0, measurements: {}
  }
}

function addRecord(t, r) {
  t.totalEntries++
  switch (r.type) {
    case 'bottle':
      t.feeds++
      t.milkMl += r.ml || 0
      break
    case 'breast':
      t.feeds++
      if (r.way === '吸奶器') {
        t.pumpedMl += r.pumpedMl || 0
        t.pumpedMs += r.duration || 0
      } else t.breastMs += r.duration || 0
      break
    case 'pee': case 'poop': case 'care': case 'health':
      t[r.type]++
      break
    case 'moment':
      t.moments++
      break
    case 'growth':
      t.growth++
      for (const key of growthKeys) {
        const previous = t.measurements[key]
        if (Number.isFinite(r[key]) && (!previous || previous.at <= r.at))
          t.measurements[key] = { at: r.at, value: r[key] }
      }
      break
  }
}

function collectDays(b, first, last) {
  const byDay = new Map()
  for (let day = first; day <= last; day = shift(day, 1)) byDay.set(day, dayTotals(b?.days?.[day]))
  const start = epoch(first), end = epoch(shift(last, 1))
  const recordedDoses = new Set()
  for (const r of b?.records || []) {
    if (r.type === 'health' && r.dose) recordedDoses.add(r.dose)
    if (r.at >= start && r.at < end) addRecord(byDay.get(dateKey(r.at)), r)
    if (r.type !== 'sleep') continue
    // Paused intervals contribute no sleep. Each local midnight starts a new day's slice.
    for (const [a, z] of sleepSegments(r)) {
      let at = Math.max(start, a)
      const stop = Math.min(end, z)
      while (at < stop) {
        const day = dateKey(at), next = Math.min(stop, epoch(shift(day, 1)))
        byDay.get(day).sleepMs += next - at
        at = next
      }
    }
  }
  // Checklist-only vaccinations live outside records. A linked health record takes precedence.
  for (const [dose, day] of Object.entries(b?.checked || {})) {
    if (byDay.has(day) && !recordedDoses.has(dose)) addRecord(byDay.get(day), { type: 'health' })
  }
  return byDay
}

function dots(t) {
  const present = [t.feeds, t.poop + t.pee, t.sleepMs, t.growth + t.moments + t.health + t.care + t.meals + t.waterMl]
  return activities.filter((_, i) => present[i] > 0)
}

function summarizeMonth(byDay) {
  let activeDays = 0, totalEntries = 0, milkMl = 0, breastMs = 0, pumpedMl = 0, pumpedMs = 0
  let sleepMs = 0, sleepDays = 0, moments = 0, growth = 0, meals = 0, latestWeight = null
  for (const t of byDay.values()) {
    if (t.totalEntries || t.sleepMs) activeDays++
    totalEntries += t.totalEntries
    milkMl += t.milkMl
    breastMs += t.breastMs
    pumpedMl += t.pumpedMl
    pumpedMs += t.pumpedMs
    if (t.sleepMs > 0) sleepDays++
    sleepMs += t.sleepMs
    moments += t.moments
    growth += t.growth
    meals += t.meals
    if (t.measurements.weight) latestWeight = t.measurements.weight.value
  }
  return {
    activeDays, totalEntries, milkMl, breastMinutes: round(breastMs / 60000), pumpedMl,
    pumpedMinutes: round(pumpedMs / 60000),
    sleepDays, avgSleepHours: sleepDays ? round(sleepMs / hour / sleepDays) : 0,
    momentsAndMeals: { moments, growth, meals, latestWeight }
  }
}

function summarizeDay(b, day, t) {
  const breastMinutes = round(t.breastMs / 60000), pumpedMinutes = round(t.pumpedMs / 60000), sleepHours = round(t.sleepMs / hour)
  const readings = {}
  for (const key of growthKeys) if (t.measurements[key]) readings[key] = t.measurements[key].value
  const metrics = []
  const add = (label, value) => metrics.push({ label, value })
  if (t.milkMl) add('瓶喂', t.milkMl + ' ml')
  if (t.breastMs) add('亲喂', breastMinutes + ' 分钟')
  if (t.pumpedMl) add('吸奶', t.pumpedMl + ' ml' + (pumpedMinutes ? ' · ' + pumpedMinutes + ' 分钟' : ''))
  if (t.sleepMs) add('睡眠', sleepHours + ' 小时')
  if (t.poop || t.pee) add('便 / 尿', t.poop + ' / ' + t.pee + ' 次')
  if (t.meals) add('月子餐', t.meals + ' 顿')
  if (t.waterMl) add('饮水', t.waterMl + ' ml')
  if (t.moments) add('成长记录', t.moments + ' 条')
  if (t.growth) add('生长测量', growthReadings(readings).join(' · '))
  if (t.health || t.care) add('健康 / 护理', t.health + ' / ' + t.care + ' 次')
  return {
    day, prettyDate: prettyDay(day, true), ageLabel: b?.birth && day >= b.birth ? '出生第 ' + (days(b.birth, day) + 1) + ' 天' : '',
    totalEntries: t.totalEntries, milkMl: t.milkMl, breastMinutes, pumpedMl: t.pumpedMl, pumpedMinutes,
    sleepHours, poop: t.poop, pee: t.pee, meals: t.meals, waterMl: t.waterMl, moments: t.moments,
    growth: t.growth, measurements: readings, metrics, empty: !t.totalEntries && !t.sleepMs
  }
}

function buildCalendar(b, month, selectedDay, start = b?.birth, end = dateKey(), today = dateKey()) {
  end = validDay(end) ? end : today
  start = validDay(start) ? start : '1970-01-01'
  if (start > end) start = end
  selectedDay = bound(validDay(selectedDay) ? selectedDay : today, start, end)
  month = bound(validDay(month + '-01') ? month : selectedDay.slice(0, 7), start.slice(0, 7), end.slice(0, 7))
  const first = month + '-01', last = shift(addMonths(first, 1), -1)
  const byDay = collectDays(b, bound(first, start, end), bound(last, start, end))
  const selected = byDay.get(selectedDay) || collectDays(b, selectedDay, selectedDay).get(selectedDay)
  const offset = new Date(epoch(first)).getDay(), count = Number(last.slice(-2))
  // Keep six rows even for a four-week February. Adjacent dates are context only.
  const previousCount = Number(shift(first, -1).slice(-2))
  const grid = Array.from({ length: 42 }, (_, i) => {
    const num = i - offset + 1
    if (num < 1 || num > count)
      return { key: 'blank-' + i, blank: true, outside: num < 1 ? previousCount + num : num - count }
    const day = month + '-' + pad(num), totals = byDay.get(day)
    const activityDots = totals ? dots(totals) : []
    return { key: day, day, num, isToday: day === today, isSelected: day === selectedDay,
      disabled: !totals, dots: activityDots, activityLabel: activityDots.map((dot) => dot.label).join('、') }
  })
  return {
    weekdays, grid, month, monthLabel: month.slice(0, 4) + '年' + Number(month.slice(5)) + '月',
    canPrev: month > start.slice(0, 7), canNext: month < end.slice(0, 7), start, end, selectedDay,
    monthSummary: summarizeMonth(byDay), daySummary: summarizeDay(b, selectedDay, selected)
  }
}

module.exports = { activities, buildCalendar }

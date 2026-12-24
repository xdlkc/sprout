const wellness = require('./wellness')
const { dateKey, prettyDay, timeKey, days } = require('./date')

const health = {
  weight: '体重', pressure: '血压', glucose: '血糖', movement: '胎动', contraction: '宫缩',
  water: '饮水', mood: '感受', note: '手记', question: '就诊问题', visit: '产检'
}

function overview(c, b, day, entries, appointments) {
  const today = dateKey()
  const upcoming = appointments.find((v) => !v.archived && v.day >= today)
  const personal = entries.filter((r) => r.mine && r.kind === 'wellness' && r.day === day)
  const totals = wellness.summary(b, day, personal)
  const timeline = []
  for (const r of entries) {
    if (!r.mine || r.day !== day || !health[r.kind]) continue
    if (r.kind === 'visit' && !r.archived) continue
    timeline.push({
      id: r.id, time: r.time, kind: r.kind, title: health[r.kind],
      detail: r.summary || r.place || r.text || (r.photo ? '已添加照片' : '已归档')
    })
  }
  for (const r of totals.entries) {
    const item = wellness.display(r, b)
    const detail = r.category === 'food'
      ? item.kcal == null ? '未填热量' : item.energy + ' ' + item.unit
      : r.minutes + ' 分钟'
    timeline.push({
      id: item.key, time: r.time, kind: 'wellness', category: r.category,
      title: r.legacy ? '家庭餐单 · ' + item.label : item.title, detail
    })
  }
  for (const r of personal.filter((row) => row.category === 'steps'))
    timeline.push({ id: r.id, time: r.time, kind: 'wellness', category: 'steps', title: '步数', detail: r.steps + ' 步' })
  timeline.sort((a, b) => b.time.localeCompare(a.time))
  const timers = []
  for (const kind of ['movement', 'contraction']) {
    const timer = c.prefs.timers?.[c.id + '/' + kind]
    if (timer) timers.push({
      kind, label: health[kind], time: timeKey(timer.start), ended: !!timer.end,
      detail: kind === 'movement' ? timer.count + ' 次' : '宫缩计时'
    })
  }
  return {
    timeline: timeline.slice(0, 4), remaining: Math.max(0, timeline.length - 4), timers,
    water: wellness.personalWater(entries, day),
    count: totals.mealCount, minutes: totals.minutes,
    energy: totals.eaten == null ? '' : totals.eaten + ' 千卡' + (totals.missing ? '（部分）' : ''),
    next: upcoming ? {
      id: upcoming.id, time: upcoming.time, place: upcoming.place, check: upcoming.checkId ? upcoming.title : '',
      date: upcoming.day === today ? '今天' : days(today, upcoming.day) === 1 ? '明天' : prettyDay(upcoming.day, true)
    } : null,
    dueLabel: prettyDay(c.pregnancy.due)
  }
}

module.exports = { overview }

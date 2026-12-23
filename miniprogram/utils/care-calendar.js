const { dateKey, timeKey, epoch, days, shift, addMonths, round } = require('./date')
const care = require('./care')
const navigation = require('./month-navigation')
const rec = require('./records')
const { hasMeal } = require('./nutrition')
const labels = {
  note: '手记',
  recovery: '恢复感受',
  weight: '体重',
  pressure: '血压',
  glucose: '血糖',
  movement: '胎动',
  contraction: '宫缩',
  mood: '感受',
  water: '饮水',
  question: '就诊问题',
  task: '安排',
  visit: '产检',
  appointment: '产检'
}
const babyTypes = { breast: '喂养', bottle: '喂养', pee: '尿布', poop: '尿布', sleep: '睡眠', moment: '手记' }
const colors = ['var(--plot-clay)', 'var(--plot-blue)', 'var(--plot-violet)', 'var(--plot-green)', 'var(--plot-rose)']
function index(b, entries) {
  const byDay = {}
  const add = (day, row) => (byDay[day] ||= []).push(row)
  for (const r of entries) {
    if (r.kind === 'wellness' && r.mine && r.day) {
      const activeSlot = r.legacy && b.days[r.day]?.meals?.[r.legacy.split('/')[1]]
      if (!hasMeal(activeSlot)) {
        const label = r.category === 'steps' ? '当天步数' : r.category === 'sport' ? '运动' : '饮食'
        // Keep photos and notes out of the agenda. Only pass the type and identifier to the editor.
        add(r.day, {
          id: r.id, day: r.day, time: r.time, at: r.at, kind: 'food', wellness: r.category, category: b.resource ? '其他' : '健康',
          title: label, value: '仅本人可见'
        })
      }
      continue
    }
    if (!r.day || !labels[r.kind] || (r.kind === 'appointment' && r.mine) || r.source) continue
    const type = labels[r.kind]
    const category = b.resource
      ? ['体重', '胎动', '产检', '安排'].includes(type)
        ? type
        : '其他'
      : type === '手记'
        ? type
        : '健康'
    add(r.day, { ...r, category, title: r.title || type, detail: r.summary || r.place || r.text || '' })
  }
  for (const r of b.records) {
    const day = dateKey(r.at)
    const row = {
      id: r.id,
      type: r.type,
      category: babyTypes[r.type] || '健康',
      time: timeKey(r.at),
      at: r.at,
      record: r
    }
    if (r.type !== 'sleep') add(day, row)
    else {
      for (let d = day; d <= dateKey(r.end ?? r.at + r.duration); d = shift(d, 1)) {
        const ms = rec.slices(r, d).reduce((total, [a, z]) => total + z - a, 0)
        if (ms) add(d, { ...row, time: d === day ? row.time : '00:00', ms })
      }
    }
  }
  for (const [day, data] of Object.entries(b.days)) {
    const meals = data.meals.filter(hasMeal)
    if (meals.length || data.water)
      add(day, {
        id: 'food-' + day,
        kind: 'food',
        title: '饮食',
        category: b.resource ? '其他' : '健康',
        day,
        time: '',
        value: meals.length + ' 餐 · ' + data.water + ' mL'
      })
  }
  return byDay
}
function stats(list) {
  const s = { events: 0, bottleMl: 0, diapers: 0, breastMin: 0, sleepMin: 0, pump: 0 }
  const diaper = new Set()
  for (const { record: r, ms } of list) {
    if (!r) continue
    if (r.type === 'pee' || r.type === 'poop') {
      if (diaper.has(r.diaperId || r.id)) continue
      diaper.add(r.diaperId || r.id)
      s.diapers++
    }
    s.events++
    if (r.type === 'bottle') s.bottleMl += r.ml
    if (r.type === 'breast' && r.way === '吸奶器') s.pump += r.pumpedMl || 0
    else if (r.type === 'breast') s.breastMin += r.duration / 60000
    if (r.type === 'sleep') s.sleepMin += ms / 60000
  }
  s.breastMin = round(s.breastMin)
  s.sleepMin = round(s.sleepMin)
  return s
}
const metrics = {
  瓶喂: ['bottleMl', 'mL', '喂养'],
  亲喂: ['breastMin', '分钟', '喂养'],
  尿布: ['diapers', '次', '尿布'],
  睡眠: ['sleepMin', '分钟', '睡眠'],
  吸奶: ['pump', 'mL', '喂养']
}
function series(byDay, name, day, monthly) {
  const first = monthly ? day.slice(0, 8) + '01' : shift(day, -6)
  const length = monthly ? days(first, addMonths(first, 1)) : 7
  const metric = metrics[name]
  const unit = metric?.[1] || (name === '体重' ? 'kg' : '条')
  const observed = (row) => {
    const r = row.record
    if (!r) return false
    if (name === '尿布') return r.type === 'pee' || r.type === 'poop'
    if (name === '瓶喂') return r.type === 'bottle'
    if (name === '睡眠') return r.type === 'sleep'
    return r.type === 'breast' && (r.way === '吸奶器') === (name === '吸奶')
  }
  const points = Array.from({ length }, (_, i) => {
    const date = shift(first, i),
      list = byDay[date] || []
    const samples = list.filter((r) => labels[r.kind] === name)
    const value = metric
      ? list.some(observed)
        ? stats(list)[metric[0]]
        : null
      : !samples.length
        ? null
        : name === '体重'
          ? samples.sort((a, b) => b.at - a.at)[0].value
          : samples.length
    const extra = ['胎动', '宫缩'].includes(name) ? samples.map((r) => r.summary).join('、') : ''
    return { date, tick: Number(date.slice(-2)), value, extra, display: value == null ? '—' : value + ' ' + unit }
  })
  const values = points.filter((r) => r.value != null).map((r) => r.value)
  const max = Math.max(1, ...values)
  return {
    points: points.map((r) => ({ ...r, height: Math.round((100 * r.value) / max) })),
    unit,
    first,
    last: points[length - 1].date,
    count: values.length,
    category: metric?.[2] || name,
    average: values.length ? round(values.reduce((a, b) => a + b, 0) / values.length, 2) + ' ' + unit : '—'
  }
}
function view(b, c, data, entries, section) {
  const p = c.pregnancy
  const today = dateKey(),
    day = data.selectedDay || data.day || today
  const byDay = index(b, entries)
  const all = byDay[day] || []
  const filter = data.careFilter || ''
  const legends = (p ? ['产检', '体重', '胎动', '其他', '安排'] : ['喂养', '尿布', '睡眠', '健康', '手记']).map(
    (label, i) => ({ label, color: colors[i] })
  )
  const age = p ? care.gestation(p.due, day) : null
  const first = data.weekMode ? day : day.slice(0, 8) + '01'
  const offset = data.weekMode && p ? ((days(age.start, day) % 7) + 7) % 7 : new Date(epoch(first)).getDay()
  const start = shift(first, -offset)
  const cells = Array.from({ length: data.weekMode ? 7 : 42 }, (_, i) => {
    const d = shift(start, i),
      rows = byDay[d] || []
    const dots = legends.filter((t) => rows.some((r) => r.category === t.label))
    const n = p ? days(age.start, d) : -1
    const tag =
      d === (p?.birth || b.birth)
        ? '出生'
        : d === p?.due
          ? '预产'
          : rows.some((r) => r.category === '产检')
            ? '产检'
            : n >= 0 && !(n % 7)
              ? n / 7 + '周'
              : d === today
                ? '今天'
                : !p && dots.some((t) => t.label === '健康')
                  ? '健康'
                  : !p && dots.some((t) => t.label === '手记')
                    ? '手记'
                    : ''
    return {
      date: d,
      number: Number(d.slice(-2)),
      tag,
      dots,
      match: !filter || dots.some((t) => t.label === filter),
      faded: !data.weekMode && d.slice(0, 7) !== day.slice(0, 7),
      aria: [d, tag, ...dots.map((t) => t.label)].join(' ')
    }
  })
  const metricNames = p ? ['体重', '胎动', '宫缩', '感受', '手记'] : Object.keys(metrics)
  const metricName = metricNames.includes(data.metricName) ? data.metricName : metricNames[0]
  const agenda = (
    section === '手记'
      ? Object.values(byDay)
          .flat()
          .filter((r) => r.kind === 'note' || r.type === 'moment')
      : all.filter((r) => !filter || r.category === filter)
  )
    .map((r) => {
      if (!r.record) return { ...r, value: r.detail || r.value }
      const v = rec.describe(r.record)
      return {
        ...v,
        at: r.at,
        day: dateKey(r.at),
        time: r.time,
        value: r.ms ? round(r.ms / 60000) + ' 分钟' : v.value || v.momentText
      }
    })
    .sort((a, b) => (b.at || epoch(b.day, b.time || '00:00')) - (a.at || epoch(a.day, a.time || '00:00')))
  const weeks =
    p && data.showWeeks
      ? Array.from({ length: Math.max(41, Math.min(50, age.weeks + 1)) }, (_, n) => {
          const from = shift(age.start, n * 7),
            to = shift(from, 6)
          return {
            n,
            from,
            to,
            visit: entries.some(
              (r) => ['visit', 'appointment'].includes(r.kind) && r.day >= from && r.day <= to
            )
          }
        })
      : []
  const period = section === '日历' ? (data.weekMode ? '切到月' : '切到周') : (data.monthly ? '近 7 天' : '按月')
  return {
    selectedDay: day,
    monthNav: navigation.header(day.slice(0, 7), { period }),
    month: day.slice(0, 7),
    cells,
    legends,
    agenda,
    ageSelected: age,
    weeks,
    metricName,
    metricNames,
    selectedStats: stats(all),
    trend: series(byDay, metricName, day, data.monthly),
    careFilter: filter,
    weekdays: cells.slice(0, 7).map((d) => '日一二三四五六'[new Date(epoch(d.date)).getDay()])
  }
}
module.exports = { view, stats, index, series }

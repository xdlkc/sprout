// A private care row belongs to one member and target. Never put it in days,
// which is the older, shared family meal planner.
const family = require('./family')
const store = require('./store')
const care = require('./care')
const media = require('./media')
const catalog = require('./food-catalog')
const nutrition = require('./nutrition')
const { uid } = require('./seed')
const { dateKey, timeKey, validDay, shift, epoch } = require('./date')

const foods = new Map(require('./food-composition').map((row) => [row[0], row]))
const names = [...new Set([...foods.keys(), ...catalog.foods.map((f) => f.name)])]
const sizes = {
  米饭: ['碗', 150],
  白米饭: ['碗', 150],
  糙米饭: ['碗', 150],
  水煮蛋: ['个', 50],
  鸡蛋: ['个', 50],
  苹果: ['个', 150],
  香蕉: ['根', 100],
  全麦面包: ['片', 35],
  纯牛奶: ['杯', 200],
  牛奶: ['杯', 200],
  无糖酸奶: ['杯', 150],
  燕麦片: ['勺', 10],
  牛油果: ['个', 140],
  核桃: ['颗', 5],
  蓝莓: ['把', 40]
}
// 2024 Adult Compendium. Net activity estimate excludes 1 MET at rest.
const activities = [
  ['散步', 2.8, '平路慢走'],
  ['快走', 4.8, '约 6 公里/小时'],
  ['推车步行', 3.8, '约 4–5 公里/小时'],
  ['轻柔拉伸', 2.3, '轻度'],
  ['休闲骑行', 4, '低于 16 公里/小时'],
  ['瑜伽'],
  ['跑步'],
  ['游泳'],
  ['力量训练']
]
const metrics = ['蛋白质', '脂肪', '碳水', '膳食纤维', '钙', '铁']
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
const clean = (s, n) => (typeof s === 'string' ? s.trim().slice(0, n) : '')
const rounded = (n) => Math.round(n * 100) / 100
const present = (n) => n !== '' && n != null
function numeric(v, name, max, min = 0, integer = false) {
  if (!present(v)) return null
  if (
    !['number', 'string'].includes(typeof v) ||
    !/^\d+(\.\d{1,2})?$/.test(String(v)) ||
    +v < min ||
    +v > max ||
    (integer && !Number.isInteger(+v))
  )
    throw Error('请核对' + name)
  return Number(v)
}
function size(name) {
  return own(sizes, name) ? sizes[name] : ['份', 100]
}
function food(name, amount, options = {}) {
  const ref = foods.get(name)
  const unit = options.unit === 'ml' ? 'ml' : '克'
  const useRef = unit === '克' && !present(options.rate)
  return {
    name,
    amount: amount ?? '',
    unit,
    fixed: options.fixed ?? '',
    rate: useRef ? (ref?.[2] ?? '') : (options.rate ?? ''),
    ref: useRef ? ref?.[1] || '' : '',
    origin: options.origin || '',
    initial: options.initial ?? ''
  }
}
function kcal(f) {
  if (present(f.fixed)) return Math.round(+f.fixed)
  return present(f.amount) && present(f.rate) ? Math.round((f.amount * f.rate) / 100) : null
}
function amountText(f) {
  if (!present(f.amount)) return '份量待补'
  const [unit, g] = size(f.name)
  const count = f.amount / g
  const label =
    f.unit === '克' && own(sizes, f.name) && count <= 5 && Number.isInteger(count * 2)
      ? (count === 0.5 ? '半' : count) + unit + ' · '
      : ''
  return label + f.amount + ' ' + f.unit
}
function item(input) {
  const name = clean(input.name, 32)
  if (!name) throw Error('请填食物名称')
  const amount = numeric(input.amount, '份量', 99999, 0.01)
  const fixed = numeric(input.fixed, '本份热量', 99999)
  const rate = numeric(input.rate, '每 100 克或毫升热量', 9999)
  const initial = numeric(input.initial, '估算份量', 99999, 0.01)
  const f = food(name, amount, {
    fixed,
    initial,
    unit: input.unit,
    origin: clean(input.origin, 12),
    rate: input.ref && input.ref === foods.get(name)?.[1] ? null : rate
  })
  if (!present(f.rate) && !present(f.fixed) && input.unit === 'ml' && !present(amount))
    throw Error('请填写容量或热量')
  return f
}
function intake(items, override) {
  const values = items.map(kcal)
  const count = values.filter((v) => v != null).length
  const manual = present(override)
  return {
    kcal: manual ? Math.round(Number(override)) : count ? values.reduce((s, v) => s + (v ?? 0), 0) : null,
    missing: manual ? 0 : Math.max(1, items.length) - count
  }
}
function exercise(d) {
  const match = activities.find(([label]) => label === d.name)
  const minutes = numeric(d.minutes, '运动时长', 1440, 1, true)
  const kg = numeric(d.kg, '体重', 500, 1)
  const fixed = numeric(d.total, '消耗热量', 99999)
  const estimate = match?.[1] && minutes && kg ? Math.round(((match[1] - 1) * minutes * kg) / 60) : null
  return { minutes, kg, kcal: fixed == null ? estimate : Math.round(fixed), estimate, pace: match?.[2] || '' }
}
function body(d) {
  if (!validDay(d.day) || d.day > dateKey() || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time))
    throw Error('请核对记录日期和时间')
  const row = {
    day: d.day,
    time: d.time,
    at: epoch(d.day, d.time),
    category: d.category,
    name: clean(d.name, 32),
    text: clean(d.text, 300)
  }
  if (d.category === 'steps') {
    row.steps = numeric(d.steps, '当天步数', 999999, 0, true)
    if (row.steps == null) throw Error('请填写当天总步数')
    row.fromWechat = d.fromWechat === true
    return row
  }
  row.photo = typeof d.photo === 'string' ? d.photo : ''
  row.total = numeric(d.total, '热量', 99999)
  if (d.category === 'food') {
    if (!Array.isArray(d.items) || d.items.length > 50) throw Error('每笔最多 50 项食物')
    row.items = d.items.map(item)
    if (d.legacy) row.legacy = d.legacy
    if (!row.items.length && row.total == null && !row.photo && !row.legacy)
      throw Error('请添加食物、照片或整餐热量')
  } else if (d.category === 'sport') {
    const { minutes, kg } = exercise(d)
    if (!row.name || !minutes) throw Error('请填写运动名称和时长')
    Object.assign(row, { minutes, kg })
  } else throw Error('未知的健康记录')
  return row
}
function personal(c = care.current()) {
  return family.careState().rows.filter((r) => r.kind === 'wellness' && r.target === c.id && r.owner === c.actor)
}
function check(d) {
  const c = care.current()
  if (c.key !== d.key || (c.pregnancy && !c.owner)) throw Error('请重新选择本人档案')
  return c
}
function save(d) {
  const c = check(d)
  const list = personal(c)
  const old = list.find((r) => r.id === d.id)
  if (d.id && (!old || old.stamp !== d.stamp || old.category !== d.category)) throw Error('记录已更新，请重新打开')
  const row = body(d)
  if (row.legacy) {
    const [day, index] = row.legacy.split('/')
    if (
      !validDay(day) ||
      !/^[0-5]$/.test(index) ||
      day !== row.day ||
      !nutrition.hasMeal(store.dayData(store.target(), day).meals[index])
    )
      throw Error('家庭餐单已变化，请重新打开')
  }
  if (
    list.some(
      (r) =>
        r.id !== d.id &&
        ((row.legacy && row.legacy === r.legacy) ||
          (row.category === 'steps' && r.category === 'steps' && r.day === row.day))
    )
  )
    throw Error('已有对应记录，请打开原记录修改')
  if (row.photo && row.photo !== old?.photo && /^(cloud:|https?:\/\/(?!tmp\/)|\/assets\/)/.test(row.photo))
    throw Error('请重新选择本人照片')
  const id = d.id || uid()
  media.commitMedia({ ...row, kind: 'wellness', id, stamp: old?.stamp, target: c.id }, old, (next) =>
    family.changeCare({ edits: [next] })
  )
  return id
}
function remove(d) {
  const c = check(d)
  const old = personal(c).find((r) => r.id === d.id)
  if (!old || d.stamp !== old.stamp) throw Error('记录已更新，请重新打开')
  care.remove(old.id, old.stamp)
  media.discardRemoved(media.localAttachments(old), {})
}
function blank(category, day, c = care.current()) {
  return {
    category,
    day,
    key: c.key,
    time: timeKey(),
    name: '',
    items: [],
    text: '',
    photo: '',
    total: '',
    kg: '',
    minutes: '',
    steps: ''
  }
}
function ledger(b, day, rows) {
  const byDay = rows.filter((r) => r.day === day)
  const meals = store.dayData(b, day).meals
  // A deleted family slot must not make a private supplement impossible to edit.
  const entries = byDay
    .filter((r) => r.category !== 'steps')
    .map((r) => {
      if (!r.legacy || nutrition.hasMeal(meals[r.legacy.split('/')[1]])) return r
      return { ...r, legacy: '' }
    })
  meals.forEach((m, i) => {
    const key = day + '/' + i
    if (!nutrition.hasMeal(m) || entries.some((r) => r.legacy === key)) return
    entries.push({
      legacy: key,
      category: 'food',
      name: nutrition.slots[i],
      day,
      time: m.time,
      items: m.foods.map((name) => food(name)),
      total: '',
      photo: ''
    })
  })
  return entries.sort((a, b) => b.time.localeCompare(a.time) || (b.updated || 0) - (a.updated || 0))
}
function display(r, b) {
  const meal = r.category === 'food'
  const values = meal ? intake(r.items, r.total) : exercise(r)
  const old = r.legacy && store.dayData(b, r.day).meals[r.legacy.split('/')[1]]
  const photo = r.photo || old?.photo
  const label = r.name || (meal ? '饮食' : '运动')
  const amount = !meal
    ? r.minutes + ' 分钟'
    : r.items.length === 1
      ? amountText(r.items[0])
      : r.items.length
        ? r.items.length + ' 种食物'
        : ''
  const description = meal ? r.items.map((f) => f.name).join('、') : ''
  return {
    key: r.id || r.legacy,
    time: r.time,
    label,
    category: r.category,
    title: description || label,
    sub: [
      description && label,
      amount,
      r.legacy && '家庭餐单',
      !r.legacy && !description && meal && (r.text || (photo ? '照片' : '整餐热量'))
    ]
      .filter(Boolean)
      .join(' · '),
    photo: photo && !photo.startsWith('cloud://private/') ? family.mediaSource(photo) : '',
    art: meal ? (catalog.getFood(r.items[0]?.name || '')?.index ?? catalog.foods.length) : -1,
    kcal: values.kcal,
    energy: values.kcal == null ? '待补' : String(values.kcal),
    unit: values.kcal == null ? '热量' : values.missing ? '千卡 · 部分' : '千卡'
  }
}
function summary(b, day, rows) {
  const entries = ledger(b, day, rows)
  const result = {
    day,
    date: day.slice(5).replace('-', '/'),
    mealCount: 0,
    missing: 0,
    minutes: 0,
    burnMissing: 0,
    eaten: null,
    burned: null,
    steps: null,
    water: store.dayData(b, day).water,
    entries
  }
  const sums = metrics.map(() => null)
  for (const r of entries) {
    if (r.category === 'sport') {
      const e = exercise(r)
      result.minutes += e.minutes
      if (e.kcal == null) result.burnMissing++
      else result.burned = (result.burned ?? 0) + e.kcal
      continue
    }
    const e = intake(r.items, r.total)
    result.mealCount++
    if (e.kcal != null) result.eaten = (result.eaten ?? 0) + e.kcal
    result.missing += e.missing
    for (const f of r.items) {
      const ref = foods.get(f.name)
      if (f.ref && f.ref === ref?.[1] && f.amount && f.unit === '克') {
        sums.forEach((v, i) => {
          if (ref[i + 3] != null) sums[i] = (v || 0) + (ref[i + 3] * f.amount) / 100
        })
      }
    }
  }
  const steps = rows
    .filter((r) => r.category === 'steps' && r.day === day)
    .sort((a, b) => b.updated - a.updated)[0]
  result.steps = steps?.steps ?? null
  result.nutrients = metrics.map((label, i) => ({
    label,
    value: sums[i] == null ? '—' : rounded(sums[i]) + (i < 4 ? ' g' : ' mg')
  }))
  return result
}
function personalWater(entries, day) {
  return entries.reduce((sum, row) =>
    row.mine && row.kind === 'water' && row.day === day ? sum + Number(row.value) : sum, 0)
}
function trends(b, day, rows, span, metric, bodyRows = []) {
  const days = Array.from({ length: span }, (_, i) => {
    const d = summary(b, shift(day, i + 1 - span), rows)
    const value = metric === 'personalWater' ? personalWater(bodyRows, d.day) : d[metric]
    return {
      date: d.date,
      day: d.day,
      value,
      label: value == null || (!value && ['water', 'personalWater', 'minutes'].includes(metric)) ? '—' : String(value),
      partial: metric === 'eaten' ? d.missing : metric === 'burned' ? d.burnMissing : 0
    }
  })
  const max = Math.max(1, ...days.map((d) => d.value || 0))
  const known = days.filter((d) => d.label !== '—' && !d.partial)
  return {
    days: days.map((d) => ({ ...d, pct: Math.round((100 * (d.value || 0)) / max) })),
    count: known.length,
    average: known.length ? Math.round(known.reduce((s, d) => s + d.value, 0) / known.length) : '—'
  }
}
function search(query, rows, limit = 30) {
  const recent = new Map()
  for (const r of rows.slice().sort((a, b) => b.at - a.at)) {
    for (const f of r.items || []) if (!recent.has(f.name)) recent.set(f.name, f)
  }
  const q = query.trim().toLowerCase()
  const options = new Set([...recent.keys(), ...names])
  const matches = [...options].filter(
    (n) => !q || n.toLowerCase().includes(q) || catalog.getFood(n)?.keywords.includes(q)
  )
  if (q) matches.sort((a, b) => Number(b === q) - Number(a === q))
  return {
    count: matches.length,
    results: matches.slice(0, limit).map((name) => {
      const prior = recent.get(name)
      const rate = prior?.rate ?? foods.get(name)?.[2]
      return {
        name,
        recent: !!prior,
        desc: present(rate) ? rate + ' 千卡 / 100 ' + (prior?.unit || '克') : '手动填写',
        prior: prior || null
      }
    })
  }
}
module.exports = {
  personalWater,
  foods,
  names,
  activities,
  food,
  item,
  kcal,
  amountText,
  size,
  intake,
  exercise,
  personal,
  check,
  blank,
  save,
  remove,
  ledger,
  display,
  summary,
  trends,
  search,
  rounded,
  present
}

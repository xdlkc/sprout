const storage = require('./storage')
const { uid, initial, profile } = require('./seed')
const { dateKey, validDay, round, epoch, timeKey } = require('./date')
const records = require('./records')
const timers = require('./timers')
const inventory = require('./inventory')
const { emptyDay } = require('./nutrition')
const vaccines = require('./vaccines')
let state
function load() {
  if (state) return state
  const saved = storage.read()
  if (saved && (saved.version !== 1 || !saved.babies.some((b) => b.id === saved.active)))
    throw Error('手记版本无法读取')
  const next = saved || initial()
  if (!saved) storage.write(next)
  state = next
  return state
}
function baby(s = load()) {
  return s.babies.find((b) => b.id === s.active)
}
function transact(update) {
  const next = JSON.parse(JSON.stringify(load()))
  const result = update(baby(next), next)
  storage.write(next)
  state = next
  return result
}
function find(rows, id) {
  const row = rows.find((i) => i.id === id)
  if (!row) throw Error('这条记录已不存在')
  return row
}
function saveProfile(d) {
  return transact((b, s) => {
    const name = String(d.name || '').trim()
    if (!name || !validDay(d.birth) || d.birth > dateKey()) throw Error('请检查昵称及出生日期')
    const gest = inventory.number(d.gest, 22, 42, '出生孕周')
    const fields = { name, birth: d.birth, sex: d.sex === 'boys' ? 'boys' : 'girls', gest }
    const target = d.id ? find(s.babies, d.id) : profile({})
    if (target.records.some((r) => dateKey(r.at) < fields.birth)) throw Error('出生日期晚于已有记录')
    Object.assign(target, fields)
    if (!d.id) s.babies.push(target)
    s.active = target.id
    return target.id
  })
}
function switchBaby(id) {
  transact((b, s) => {
    s.active = find(s.babies, id).id
  })
}
function large(value) {
  transact((b, s) => {
    s.large = Boolean(value)
  })
}
function formulaStock(b, r, old) {
  const deltas = new Map()
  if (old && old.used) deltas.set(old.itemId, old.used)
  if (r.type === 'bottle' && r.milk === '配方奶') {
    const item = b.items.find((i) => i.id === r.itemId && i.cat === '奶粉')
    const historic = old && old.used && old.itemId === r.itemId
    if (!item || (item.deleted && !historic)) throw Error('请先登记或选择库存奶粉')
    const f = historic ? old : item
    r.formulaName = historic ? old.formulaName : item.brand + ' · ' + item.name
    Object.assign(r, {
      ratio: f.ratio,
      scoop: f.scoop,
      temp: f.temp,
      used: round((r.ml / f.ratio) * f.scoop, 2)
    })
    deltas.set(item.id, round((deltas.get(item.id) || 0) - r.used, 2))
    if (!item.openDate) {
      item.opened = true
      item.openDate = dateKey(r.at)
    }
  }
  // Net the old and new use before applying a manual stock count or an edited capacity.
  for (const [id, delta] of deltas) {
    const item = find(b.items, id)
    const remaining = round(item.remaining + delta, 2)
    if (remaining < 0) throw Error('奶粉余量不足，请先补货')
    item.remaining = remaining
  }
}
function saveRecord(d, id) {
  return transact((b) => {
    const old = id ? find(b.records, id) : null
    const row = records.prepare(b, d, old)
    formulaStock(b, row, old)
    if (row.dose) delete b.checked[row.dose]
    row.id = old ? old.id : uid()
    if (old) b.records[b.records.indexOf(old)] = row
    else b.records.push(row)
    return row.id
  })
}
function removeRecord(id) {
  transact((b) => {
    const row = find(b.records, id)
    formulaStock(b, {}, row)
    b.records.splice(b.records.indexOf(row), 1)
  })
}
function privacy(id) {
  transact((b) => {
    const r = find(b.records, id)
    r.private = !r.private
  })
}
function toggleD3(day) {
  transact((b) => {
    const rows = records.onDay(b, day).filter((r) => r.sub === '喂补剂/药' && r.med === '维生素D3')
    if (rows.length) b.records = b.records.filter((r) => !rows.includes(r))
    else
      b.records.push({
        ...records.prepare(b, { ...records.draft(b, 'health', day), sub: '喂补剂/药' }),
        id: uid()
      })
  })
}
function timer(type, action, d = {}, now = Date.now()) {
  return transact((b) => {
    if (!['breast', 'sleep'].includes(type)) throw Error('未知计时项目')
    const t = b.timers[type]
    if (action === 'start') {
      if (d.day && d.day !== dateKey(now)) throw Error('历史日期请使用手动补记')
      if (!t) b.timers[type] = timers.start(type, now, d)
      return
    }
    if (!t) throw Error('计时尚未开始')
    if (d.method) t.method = d.method
    if (action === 'method') return
    if (action === 'finish') {
      const row = { ...timers.record(t, now), id: uid() }
      b.records.push(row)
      delete b.timers[type]
      return row.id
    }
    if (!['pause', 'switch'].includes(action)) throw Error('未知计时操作')
    timers.change(t, action, now, d.side)
  })
}
function saveItem(d) {
  return transact((b) => {
    const old = d.id ? find(b.items, d.id) : null
    const i = inventory.normalize(d, old)
    if (old) {
      if (b.records.some((r) => r.used && r.itemId === i.id) && i.cat !== '奶粉')
        throw Error('已关联喂奶记录，请保留奶粉品类')
      Object.assign(old, i)
    } else {
      i.id = uid()
      b.items.push(i)
    }
    return i.id
  })
}
function itemAction(id, action, count = 1) {
  transact((b) => {
    const i = find(b.items, id)
    if (action === 'delete') {
      if (b.records.some((r) => r.itemId === id && r.used)) i.deleted = true
      else b.items.splice(b.items.indexOf(i), 1)
    } else if (action === 'restock') {
      const n = inventory.number(count, 1, 9999 - i.qty, '补货件数')
      if (!Number.isInteger(n)) throw Error('件数须为整数')
      i.qty += n
      i.remaining = round(i.remaining + n * i.size, 2)
    } else {
      if (action === 'use') {
        const used = i.cat === '奶粉' ? i.scoop : 1
        if (i.remaining < used) throw Error('余量不足，请先补货')
        i.remaining = round(i.remaining - used, 2)
      }
      i.opened = true
      if (!i.openDate) i.openDate = dateKey()
    }
  })
}
function dayData(b, day) {
  return b.days[day] || emptyDay()
}
function updateDay(day, change) {
  transact((b) => {
    if (!validDay(day) || day > dateKey()) throw Error('请检查日期')
    b.days[day] = dayData(b, day)
    change(b.days[day])
  })
}
function checkVaccine(id, date, forceDate = false) {
  transact((b) => {
    const dose = find(vaccines.checklist(b), id)
    if (!validDay(date) || date < b.birth || date > dateKey()) throw Error('请检查接种日期')
    if (dose.recordId) {
      const r = find(b.records, dose.recordId)
      if (forceDate) r.at = epoch(date, timeKey(r.at))
      else r.dose = ''
    } else if (dose.done && !forceDate) delete b.checked[id]
    else b.checked[id] = date
  })
}
module.exports = {
  load,
  baby,
  transact,
  saveProfile,
  switchBaby,
  large,
  saveRecord,
  removeRecord,
  privacy,
  toggleD3,
  timer,
  saveItem,
  itemAction,
  dayData,
  updateDay,
  checkVaccine
}

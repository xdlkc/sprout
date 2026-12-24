const family = require('./family')
const { uid, profile } = require('./seed')
const { dateKey, epoch, validDay, shift, days } = require('./date')

function pregnancies() {
  return family.careState().rows.filter((r) => r.kind === 'pregnancy')
}
function current() {
  const { id, actor, prefs, conflicts } = family.careState()
  const pregnancy = pregnancies().find((p) => p.id === id)
  const baby = family.load().babies.find((b) => b.id === id)
  const stage = pregnancy ? 'pregnancy' : 'baby'
  const familyCode = family.code()
  const owner = pregnancy ? pregnancy.owner === actor : Boolean(baby?.maternalOwner === actor)
  return {
    id,
    actor,
    stage,
    owner,
    pregnancy,
    name: pregnancy?.name || baby?.name,
    prefs,
    conflicts,
    key: [familyCode, actor, stage, id].join('/')
  }
}
function select(id) {
  if (!pregnancies().some((r) => r.id === id) && !family.load().babies.some((b) => b.id === id))
    throw Error('档案已变更，请重新选择')
  family.changeCare({ target: id })
}
const gestationDays = 280
const cycle = { min: 20, max: 44, standard: 28 }
function dueFromLmp(firstDay, today = dateKey(), cycleDays = cycle.standard) {
  if (!validDay(firstDay) || firstDay > today) return ''
  if (!Number.isInteger(cycleDays) || cycleDays < cycle.min || cycleDays > cycle.max) return ''
  // Correct the due date once. Every gestational age then uses the same 40-week anchor.
  return shift(firstDay, gestationDays + cycleDays - cycle.standard)
}
function gestation(due, day = dateKey()) {
  const start = shift(due, -gestationDays)
  const n = Math.max(0, days(start, day))
  const weeks = Math.floor(n / 7)
  const remaining = days(day, due)
  return {
    start,
    weeks,
    days: n % 7,
    daysToDue: Math.max(0, remaining),
    label: weeks + ' 周 ' + (n % 7) + ' 天',
    countdown: remaining < 0 ? '已过预产期 ' + -remaining + ' 天' : '距预产期 ' + remaining + ' 天'
  }
}
function create({ due, nickname, name }) {
  if (!validDay(due)) throw Error('请选择预产期')
  const id = 'p-' + uid()
  const row = {
    kind: 'pregnancy',
    target: id,
    id,
    name:
      String(nickname || name || '')
        .trim()
        .slice(0, 16) || '宝宝',
    due,
    audience: 'all',
    status: 'active'
  }
  family.changeCare({ edits: [row], target: id }, (s) => {
    s.babies = s.babies.filter((b) => !b.onboarding || b.records.length || b.items.length)
    // Only shared album and meal resources belong here. No invented birth time.
    s.resources = [
      ...(s.resources || []),
      { id, name: row.name, resource: true, records: [], items: [], days: {}, timers: {}, checked: {} }
    ]
  })
  return id
}
function rows(kind) {
  const { id, actor } = current()
  return family
    .careState()
    .rows.filter((r) => r.target === id && r.kind !== 'pregnancy' && (!kind || r.kind === kind))
    .map((r) => ({ ...r, mine: r.owner === actor }))
}
function birth(d) {
  const c = current()
  const p = pregnancies().find((r) => r.id === d.pregnancyId)
  if (!p || p.owner !== c.actor) throw Error('请由本人确认出生')
  if (p.babyId) {
    if (!family.load().babies.some((b) => b.id === p.babyId)) throw Error('关联档案已删除，请核对档案')
    return p.babyId
  }
  if (p.id !== c.id || d.stamp !== p.stamp) throw Error('档案已变化，请核对后重试')
  if (!validDay(d.day) || d.day > dateKey()) throw Error('出生日期不能晚于今天')
  if (d.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time)) throw Error('请核对出生时间')
  const grams = d.grams === '' || d.grams == null ? null : positive(d.grams)
  if (grams && !Number.isInteger(grams)) throw Error('请用整数克填写出生体重')
  const gest = Number(d.gest || 40)
  if (gest < 22 || gest > 42 || !Number.isFinite(gest)) throw Error('请核对出生孕周')
  const id = 'born-' + p.id
  family.changeCare({ target: id, edits: [{ ...p, status: 'archived', babyId: id, birth: d.day }] }, (s) => {
    if (s.babies.some((b) => b.id === id || b.pregnancyId === p.id)) throw Error('已关联宝宝，请核对档案')
    const journal = s.resources.find((r) => r.id === p.id)
    const baby = profile({
      id,
      pregnancyId: p.id,
      name: (d.name || '').trim().slice(0, 16) || p.name,
      birth: d.day,
      birthTime: d.time || '',
      birthGrams: grams,
      sex: d.sex === 'boys' ? 'boys' : 'girls',
      delivery: d.delivery === '剖宫产' ? '剖宫产' : '顺产',
      gest,
      items: journal.items
    })
    journal.items = []
    s.babies.push(baby)
  })
  return id
}
function correct(due, nickname, stamp) {
  const { owner, pregnancy: p } = current()
  if (!p || !owner || !validDay(due)) throw Error('请核对本人预产期')
  if (p.stamp !== stamp) throw Error('预产期已更新，请核对后重试')
  const start = shift(due, -gestationDays)
  if (
    start > shift(p.due, -gestationDays) &&
    rows().some((r) => r.day && r.day < start && !['task', 'appointment', 'visit'].includes(r.kind))
  )
    throw Error('新孕周起点晚于已有记录，请核对日期')
  const name = (nickname || '').trim().slice(0, 16) || p.name
  family.changeCare({ edits: [{ ...p, due, name }] }, (s) => {
    s.resources.find((r) => r.id === p.id).name = name
  })
}
function remove(id, stamp) {
  const r = rows().find((r) => r.id === id)
  if (!r?.mine || r.stamp !== stamp) throw Error('记录已更新，请重新打开')
  family.changeCare({ edits: [{ id, stamp, target: r.target, kind: r.kind, deleted: true }] })
}
const units = { weight: 'kg', glucose: 'mmol/L', water: 'mL', movement: '次', contraction: '秒' }
function positive(raw) {
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0 || n > 999999) throw Error('请填写有效正数')
  return n
}
function timer(kind, action, now = Date.now()) {
  const c = current()
  if (!c.owner || !c.pregnancy || !['movement', 'contraction'].includes(kind)) throw Error('请选择本人孕期档案')
  const timers = { ...c.prefs.timers }
  const key = c.id + '/' + kind
  const t = timers[key]
  if (action === 'cancel') delete timers[key]
  else if (action === 'start') timers[key] = t || { start: now, count: 0 }
  else if (!t) throw Error('请先开始计时')
  else if (action === 'count') timers[key] = { ...t, count: t.count + 1 }
  else if (action === 'finish') timers[key] = { ...t, end: now }
  family.changeCare({ prefs: { timers } })
  return timers[key]
}
function save(d) {
  const c = current()
  if (d.key && d.key !== c.key) throw Error('请重新选择档案')
  if (c.pregnancy && !c.owner) throw Error('仅本人可记录')
  if (!validDay(d.day) || d.day > dateKey() || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time))
    throw Error('请核对日期和时间')
  const r = {
    id: d.id || uid(),
    stamp: d.stamp,
    kind: d.kind,
    target: c.id,
    day: d.day,
    time: d.time,
    at: epoch(d.day, d.time),
    text: String(d.text || '')
      .trim()
      .slice(0, 2000)
  }
  if (!c.pregnancy && !['note', 'recovery', 'water'].includes(r.kind)) throw Error('请选择孕期档案')
  if (Object.prototype.hasOwnProperty.call(units, r.kind)) {
    r.value = positive(d.value)
    r.unit = d.unit || units[r.kind]
    if (r.unit !== units[r.kind] && !(r.kind === 'glucose' && r.unit === 'mg/dL')) throw Error('请核对单位')
    if (r.kind === 'movement') {
      if (!Number.isInteger(r.value)) throw Error('请填写整数次数')
      r.seconds = positive(d.seconds)
    }
    if (r.kind === 'contraction') {
      r.seconds = r.value
      r.end = r.at + r.value * 1000
    }
    r.summary = r.value + ' ' + r.unit + (r.kind === 'movement' ? ' · ' + r.seconds + ' 秒' : '')
  } else if (r.kind === 'pressure') {
    r.high = positive(d.high)
    r.low = positive(d.low)
    if (r.high <= r.low || !Number.isInteger(r.high) || !Number.isInteger(r.low))
      throw Error('请核对高压和低压')
    r.unit = 'mmHg'
    r.summary = r.high + '/' + r.low + ' mmHg'
  } else if (
    !['note', 'question', 'mood', 'recovery'].includes(r.kind) ||
    (!r.text && !(r.kind === 'note' && d.photo))
  )
    throw Error('请填写内容')
  const timers = { ...c.prefs.timers }
  if (d.timed) delete timers[c.id + '/' + r.kind]
  const commit = (row) => family.changeCare({ edits: [row], ...(d.timed ? { prefs: { timers } } : {}) })
  if (r.kind === 'note') {
    const old = rows('note').find((v) => v.id === r.id)
    require('./media').commitMedia({ ...r, photo: d.photo || '' }, old, commit)
  } else commit(r)
  return r.id
}
module.exports = {
  birth,
  correct,
  remove,
  timer,
  units,
  current,
  pregnancies,
  select,
  cycle,
  dueFromLmp,
  gestation,
  create,
  rows,
  save
}

const family = require('./family')
const { uid } = require('./seed')
const { dateKey, epoch, validDay, shift, days } = require('./date')

function pregnancies() {
  return family.careState().rows.filter(r => r.kind === 'pregnancy')
}
function current() {
  const { id, actor, prefs, conflicts } = family.careState()
  const pregnancy = pregnancies().find(p => p.id === id)
  const baby = family.load().babies.find(b => b.id === id)
  const stage = pregnancy ? 'pregnancy' : 'baby'
  const familyCode = family.code()
  const owner = pregnancy ? pregnancy.owner === actor : Boolean(baby?.maternalOwner === actor)
  return { id, actor, stage, owner, pregnancy, name: pregnancy?.name || baby?.name, prefs, conflicts,
    key: [familyCode, actor, stage, id].join('/') }
}
function select(id) {
  if (!pregnancies().some(r => r.id === id) && !family.load().babies.some(b => b.id === id))
    throw Error('档案已变更，请重新选择')
  family.changeCare({ target: id })
}
function gestation(due, day = dateKey()) {
  const start = shift(due, -280)
  const n = Math.max(0, days(start, day))
  const weeks = Math.floor(n / 7)
  const remaining = days(day, due)
  return { start, weeks, days: n % 7, daysToDue: Math.max(0, remaining),
    label: weeks + ' 周 ' + n % 7 + ' 天',
    countdown: remaining < 0 ? '已过预产期 ' + -remaining + ' 天' : '距预产期 ' + remaining + ' 天' }
}
function create({ due, nickname, name }) {
  if (!validDay(due)) throw Error('请选择预产期')
  const id = 'p-' + uid()
  const row = { kind:'pregnancy', target:id, id, name:String(nickname || name || '').trim().slice(0,16) || '宝宝',
    due, audience:'all', status:'active' }
  family.changeCare({ edits:[row], target:id }, s => {
    s.babies = s.babies.filter(b => !b.onboarding || b.records.length || b.items.length)
    // Only shared album and meal resources belong here. No invented birth time.
    s.resources = [...(s.resources || []), { id, name:row.name, resource:true, records:[], items:[], days:{}, timers:{}, checked:{} }]
  })
  return id
}
function rows(kind) {
  const { id, actor } = current()
  return family.careState().rows.filter(r => r.target === id && r.kind !== 'pregnancy' && (!kind || r.kind === kind))
    .map(r => ({ ...r, mine:r.owner === actor }))
}
function save(d) {
  const c = current()
  if (d.key && d.key !== c.key) throw Error('请重新选择档案')
  if (c.pregnancy && !c.owner) throw Error('仅本人可记录')
  if (!validDay(d.day) || d.day > dateKey() || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time))
    throw Error('请核对日期和时间')
  const r = { id:d.id || uid(), stamp:d.stamp, kind:d.kind, target:c.id,
    day:d.day, time:d.time, at:epoch(d.day,d.time), text:String(d.text || '').trim().slice(0,2000) }
  if (r.kind !== 'note' || !r.text) throw Error('请填写手记')
  family.changeCare({ edits:[r] })
  return r.id
}
module.exports = { current, pregnancies, select, gestation, create, rows, save }

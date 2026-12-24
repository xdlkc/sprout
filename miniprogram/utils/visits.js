const care = require('./care')
const family = require('./family')
const media = require('./media')
const prenatal = require('./prenatal')
const { uid } = require('./seed')
const { dateKey, epoch, validDay } = require('./date')
const checklist = ['确认去医院的路线', '带好证件与就诊卡', '确认陪诊时间']
function project(v) {
  const rows = care.rows()
  const old = rows.find((r) => r.id === 'appointment-' + v.id)
  const audience = v.share && !v.deleted ? v.assignee : ''
  const edits = [
    {
      kind: 'appointment',
      id: 'appointment-' + v.id,
      stamp: old?.stamp,
      target: v.target,
      day: v.day,
      time: v.time,
      assignee: v.assignee,
      place: v.place,
      audience,
      deleted: Boolean(v.deleted)
    }
  ]
  checklist.forEach((title, i) => {
    const id = 'prep-' + v.id + '-' + i
    const task = rows.find((r) => r.id === id)
    edits.push({
      id,
      kind: 'task',
      target: v.target,
      stamp: task?.stamp,
      source: v.id,
      categoryName: '陪诊',
      day: v.day,
      time: v.time,
      at: v.at,
      title,
      assignee: v.assignee,
      audience,
      done: Boolean(task?.done),
      deleted: Boolean(v.deleted)
    })
  })
  return edits
}
function save(d) {
  const c = care.current()
  if (!c.pregnancy || !c.owner || (d.key && d.key !== c.key)) throw Error('请切换到本人孕期档案')
  const prev = d.id && care.rows('visit').find((r) => r.id === d.id)
  if (d.id && !prev) throw Error('预约已变更')
  if (!validDay(d.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time)) throw Error('请核对检查时间')
  if (d.archived && d.day > dateKey()) throw Error('未来预约不能归档为已就诊')
  if (d.proposalId && family.hasCareReceipt(d.proposalId)) throw Error('这条产检单已处理')
  const id = d.id || d.proposalId || uid()
  const checkId = prev ? prev.checkId : d.checkId
  const checkTitle = checkId && prenatal.title(checkId)
  if (!prev && checkTitle && care.rows('visit').some(r => r.checkId === checkId))
    throw Error('已有这项产检，请打开原记录核对')
  const assignee = d.assignee || 'all'
  const v = {
    id,
    stamp: d.stamp,
    target: c.id,
    kind: 'visit',
    day: d.day,
    time: d.time,
    at: epoch(d.day, d.time),
    assignee,
    place: (d.place || '').trim().slice(0, 100),
    text: (d.text || '').trim().slice(0, 2000),
    questions: (d.questions || '').trim().slice(0, 2000),
    share: Boolean(d.share && assignee !== c.actor),
    archived: Boolean(d.archived),
    remind: Boolean(d.remind),
    parent: d.parent || '',
    deleted: Boolean(d.deleted),
    ...(checkTitle ? { checkId } : {}),
    title: checkTitle || (d.parent ? '产科复诊' : '产科门诊')
  }
  if (d.parent) {
    const original = care.rows('visit').find((r) => r.id === d.parent)
    if (!original?.archived || d.day <= original.day) throw Error('复诊应在已归档的检查日之后')
    if (care.rows('visit').some((r) => r.parent === d.parent && r.id !== id))
      throw Error('已安排复诊，请打开原预约改期')
  }
  return media.commitMedia({ photo: d.deleted ? '' : d.photo || '' }, prev || null, ({ photo }) => {
    family.changeCare({ edits: [{ ...v, photo }, ...project(v)] })
    return id
  })
}
function setSharing(on) {
  const edits = []
  if (!on) {
    for (const r of family.careState().rows) {
      if (r.owner !== family.info().member.id) continue
      if (r.kind === 'visit' && r.share) edits.push({ ...r, share: false })
      if (r.kind === 'appointment' || (r.kind === 'task' && r.source)) edits.push({ ...r, audience: '' })
    }
  }
  family.changeCare({ edits, prefs: { share: on } })
}
function list() {
  const c = care.current()
  return care
    .rows(c.owner ? 'visit' : 'appointment')
    .map((r) => ({
      ...r,
      title: r.title || '产检安排',
      visitId: c.owner ? r.id : r.id.slice('appointment-'.length),
      person: family.info().members.find((m) => m.id === r.assignee)?.nickname || '一起完成'
    }))
    .sort((a, b) => epoch(a.day, a.time) - epoch(b.day, b.time))
}
module.exports = { save, setSharing, list }

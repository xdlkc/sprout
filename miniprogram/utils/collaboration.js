const family = require('./family')
const care = require('./care')
const { uid } = require('./seed')
const { dateKey, validDay, epoch } = require('./date')

const checklist = [
  '证件 · 身份证与医保卡',
  '证件 · 产检资料',
  '妈妈 · 洗漱用品',
  '妈妈 · 换洗衣物',
  '宝宝 · 包被衣物',
  '宝宝 · 纸尿裤'
]
const categories = ['家庭安排', '陪诊', '待产准备', '复查', '接种预约', '个人提醒']
function members() {
  const me = family.info().member
  return [
    { id: 'all', name: '一起完成' },
    ...family.info().members.map((m) => ({ id: m.id, name: m.id === me.id ? '自己' : m.nickname || m.role }))
  ]
}
function targetRows(kind) {
  const id = care.current().id
  const parent = family.load().babies.find((b) => b.id === id)?.pregnancyId
  return family
    .careState()
    .rows.filter((r) => r.kind === kind && (r.target === id || (parent && r.target === parent)))
}
function pack() {
  const id = care.current().id
  const target = family.load().babies.find((b) => b.id === id)?.pregnancyId || id
  const list = targetRows('pack')
  return checklist.map(
    (title, i) =>
      list.find((r) => r.id === 'pack-' + target + '-' + i) || {
        id: 'pack-' + target + '-' + i,
        title,
        target,
        kind: 'pack',
        audience: 'all',
        done: false
      }
  )
}
function task(d) {
  const c = care.current()
  const prev = d.id && targetRows('task').find((r) => r.id === d.id)
  if ((d.key && d.key !== c.key) || (d.id && (!prev || prev.owner !== c.actor)))
    throw Error('请由创建人更改安排')
  if (!validDay(d.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time)) throw Error('请填写日期与时间')
  const title = String(d.text || d.title || '')
    .trim()
    .slice(0, 120)
  if (!title) throw Error('请填写安排内容')
  const assignee = d.assignee || 'all'
  if (!members().some((m) => m.id === assignee)) throw Error('请核对负责人')
  if (prev?.source) throw Error('请在产检安排中更改陪诊任务')
  const audience = assignee === c.actor || d.categoryName === '个人提醒' ? '' : assignee
  const r = {
    id: d.id || uid(),
    kind: 'task',
    target: prev?.target || c.id,
    stamp: d.stamp,
    day: d.day,
    time: d.time,
    at: epoch(d.day, d.time),
    categoryName: categories.includes(d.categoryName) ? d.categoryName : categories[0],
    assignee,
    audience,
    title,
    done: Boolean(prev?.done),
    remind: Boolean(d.remind)
  }
  family.changeCare({ edits: [r] })
  return r.id
}
function toggle(id) {
  const r = [...pack(), ...targetRows('task')].find((r) => r.id === id)
  if (!r) throw Error('安排已变更，请刷新')
  family.changeCare({ edits: [{ ...r, done: !r.done }] })
}
function handoff(text, stamp, publish, day = dateKey(), refs = []) {
  const c = care.current()
  if (c.pregnancy || !validDay(day)) throw Error('请选择宝宝和交班日期')
  const clean = String(text || '')
    .trim()
    .slice(0, 1500)
  if (!clean) throw Error('请填写交班内容')
  const draft = care.rows('draft')[0]
  const edits = publish
    ? [
        {
          id: 'handoff-' + c.id,
          kind: 'handoff',
          target: c.id,
          stamp,
          audience: 'all',
          author: c.actor,
          text: clean,
          day,
          refs
        }
      ]
    : [{ id: draft?.id || uid(), kind: 'draft', target: c.id, stamp: draft?.stamp, text: clean, day, refs }]
  if (publish && draft) edits.push({ ...draft, deleted: true, text: '', refs: [] })
  family.changeCare({ edits })
}
function summary(c, filter) {
  const people = members()
  const all = targetRows('task')
    .map((r) => ({
      ...r,
      mine: r.owner === c.actor,
      person: people.find((m) => m.id === r.assignee)?.name || '家人'
    }))
    .sort((a, b) => a.at - b.at)
  const related = all.filter((r) => r.assignee === 'all' || r.assignee === c.actor)
  const tasks = filter === '与我有关' ? related : filter === '已完成' ? all.filter((r) => r.done) : all
  const bag = pack()
  return {
    tasks,
    related,
    people,
    categories,
    taskFilters: ['全部', '与我有关', '已完成'],
    taskDone: all.filter((r) => r.done).length,
    taskTotal: all.length,
    bag,
    packed: bag.filter((r) => r.done).length,
    published: care.rows('handoff')[0] || null,
    draftHandoff: care.rows('draft')[0] || null
  }
}
module.exports = { task, targetRows, pack, toggle, handoff, summary }

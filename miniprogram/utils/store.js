const family = require('./family')
const { uid, profile, postpartumStage } = require('./seed')
const { dateKey, validDay, round, epoch, timeKey } = require('./date')
const records = require('./records')
const media = require('./media')
const timers = require('./timers')
const inventory = require('./inventory')
const { emptyDay } = require('./nutrition')
const vaccines = require('./vaccines')
const load = () => family.load()
function baby(s = load()) {
  return s.babies.find((b) => b.id === s.active)
}
function target(s = load()) {
  const b = baby(s) || s.resources?.find(r => r.id === s.active)
  if (!b) throw Error('请重新选择档案')
  return b
}
function album(s = load()) {
  const b = target(s)
  const archive = s.resources?.find(r => r.id === b.pregnancyId)
  if (!archive) return b
  return { ...b, records:[...b.records,...archive.records], reactions:{...archive.reactions,...b.reactions},
    comments:{...archive.comments,...b.comments} }
}
function sourceForMoment(s, id) {
  const b = target(s)
  return id && s.resources?.find(r => r.id === b.pregnancyId &&
    (r.records.some(v => v.id === id) || r.comments?.[id])) || b
}
function transact(update, momentId) {
  const before = load()
  const next = JSON.parse(JSON.stringify(before))
  const result = update(sourceForMoment(next,momentId), next)
  family.commit(before, next)
  return result
}
function find(rows, id) {
  const row = rows.find((i) => i.id === id)
  if (!row) throw Error('这条记录已不存在')
  return row
}
function untouchedDemo(b, revisions) {
  // Seed data shares one revision. Later edits, including deletions, belong to the family.
  return b.demo && !b.keepDemo &&
    b.records.every((r) => !r.by && r.updatedAt === b.updatedAt) &&
    b.items.every((i) => i.updatedAt === b.updatedAt) &&
    Object.entries(revisions).every(([key, r]) =>
      !key.startsWith(b.id + '/') || (!r.deleted && r.updatedAt === b.updatedAt))
}
function isOnboardingBaby(b) {
  return Boolean(
    b &&
      b.onboarding &&
      !b.records?.length &&
      !b.items?.length &&
      !Object.keys(b.days || {}).length &&
      !Object.keys(b.checked || {}).length &&
      !Object.keys(b.timers || {}).length
  )
}
function isOnboarding(s = load()) {
  return Boolean(s?.babies?.length === 1 && isOnboardingBaby(s.babies[0]))
}
function saveProfile(d) {
  return transact((b, s) => {
    const name = String(d.name || '').trim()
    if (!name) throw Error('请填写宝宝昵称')
    if (!validDay(d.birth)) throw Error('请选择出生日期')
    if (d.birth > dateKey()) throw Error('出生日期不能晚于今天')
    const gest = inventory.number(d.gest, 22, 42, '出生孕周')
    const fields = { name, birth: d.birth, sex: d.sex === 'boys' ? 'boys' : 'girls', gest }
    const target = d.id ? find(s.babies, d.id) : profile(fields)
    if (target.onboarding) {
      delete target.onboarding
      delete target.demo
      target.stage = postpartumStage(d.birth)
    } else if (target.demo && d.keepDemo !== true) {
      delete target.demo
      delete target.keepDemo
      Object.assign(target, { records: [], items: [], days: {}, timers: {}, checked: {}, stage: postpartumStage(d.birth) })
      if (d.removeOtherDemos !== false)
        s.babies = s.babies.filter((v) => v.id === target.id || !untouchedDemo(v, s.revisions))
    } else {
      if (target.demo) target.keepDemo = true
      const earliest = target.records.reduce((at, r) => Math.min(at, r.at), Infinity)
      if (Number.isFinite(earliest) && dateKey(earliest) < d.birth)
        throw Error('出生日期晚于最早记录（' + dateKey(earliest) + '），请先删除早期记录或新建宝宝档案')
    }
    if (['顺产', '剖宫产'].includes(d.delivery)) fields.delivery = d.delivery
    if (target.pregnancyId) {
      if (d.birthGrams != null && d.birthGrams !== '') fields.birthGrams = inventory.number(d.birthGrams,1,99999,'出生体重')
      if (d.birthTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.birthTime)) throw Error('请核对出生时间')
      if (d.birthTime != null) fields.birthTime = d.birthTime
    }
    Object.assign(target, fields)
    if (!d.id) {
      s.babies = s.babies.filter((v) => !isOnboardingBaby(v))
      s.babies.push(target)
    }
    s.active = target.id
    return target.id
  })
}
function deleteProfile(id) {
  return transact((b, s) => {
    const target = find(s.babies, id)
    if (s.babies.length === 1 && !target.demo) throw Error('请至少保留一份宝宝档案')
    s.babies = s.babies.filter((v) => v.id !== id)
    if (!s.babies.length) s.babies.push(profile({ name: '宝宝' }))
    if (s.active === id) s.active = s.babies[0].id
  })
}
function switchBaby(id) {
  transact((b, s) => {
    s.active = find(s.babies, id).id
  })
}
function large(value) {
  family.updateMember({ prefs: { large: Boolean(value) } })
}
function viewMode(value) {
  family.updateMember({ prefs: { viewMode: value === 'viewer' ? 'viewer' : 'caregiver' } })
}
function formulaStock(b, r, old, allowUnlinkedFormula = false) {
  const deltas = new Map()
  if (old && old.used) deltas.set(old.itemId, old.used)
  const hasActiveFormula = b.items.some((i) => i.cat === '奶粉' && !i.deleted)
  if (r.type === 'bottle' && r.milk === '配方奶' && (r.itemId || (!allowUnlinkedFormula && hasActiveFormula))) {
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
function bindDiaper(id) {
  return transact(b => {
    if (id && !b.items.some(i => i.id === id && !i.deleted && i.cat === '纸尿裤')) throw Error('请先登记纸尿裤')
    b.diaperItem = id || ''
  })
}
function diaperPreview(b, old) {
  if (old?.diaperId) return old.used ? '已扣 1 片，编辑不重复扣减' : '原记录未扣减'
  const item = b.items.find(i => i.id === b.diaperItem && i.cat === '纸尿裤' && !i.deleted)
  return !item ? '未关联纸尿裤，不扣库存' : item.remaining >= 1
    ? item.name + ' · 将扣 1 片，余 ' + (item.remaining-1) + ' 片' : '库存不足，本次不扣减'
}
function diaperStock(b, row, old) {
  row.diaperId = old?.diaperId || row.id
  const item = b.items.find(i => i.id === b.diaperItem && i.cat === '纸尿裤' && !i.deleted)
  // An edit keeps its original receipt, even after a recount, relink or restock.
  row.itemId = old ? old.itemId || '' : item?.id || ''
  row.used = old ? old.used || 0 : Number(Boolean(item && item.remaining >= 1))
  if (!old && row.used) item.remaining--
}
function saveRecord(d, id, { proposalId, allowUnlinkedFormula = false } = {}) {
  const current = sourceForMoment(load(),id)
  if (current.resource && d.type !== 'moment') throw Error('请先选择已出生的宝宝')
  if (proposalId && (current.records.some((r) => r.id === proposalId) ||
    load().revisions?.[current.id + '/record/' + proposalId]?.deleted)) return proposalId
  const old = id ? find(current.records, id) : null
  return media.commitMedia(records.prepare(current, d, old), old, (row) => transact((b) => {
    if (old && old.type !== row.type && ![old.type,row.type].every(type => ['pee','poop'].includes(type)))
      throw Error('请重新选择记录类型')
    if (row.type === 'bottle') formulaStock(b, row, old, allowUnlinkedFormula || (old?.milk === '配方奶' && !old.itemId))
    if (row.dose) delete b.checked[row.dose]
    row.id = old ? old.id : proposalId || uid()
    if (['pee','poop'].includes(row.type)) diaperStock(b,row,old)
    if (!old && row.type === 'moment') row.byId = family.info().member.id
    else if (old && old.byId) row.byId = old.byId
    if (old) b.records[b.records.findIndex((r) => r.id === id)] = row
    else b.records.push(row)
    return row.id
  },id))
}
function pruneRecordChildren(b, key, recordId) {
  const map = b[key], removed = []
  if (!map) return removed
  for (const [k, v] of Object.entries(map)) {
    if (v?.recordId === recordId) {
      removed.push(v)
      delete map[k]
    }
  }
  if (!Object.keys(map).length) delete b[key]
  return removed
}
function deleteRecord(id) {
  const removed = transact((b) => {
    const row = find(b.records, id)
    if (row.type === 'bottle') formulaStock(b, {}, row)
    if (row.diaperId && row.used) find(b.items,row.itemId).remaining += row.used
    b.records.splice(b.records.indexOf(row), 1)
    const files = media.localAttachments(row)
    if (row.type === 'moment') {
      pruneRecordChildren(b, 'reactions', id)
      for (const c of pruneRecordChildren(b, 'comments', id)) files.push(...media.localAttachments(c))
    }
    return files
  },id)
  media.discardRemoved(removed)
}
function assertMoment(b, recordId) {
  if (!b.records.some((r) => r.id === recordId && r.type === 'moment')) {
    throw Error('这条成长记录已不存在')
  }
}
function toggleMomentLike(recordId) {
  return transact((b) => {
    assertMoment(b, recordId)
    const me = family.info().member
    const key = recordId + ':' + me.id
    const reactions = b.reactions || (b.reactions = {})
    if (reactions[key]) {
      delete reactions[key]
      if (!Object.keys(reactions).length) delete b.reactions
      return false
    }
    reactions[key] = { recordId, memberId: me.id, by: me.nickname || me.role, at: Date.now() }
    return true
  },recordId)
}
function addMomentComment(recordId, text) {
  return transact((b) => {
    assertMoment(b, recordId)
    const clean = Array.from(String(text || '').trim()).slice(0, 200).join('')
    if (!clean) throw Error('请填写留言内容')
    const me = family.info().member
    const id = uid()
    ;(b.comments || (b.comments = {}))[id] = {
      id,
      recordId,
      memberId: me.id,
      by: me.nickname || me.role,
      text: clean,
      at: Date.now()
    }
    return id
  },recordId)
}
const VOICE_COMMENT_MAX_SECONDS = 60
// Voice comments carry an audio attachment that syncs like a journal recording.
function addMomentVoiceComment(recordId, path, durationMs) {
  if (!path || typeof path !== 'string') throw Error('未录到声音，请再试一次')
  const ms = Number(durationMs)
  if (!(ms >= 1000)) throw Error('说话时间太短，请按住多说一会儿')
  const duration = Math.min(VOICE_COMMENT_MAX_SECONDS, Math.max(1, Math.round(ms / 1000)))
  assertMoment(album(), recordId)
  return media.commitMedia({ audio: path }, null, (row) => transact((b) => {
    assertMoment(b, recordId)
    const me = family.info().member
    const id = uid()
    ;(b.comments || (b.comments = {}))[id] = {
      id,
      recordId,
      memberId: me.id,
      by: me.nickname || me.role,
      audio: row.audio,
      duration,
      at: Date.now()
    }
    return id
  },recordId))
}
function deleteMomentComment(commentId) {
  const removed = transact((b) => {
    const comment = b.comments?.[commentId]
    if (!comment) throw Error('这条留言已不存在')
    const me = family.info().member
    if (me.prefs?.viewMode === 'viewer' && comment.memberId !== me.id) {
      throw Error('仅可删除自己发送的留言')
    }
    delete b.comments[commentId]
    if (!Object.keys(b.comments).length) delete b.comments
    return media.localAttachments(comment)
  },commentId)
  media.discardRemoved(removed)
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
  if (type === 'breast' && action === 'switch' && d.side && baby().timers.breast?.side === d.side)
    return null
  return transact((b) => {
    if (b.resource) throw Error('请选择已出生的宝宝')
    if (!['breast', 'sleep'].includes(type)) throw Error('未知计时项目')
    const t = b.timers[type]
    if (t && type === 'breast' && d.way && d.way !== (t.way || '亲喂'))
      throw Error('已有' + (t.way || '亲喂') + '计时')
    if (action === 'start') {
      if (d.day && d.day !== dateKey(now)) throw Error('历史日期请使用手动补记')
      if (!t) {
        const fields = { ...d }
        if (type === 'breast') {
          if (d.way === '吸奶器' && d.pumpedMl === undefined) fields.pumpedMl = records.lastPumpedMl(b)
          if (d.way !== '吸奶器' && !d.side) fields.side = timers.oppositeSide(records.lastBreastSide(b))
        }
        b.timers[type] = timers.start(type, now, fields)
      }
      return
    }
    if (!t) throw Error('计时尚未开始')
    if (action === 'cancel') {
      delete b.timers[type]
      return
    }
    if (t.way === '吸奶器' && d.pumpedMl !== undefined) t.pumpedMl = timers.pumpVolume(d.pumpedMl)
    if (action === 'volume' && t.way === '吸奶器') return
    if (action === 'reset') {
      b.timers[type] = timers.start(type, now, { ...t, side: d.side || t.side, method: d.method || t.method })
      return
    }
    if (d.method) t.method = d.method
    if (action === 'method') return
    if (action === 'pause' || action === 'switch') {
      if (action === 'switch' && t.way === '吸奶器' && t.side === '双侧') return null
      b.timers[type] = timers.change(t, action, now, d.side)
      // A pump side change restarts the clock. Finish saves the expressed volume once.
      if (action === 'pause' || type !== 'breast' || t.way === '吸奶器') return
      if (!timers.elapsed(t, now)) return null
    } else if (action === 'finish') {
      delete b.timers[type]
    } else throw Error('未知计时操作')
    const row = { ...timers.record(t, now, action === 'switch' ? t.side : undefined), id: uid() }
    b.records.push(row)
    return row.id
  })
}
function saveItem(d, proposalId) {
  if (proposalId && (baby().items.some((i) => i.id === proposalId) ||
    load().revisions?.[baby().id + '/item/' + proposalId]?.deleted)) return proposalId
  return transact((b) => {
    const old = d.id ? find(b.items, d.id) : null
    const i = inventory.normalize(d, old)
    if (old) {
      if (d.updatedAt && d.updatedAt !== old.updatedAt) throw Error('余量已更新为 ' + old.remaining + old.unit + '，请重新核对')
      if (b.records.some(r => r.diaperId && r.itemId === i.id) && i.cat !== '纸尿裤') throw Error('已关联换片，请保留纸尿裤品类')
      if (b.records.some((r) => r.type === 'bottle' && r.used && r.itemId === i.id) && i.cat !== '奶粉')
        throw Error('已关联喂奶记录，请保留奶粉品类')
      Object.assign(old, i)
    } else {
      i.id = proposalId || uid()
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
  target,
  album,
  isOnboardingBaby,
  isOnboarding,
  transact,
  saveProfile,
  deleteProfile,
  switchBaby,
  large,
  viewMode,
  bindDiaper,
  diaperPreview,
  saveRecord,
  deleteRecord,
  removeRecord: deleteRecord,
  toggleMomentLike,
  addMomentComment,
  addMomentVoiceComment,
  deleteMomentComment,
  privacy,
  toggleD3,
  timer,
  saveItem,
  itemAction,
  dayData,
  updateDay,
  checkVaccine
}

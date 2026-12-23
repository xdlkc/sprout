// Both deployable roots carry this module. check-mp verifies that the copies match.
const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const digits = '23456789'
const roles = ['妈妈', '爸爸', '奶奶', '外婆', '爷爷', '外公', '月嫂/育儿嫂', '其他']
const filters = ['全部', '喝奶', '便尿', '睡眠']
const volumes = [90, 120, 150, 180]
const viewModes = ['caregiver', 'viewer']
const elder = (role) => ['奶奶', '外婆', '爷爷', '外公'].includes(role)
function familyCode(value) {
  const code = String(value || '')
    .trim()
    .toUpperCase()
  return /^[A-Z0-9]{8}$/.test(code) && /[A-Z]/.test(code) && /\d/.test(code) ? code : ''
}
function generateCode(randomIndex) {
  const chars = letters + digits
  const pick = randomIndex || ((max) => Math.floor(Math.random() * max))
  let code
  do {
    code = ''
    for (let n = 0; n < 8; n++) code += chars[pick(chars.length)]
  } while (!familyCode(code))
  return code
}
function memberProfile(input = {}, previous = {}) {
  const role = roles.includes(input.role) ? input.role : previous.role || roles[0]
  const prefs = { ...previous.prefs, ...input.prefs }
  if (role !== previous.role && elder(role) && typeof input.prefs?.large !== 'boolean') prefs.large = true
  if (role !== previous.role && elder(role) && !viewModes.includes(input.prefs?.viewMode)) prefs.viewMode = 'viewer'
  const fallbackName = previous.nickname && previous.nickname !== previous.role ? previous.nickname : role
  return {
    role,
    nickname:
      String(input.nickname === undefined ? fallbackName : input.nickname)
        .trim()
        .slice(0, 16) || role,
    prefs: {
      large: typeof prefs.large === 'boolean' ? prefs.large : elder(role),
      viewMode: viewModes.includes(prefs.viewMode) ? prefs.viewMode : elder(role) ? 'viewer' : 'caregiver',
      haptic: prefs.haptic !== false,
      defaultBottleMl: volumes.includes(Number(prefs.defaultBottleMl))
        ? Number(prefs.defaultBottleMl)
        : 120,
      defaultFilter: filters.includes(prefs.defaultFilter) ? prefs.defaultFilter : filters[0]
    }
  }
}

const times = ['07:30', '10:00', '12:00', '15:00', '18:00', '20:30']
const emptyMeal = (time) => ({ time, foods: [], status: [], photo: '' })
const emptyDay = () => ({ water: 0, meals: times.map(emptyMeal) })
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
function safeKey(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    !['__proto__', 'prototype', 'constructor'].includes(value) &&
    !/[./$\u0000]/.test(value)
  )
}
function usedStock(records) {
  const used = new Map()
  for (const r of records) if (r.itemId && r.used) used.set(r.itemId, (used.get(r.itemId) || 0) + r.used)
  return used
}
const cents = (value) => Math.round(value * 100) / 100
// Flatten only for merging. Paths are stable across array reordering and valid MongoDB field names.
function entries(snapshot = {}) {
  const out = new Map()
  const revisions = snapshot.revisions || {}
  for (const [key, rev] of Object.entries(revisions)) {
    if (rev.deleted) out.set(key, { updatedAt: rev.updatedAt, deleted: true })
  }
  for (const b of [...(snapshot.babies || []), ...(snapshot.resources || [])]) {
    if (!safeKey(b.id)) throw Error('宝宝标识无效')
    function add(kind, id, value, updatedAt = 0) {
      if (!safeKey(id)) throw Error('手记标识无效')
      const key = [b.id, kind, id].join('/')
      const version = Number(updatedAt || (revisions[key] || {}).updatedAt || 0)
      if (!Number.isSafeInteger(version) || version < 0) throw Error('手记版本无效')
      out.set(key, { value, updatedAt: version })
    }
    const {
      records = [],
      items = [],
      days = {},
      checked = {},
      timers = {},
      reactions = {},
      comments = {},
      updatedAt,
      ...profile
    } = b
    add('baby', b.id, profile, updatedAt)
    const used = usedStock(records)
    for (const { updatedAt, ...record } of records) add('record', record.id, record, updatedAt)
    for (const { updatedAt, ...item } of items) {
      // A physical stock count includes all logged feeds. Merge that baseline, then deduct the merged feeds once.
      add(
        'item',
        item.id,
        { ...item, remaining: cents(item.remaining + (used.get(item.id) || 0)) },
        updatedAt
      )
    }
    for (const [id, value] of Object.entries(checked)) add('vaccine', id, value)
    for (const [id, value] of Object.entries(timers)) add('timer', id, value)
    for (const [id, value] of Object.entries(reactions || {})) add('reaction', id, value)
    for (const [id, value] of Object.entries(comments || {})) add('comment', id, value)
    for (const [day, data] of Object.entries(days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw Error('手记日期无效')
      if (data.water) add('water', day, data.water)
      data.meals.forEach((m, i) => {
        if (i < times.length && (m.time !== times[i] || m.foods.length || m.status.length || m.photo))
          add('meal', day + ':' + i, m)
      })
    }
  }
  return out
}
function snapshotOf(rows) {
  const babies = new Map(),
    revisions = {}
  for (const [key, row] of rows) {
    const [babyId, kind] = key.split('/')
    if (kind === 'baby' && !row.deleted)
      babies.set(babyId, {
        ...row.value,
        updatedAt: row.updatedAt,
        records: [],
        items: [],
        days: {},
        checked: {},
        timers: {}
      })
  }
  let clock = 0
  for (const [key, row] of rows) {
    const [babyId, kind, id] = key.split('/')
    const { value, updatedAt } = row
    clock = Math.max(clock, updatedAt)
    if (row.deleted) {
      revisions[key] = { updatedAt, deleted: true }
      continue
    }
    const b = babies.get(babyId)
    if (!b || kind === 'baby') continue
    if (kind === 'record' || kind === 'item') {
      b[kind === 'item' ? 'items' : 'records'].push({ ...value, updatedAt })
      continue
    }
    revisions[key] = { updatedAt }
    if (kind === 'vaccine') b.checked[id] = value
    if (kind === 'timer') b.timers[id] = value
    if (kind === 'reaction') (b.reactions || (b.reactions = {}))[id] = value
    if (kind === 'comment') (b.comments || (b.comments = {}))[id] = value
    if (kind === 'water' || kind === 'meal') {
      const [day, slot] = id.split(':')
      const d = b.days[day] || (b.days[day] = emptyDay())
      if (kind === 'water') d.water = value
      else d.meals[Number(slot)] = value
    }
  }
  for (const b of babies.values()) {
    // Resolve offline competition for a last diaper deterministically. An
    // unsuccessful debit stays at zero and can never credit stock on deletion.
    const remaining = new Map(b.items.map(i => [i.id, i.remaining]))
    for (const r of b.records.filter(r => r.diaperId && r.used).sort((a,b) => a.at-b.at || a.id.localeCompare(b.id))) {
      const left = remaining.get(r.itemId) || 0
      if (left < 1) r.used = 0
      else remaining.set(r.itemId, left-1)
    }
    const used = usedStock(b.records)
    for (const i of b.items) i.remaining = cents(i.remaining - (used.get(i.id) || 0))
  }
  const all = Array.from(babies.values())
  const resources = all.filter(b => b.resource === true)
  return { version: 1, babies: all.filter(b => !b.resource), ...(resources.length ? { resources } : {}), revisions, clock }
}
function stamp(before, after, by) {
  const old = entries(before),
    next = entries(after)
  const updatedAt = Math.max(Date.now(), (before.clock || 0) + 1)
  for (const [key, row] of next) {
    const prior = old.get(key)
    if (!row.deleted && (!prior || prior.deleted || !same(prior.value, row.value))) {
      row.updatedAt = updatedAt
      if (by && key.split('/')[1] === 'record') row.value.by = by
    }
  }
  for (const [key, row] of old) {
    if (!next.has(key)) next.set(key, row.deleted ? row : { updatedAt, deleted: true })
  }
  return snapshotOf(next)
}
function merge(left, right) {
  const rows = entries(left)
  for (const [key, b] of entries(right)) {
    const a = rows.get(key)
    // Equal millisecond edits converge in either direction; deletion wins a tie.
    if (
      !a ||
      b.updatedAt > a.updatedAt ||
      (b.updatedAt === a.updatedAt &&
        (b.deleted || (!a.deleted && JSON.stringify(b.value) > JSON.stringify(a.value))))
    )
      rows.set(key, b)
  }
  return snapshotOf(rows)
}
function mergeFamily(current, incoming) {
  const merged = merge(current, incoming)
  // Two caregivers can each delete the other's last remaining baby while offline.
  // Honor the first committed deletion and retain that family's last journal.
  if (!merged.babies.length && current?.babies?.length && incoming?.babies?.length) return current
  return merged
}
module.exports = { roles, filters, volumes, viewModes, elder, familyCode, generateCode, memberProfile, stamp, merge, mergeFamily }

// Personal rows never participate in workspace flattening, album signing or family memory.
// A linked journal is a projection for one verified subject. A sync replaces that projection.
const { uid } = require('./seed')
const shared = ['pregnancy', 'pack', 'handoff', 'task', 'appointment']
const visible = (row, actor) =>
  row.owner === actor || (shared.includes(row.kind) && (row.audience === 'all' || row.audience === actor))

function read(space, actor) {
  const ledger = space.care || {}
  const rows = (ledger.rows || []).filter((row) => visible(row, actor) && !row.deleted)
  const profiles = rows.filter((r) => r.kind === 'pregnancy')
  const ids = space.snapshot.babies.map((b) => b.id).concat(profiles.map((p) => p.id))
  const preferred = ledger.targets?.[actor] || space.activeBaby
  const id = ids.includes(preferred) ? preferred : ids[0]
  return { id, rows, actor, prefs: ledger.prefs?.[actor] || {}, conflicts: ledger.conflicts?.[actor] || [] }
}

function change(space, actor, { edits = [], target, prefs, dismiss }) {
  const ledger = space.care || {}
  const rows = [...(ledger.rows || [])]
  const pending = [...(ledger.pending || [])]
  for (const edit of edits) {
    const index = rows.findIndex((r) => r.id === edit.id)
    const prev = rows[index]
    if (prev?.deleted && !edit.deleted) throw Error('此记录已经删除')
    if (prev && (!visible(prev, actor) || prev.kind !== edit.kind || prev.target !== edit.target))
      throw Error('无权更改这条记录')
    if (prev && prev.owner !== actor && !['task', 'pack', 'handoff'].includes(prev.kind))
      throw Error('仅本人可更改')
    if ((!prev && edit.stamp) || (prev && prev.stamp !== edit.stamp)) throw Error('内容已更新，请重新打开核对')
    const row = { ...edit, owner: prev?.owner || actor, stamp: uid(), updated: Date.now(), rev: prev?.rev || 0 }
    if (!shared.includes(row.kind)) row.audience = ''
    if (index < 0) rows.push(row)
    else rows[index] = row
    const op = pending.findIndex((o) => o.id === row.id)
    if (op >= 0) pending.splice(op, 1)
    pending.push({ id: row.id, actor })
  }
  return {
    ...ledger,
    version: 1,
    rows,
    pending,
    targets: { ...ledger.targets, ...(target ? { [actor]: target } : {}) },
    prefs: { ...ledger.prefs, ...(prefs ? { [actor]: { ...ledger.prefs?.[actor], ...prefs } } : {}) },
    conflicts: { ...ledger.conflicts, ...(dismiss ? { [actor]: [] } : {}) }
  }
}

function outgoing(space, actor) {
  const ledger = space.care
  if (!ledger) return []
  return ledger.pending.filter((op) => op.actor === actor).map((op) => ledger.rows.find((r) => r.id === op.id))
}

function receive(space, reply, sent, oldActor) {
  const actor = reply.member.id
  let ledger = space.care
  if (!ledger && !reply.care?.length) return {}
  ledger ||= { version: 1, rows: [], pending: [] }
  // Bind local work only on authenticated creation of that same unlinked workspace.
  if (!space.linked && oldActor && actor !== oldActor && ledger.rows.length) {
    const swap = (id) => (id === oldActor ? actor : id)
    ledger = {
      ...ledger,
      rows: ledger.rows.map((r) => ({
        ...r,
        owner: swap(r.owner),
        assignee: swap(r.assignee),
        audience: swap(r.audience)
      })),
      pending: ledger.pending.map((op) => ({ ...op, actor: swap(op.actor) })),
      targets: { ...ledger.targets, [actor]: ledger.targets?.[oldActor] },
      prefs: { ...ledger.prefs, [actor]: ledger.prefs?.[oldActor] }
    }
  }
  if (!Array.isArray(reply.care)) return { care: ledger }
  const rows = new Map(reply.care.map((r) => [r.id, r]))
  const conflicts = [...(ledger.conflicts?.[actor] || [])]
  // The visit, its appointment and companion checklist are one logical edit.
  // If any version lost a race, do not resend the other parts on their own.
  const group = (row) =>
    row?.kind === 'task'
      ? row.source
      : row?.kind === 'appointment'
        ? row.id.slice('appointment-'.length)
        : row?.kind === 'visit'
          ? row.id
          : ''
  const conflictGroup = reply.careConflict && group(ledger.rows.find((r) => r.id === reply.careConflict))
  const pending = ledger.pending.filter((op) => {
    const row = ledger.rows.find((r) => r.id === op.id)
    const remote = rows.get(op.id)
    if (op.actor !== actor) {
      if (!remote) rows.set(op.id, row)
      return true
    }
    if (conflictGroup && group(row) === conflictGroup && op.id !== reply.careConflict) return false
    const prior = sent?.careOps?.find((o) => o.id === op.id)
    if (remote?.stamp === row.stamp) return false
    if (prior && remote?.stamp === prior.stamp) rows.set(op.id, { ...row, rev: remote.rev })
    else if (reply.careConflict === op.id || (row.rev && !remote)) {
      // A withdrawn projection must disappear even if this device has a stale local toggle.
      if (remote && !remote.deleted) conflicts.push({ id: op.id, kind: remote.kind })
      else if (row.kind === 'visit' && row.parent) {
        const existing = reply.care.find((r) => r.kind === 'visit' && r.parent === row.parent && !r.deleted)
        if (existing) conflicts.push({ id: existing.id, kind: existing.kind })
      }
      return false
    } else rows.set(op.id, row)
    return true
  })
  return {
    care: {
      ...ledger,
      rows: [...rows.values()],
      pending,
      conflicts: { ...ledger.conflicts, [actor]: conflicts }
    }
  }
}
module.exports = { read, change, receive, outgoing }

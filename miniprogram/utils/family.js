const storage = require('./storage')
const cloud = require('./cloud')
const ws = require('./workspace')
const { uid, initial, profile } = require('./seed')
const SETTINGS = 'anxinya.family.settings.v1'
let settings, dir, scope, connected = false, running, retry, delay = 1200
const cache = new Map(), listeners = new Set()
const clone = (v) => JSON.parse(JSON.stringify(v))
const account = () => dir.accounts[dir.identity]
const key = (code) => 'anxinya.family.' + scope + '.' + code
const context = () => scope + '/' + dir.identity
const notify = () => listeners.forEach((fn) => fn())
const displayName = (snap) => snap.babies.map((b) => b.name).join('、') || '我的家庭'
const blank = () => ({ babies: [profile({ name: '宝宝' })] })
function saveDir(next) {
  wx.setStorageSync(key('directory'), next)
  dir = next
}
function read(code) {
  if (!cache.has(code)) {
    const data = storage.read(key(code))
    if (data) cache.set(code, data)
  }
  return cache.get(code)
}
function write(code, data) {
  storage.write(data, key(code))
  cache.set(code, data)
}
function remember(code, name, select = false, previousCode = '') {
  const next = clone(dir), a = next.accounts[next.identity]
  if (previousCode && previousCode !== code) delete a.joined[previousCode]
  a.joined[code] = name
  if (select || !a.active || a.active === previousCode) a.active = code
  saveDir(next)
}
function make(snapshot, prefs, pristine = false) {
  let code
  do { code = ws.generateCode() } while (read(code) || account().joined[code])
  const member = { id: dir.identity, ...ws.memberProfile({ prefs }), pending: true }
  const snap = ws.stamp({}, snapshot)
  write(code, {
    snapshot: snap, activeBaby: snapshot.active || snap.babies[0].id, profiles: { [dir.identity]: member },
    members: [member], creationId: uid(), linked: false, dirty: true, pristine, generation: 1
  })
  remember(code, displayName(snap), true)
  return code
}
function openDirectory(migrate) {
  scope = settings.scopes['env:' + settings.env]
  cache.clear()
  dir = wx.getStorageSync(key('directory')) || {
    identity: settings.device, accounts: { [settings.device]: { active: '', joined: {} } }
  }
  if (!account().active) {
    const legacy = migrate && storage.read()
    if (legacy && (legacy.version !== 1 || !legacy.babies?.some((b) => b.id === legacy.active)))
      throw Error('手记版本无法读取')
    make(legacy || initial(), { large: Boolean(legacy && legacy.large) }, !legacy)
  }
}
function init() {
  if (dir && account().active) return
  settings = wx.getStorageSync(SETTINGS)
  if (!settings) {
    settings = { device: 'local-' + uid(), env: '', scopes: { 'env:': uid() } }
    wx.setStorageSync(SETTINGS, settings)
  }
  openDirectory(!settings.env)
}
function active() {
  init()
  const code = account().active, space = read(code)
  if (!space || !space.profiles[dir.identity]) throw Error('本机家庭手记不完整')
  return { code, space, me: space.profiles[dir.identity] }
}
function load() {
  const { space, me } = active()
  return { ...space.snapshot, active: space.activeBaby, large: me.prefs.large }
}
function info() {
  const { code, space, me } = active()
  return {
    familyCode: code, member: me, members: space.members.map((m) => ({
      id: m.id, role: m.role, nickname: m.nickname, self: m.id === me.id
    })), families: Object.entries(account().joined).map(([familyCode, familyName]) => ({ familyCode, familyName })),
    connected: connected && space.linked, env: settings.env
  }
}
function commit(before, after) {
  const { code, space, me } = active()
  const snapshot = ws.stamp(before, after, me.nickname)
  write(code, { ...space, snapshot, activeBaby: after.active, dirty: true, pristine: false, generation: space.generation + 1 })
  const name = displayName(snapshot)
  if (name !== account().joined[code]) remember(code, name)
  schedule()
}
function updateMember(input) {
  const { code, space, me } = active()
  const member = { ...me, ...ws.memberProfile(input, me), pending: true }
  write(code, {
    ...space, pristine: false, profiles: { ...space.profiles, [dir.identity]: member },
    members: space.members.map((m) => m.id === me.id ? member : m)
  })
  schedule()
}
function createFamily() {
  init()
  const code = make(blank())
  schedule()
  return code
}
function validate(input) {
  const code = ws.familyCode(input)
  if (!code) throw Error('请输入含数字和字母的8位家庭码')
  return code
}
function markOffline() { connected = false; schedule(delay) }
async function previewFamily(input) {
  const code = validate(input), s = read(code)
  if (s && (!s.linked || account().joined[code])) return {
    familyCode: code, familyName: displayName(s.snapshot), memberCount: s.members.length
  }
  try { return await cloud.call('previewFamily', { familyCode: code }) }
  catch (e) {
    if (e.reason) throw e
    throw Error('连接云端后可验证这个家庭码')
  }
}
function accept(reply, localCode, sent, acknowledged) {
  const code = validate(reply.activeFamilyCode), id = dir.identity
  const space = read(localCode) || {}
  const mine = (space.profiles || {})[id]
  const pending = mine && mine.pending && (!acknowledged || !samePrefs(mine, acknowledged))
  const member = pending ? { ...mine, id: reply.member.id } : { ...reply.member, pending: false }
  let local = space.snapshot
  if (sent && space.generation === sent.generation) local = null
  // Upload paths in unchanged rows have the same version as their local file. Prefer the cloud copy.
  if (sent && local) local = withUploadedPaths(local, sent.snapshot)
  const snapshot = local ? ws.merge(reply.snapshot, local) : reply.snapshot
  write(code, {
    snapshot, generation: space.generation || 1, linked: true, pristine: false,
    dirty: Boolean(space.dirty && (!sent || sent.generation !== space.generation)),
    activeBaby: snapshot.babies.some((b) => b.id === space.activeBaby) ? space.activeBaby : snapshot.babies[0].id,
    creationId: space.creationId || '', profiles: { ...space.profiles, [id]: member },
    members: reply.members.map((m) => m.id === member.id ? member : m)
  })
  remember(code, displayName(snapshot), false, localCode)
}
function samePrefs(a, b) {
  return a.nickname === b.nickname && a.role === b.role && JSON.stringify(a.prefs) === JSON.stringify(b.prefs)
}
function withUploadedPaths(local, uploaded) {
  const next = clone(local)
  for (const b of next.babies) {
    const previous = uploaded.babies.find((v) => v.id === b.id)
    if (!previous) continue
    const records = new Map(previous.records.map((r) => [r.id, r]))
    const replace = (row, sent, field) => {
      if (row[field] && !row[field].startsWith('cloud://') && sent && sent[field]?.endsWith('/' + row[field].split('/').pop()))
        row[field] = sent[field]
    }
    for (const r of b.records) {
      replace(r, records.get(r.id), 'photo')
      replace(r, records.get(r.id), 'audio')
    }
    for (const [day, data] of Object.entries(b.days))
      data.meals.forEach((m, i) => replace(m, previous.days[day]?.meals[i], 'photo'))
  }
  return next
}
async function joinFamily(input, inputMember) {
  const code = validate(input), s = read(code), id = dir.identity, ctx = context()
  if (s && !s.linked) {
    const member = { id, ...ws.memberProfile(inputMember, s.profiles[id]), pending: true }
    write(code, { ...s, profiles: { ...s.profiles, [id]: member },
      members: [...s.members.filter((m) => m.id !== member.id), member], pristine: false })
    remember(code, displayName(s.snapshot), true)
  } else {
    if (running) await running
    if (scope !== ctx.split('/')[0]) throw Error('云环境已切换，请重试')
    const scopeAtJoin = scope
    try {
      const reply = await cloud.call('joinFamily', { familyCode: code, member: inputMember })
      if (scope !== scopeAtJoin) throw Error('云环境已切换，请重试')
      identify(reply.openid)
      accept(reply, code, null, read(code)?.profiles[dir.identity])
      remember(code, displayName(reply.snapshot), true)
      connected = true
    } catch (e) {
      if (e.reason || !account().joined[code] || !read(code)?.profiles[dir.identity]) throw e
      remember(code, account().joined[code], true)
      updateMember(inputMember)
      markOffline()
    }
  }
  schedule()
}
async function switchFamily(input) {
  const code = validate(input)
  if (!account().joined[code]) throw Error('请先确认加入该家庭')
  if (!read(code)?.profiles[dir.identity]) {
    const ctx = context(), reply = await cloud.call('syncFamily', { familyCode: code })
    if (ctx !== context() || reply.openid !== dir.identity) throw Error('微信身份已切换')
    accept(reply, code)
  }
  remember(code, account().joined[code], true)
  schedule()
}
function identify(openid) {
  if (!openid) throw Error('微信身份不可用')
  const old = dir.identity
  if (old === openid) return
  const next = clone(dir)
  if (!next.accounts[openid]) next.accounts[openid] = { active: '', joined: {} }
  if (old === settings.device) {
    for (const [code, name] of Object.entries(account().joined)) {
      const s = read(code)
      if (!s || s.linked || !s.profiles[old]) continue
      const profiles = { ...s.profiles, [openid]: s.profiles[old] }
      delete profiles[old]
      write(code, { ...s, profiles })
      next.accounts[openid].joined[code] = name
      if (account().active === code) next.accounts[openid].active = code
    }
    delete next.accounts[old]
  }
  next.identity = openid
  saveDir(next)
}
async function synchronize() {
  init()
  const currentScope = scope
  const boot = await cloud.call('bootstrap')
  if (scope !== currentScope) return false
  identify(boot.openid)
  const ctx = context(), remote = new Set(boot.families.map((f) => f.familyCode))
  const next = clone(dir), a = next.accounts[next.identity]
  for (const code of Object.keys(a.joined)) {
    const s = read(code)
    if ((s && s.linked && !remote.has(code)) || (remote.size && s?.pristine && !s.linked)) delete a.joined[code]
  }
  for (const f of boot.families) a.joined[f.familyCode] = f.familyName
  if (!a.joined[a.active]) a.active = boot.activeFamilyCode || Object.keys(a.joined)[0] || ''
  saveDir(next)
  if (!account().active) make(initial(), {}, true)
  // Bootstrap also discovers workspaces on a new device; only download opened journals.
  for (const code of Object.keys(account().joined)) {
    if (ctx !== context()) return false
    let s = read(code)
    const me = s?.profiles[dir.identity]
    if (code !== account().active && (!me || (!s.dirty && !me.pending))) continue
    if (!me && code === boot.activeFamilyCode) { accept(boot, code); continue }
    if (!s || !me) {
      const reply = await cloud.call('syncFamily', { familyCode: code })
      if (ctx !== context()) return false
      accept(reply, code)
      continue
    }
    let acknowledged = null
    let reply
    if (s.linked && me.pending) {
      reply = await cloud.call('updateMember', { familyCode: code, member: me })
      acknowledged = me
    }
    if (ctx !== context()) return false
    s = read(code)
    // Reserve an offline workspace before uploading media. A collision receives a different code.
    if (!s.linked) {
      reply = await cloud.call('createFamily', { familyCode: code, creationId: s.creationId,
        member: me, snapshot: { babies: s.snapshot.babies.map(({ id, name, birth, gest, sex, stage, delivery }) =>
          ({ id, name, birth, gest, sex, stage, delivery })) } })
      if (ctx !== context()) return false
      accept(reply, code, null, me)
    }
    const target = reply?.activeFamilyCode || code
    s = read(target)
    let sent = null
    if (s.dirty) sent = { generation: s.generation, snapshot: await cloud.uploadMedia(target, s.snapshot) }
    if (ctx !== context()) return false
    reply = await cloud.call('syncFamily', { familyCode: target, ...(sent ? { snapshot: sent.snapshot } : {}) })
    if (ctx !== context() || reply.openid !== dir.identity) return false
    accept(reply, target, sent, acknowledged)
  }
  connected = true
  delay = 1200
  return true
}
function sync() {
  if (!cloud.available()) return Promise.resolve(false)
  if (running) return running
  clearTimeout(retry)
  running = synchronize().catch(() => {
    connected = false
    delay = Math.min(delay * 2, 60000)
    schedule(delay)
    return false
  }).finally(() => { running = null; notify() })
  return running
}
function schedule(ms = 250) {
  if (!cloud.available()) return
  clearTimeout(retry)
  retry = setTimeout(() => {
    if (running) running.then(() => schedule(ms))
    else sync()
  }, ms)
}
function start() {
  init()
  cloud.init(settings.env)
  schedule(0)
  if (wx.onNetworkStatusChange) wx.onNetworkStatusChange((e) => {
    if (e.isConnected) schedule(0)
    else { connected = false; notify() }
  })
}
async function setEnv(value) {
  const env = String(value || '').trim()
  if (env && !/^[A-Za-z0-9_-]{1,80}$/.test(env)) throw Error('请检查云环境 ID')
  if (env === settings.env) return sync()
  if (running) await running
  const next = clone(settings)
  const target = 'env:' + env
  if (!next.scopes[target]) {
    const hasCloudAccount = dir.identity !== settings.device
    next.scopes[target] = hasCloudAccount ? uid() : scope
    if (!hasCloudAccount) delete next.scopes['env:' + settings.env]
  }
  next.env = env
  wx.setStorageSync(SETTINGS, next)
  settings = next
  connected = false
  openDirectory(false)
  cloud.init(env)
  return sync()
}
module.exports = {
  init, start, load, info, commit, createFamily, previewFamily, joinFamily, switchFamily, updateMember, sync,
  schedule, setEnv, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) }
}

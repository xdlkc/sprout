const storage = require('./storage')
const cloud = require('./cloud')
const ws = require('./workspace')
const { uid, initial, profile } = require('./seed')
const SETTINGS = 'anxinya.family.settings.v1'
let settings,
  dir,
  scope,
  connected = false,
  running,
  retry,
  delay = 1200,
  foreground = true
const cache = new Map(),
  mediaUrls = new Map(),
  aiChecked = new Set(),
  listeners = new Set()
const clone = (v) => JSON.parse(JSON.stringify(v))
const account = () => dir.accounts[dir.identity]
const isWechatOpenid = (id) => Boolean(id && !id.startsWith('tcb_') && !id.startsWith('local-'))
const key = (code) => 'anxinya.family.' + scope + '.' + code
const mediaCacheKey = (code) => 'anxinya.family.media.' + scope + '.' + code
const aiKey = (code) => 'anxinya.family.ai.' + code
const context = () => scope + '/' + dir.identity
const notify = () => listeners.forEach((fn) => fn())
const displayName = (snap) => snap.babies.map((b) => b.name).join('、') || '我的家庭'
const blank = () => ({ babies: [profile({ name: '宝宝' })] })
function readAiFlag(code) {
  if (!code) return undefined
  try {
    const val = wx.getStorageSync(aiKey(code))
    if (typeof val === 'boolean') return val
  } catch (_) {}
  const s = cache.get(code)
  return typeof s?.aiEnabled === 'boolean' ? s.aiEnabled : undefined
}
function writeAiFlag(code, enabled) {
  if (!code || typeof enabled !== 'boolean') return
  try { wx.setStorageSync(aiKey(code), enabled) } catch (_) {}
}
function saveDir(next) {
  wx.setStorageSync(key('directory'), next)
  dir = next
}
function read(code) {
  if (!cache.has(code)) {
    const data = storage.read(key(code))
    if (data) {
      let persistedUrls = {}
      try { persistedUrls = wx.getStorageSync(mediaCacheKey(code)) || {} } catch (_) {}
      const mergedUrls = { ...persistedUrls, ...(data.mediaUrls || {}) }
      mediaUrls.set(code, mergedUrls)
      cache.set(code, { ...data, mediaUrls: mergedUrls })
    }
  }
  return cache.get(code)
}
function write(code, data) {
  const urls = data.mediaUrls || {}
  storage.write(data, key(code))
  mediaUrls.set(code, urls)
  cache.set(code, data)
  try { wx.setStorageSync(mediaCacheKey(code), urls) } catch (_) {}
}
function remember(code, name, select = false, previousCode = '') {
  const next = clone(dir),
    a = next.accounts[next.identity]
  if (previousCode && previousCode !== code) {
    for (const owner of Object.values(next.accounts)) {
      if (!owner.joined[previousCode]) continue
      delete owner.joined[previousCode]
      owner.joined[code] = name
      if (owner.active === previousCode) owner.active = code
    }
  }
  a.joined[code] = name
  if (select || !a.active || a.active === previousCode) a.active = code
  saveDir(next)
}
function make(snapshot, prefs, pristine = false) {
  let code
  do {
    code = ws.generateCode()
  } while (read(code) || account().joined[code])
  const member = { id: dir.identity, ...ws.memberProfile({ prefs }), pending: true, localJoin: true }
  const snap = ws.stamp({}, snapshot)
  write(code, {
    snapshot: snap,
    activeBaby: snapshot.active || snap.babies[0].id,
    profiles: { [dir.identity]: member },
    members: [member],
    creationId: uid(),
    linked: false,
    dirty: true,
    pristine,
    generation: 1
  })
  remember(code, displayName(snap), true)
  return code
}
function openDirectory(migrate) {
  scope = settings.scopes['env:' + settings.env]
  cache.clear()
  mediaUrls.clear()
  aiChecked.clear()
  dir = wx.getStorageSync(key('directory')) || {
    identity: settings.device,
    accounts: { [settings.device]: { active: '', joined: {} } }
  }
  if (!account().active) {
    const legacy = migrate && storage.read()
    if (legacy && (legacy.version !== 1 || !legacy.babies?.some((b) => b.id === legacy.active)))
      throw Error('手记版本无法读取')
    make(legacy || initial(), { large: Boolean(legacy && legacy.large) }, !legacy)
    if (legacy) storage.remove('anxinya.journal.v1')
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
  const code = account().active,
    space = read(code)
  if (!space || !space.profiles[dir.identity]) throw Error('本机家庭手记不完整')
  const local = dir.identity === settings.device && !space.linked
  const memberId = local && space.localMember ? space.localMember : dir.identity
  return { code, space, memberId, local, me: space.profiles[memberId] }
}
function load() {
  const { space, me } = active()
  return { ...space.snapshot, active: space.activeBaby, large: me.prefs.large }
}
function info() {
  const { code, space, me, local } = active()
  return {
    familyCode: code,
    local,
    member: me,
    members: space.members.map((m) => ({
      id: m.id,
      role: m.role,
      nickname: m.nickname,
      self: m.id === me.id
    })),
    families: Object.entries(account().joined).map(([familyCode, familyName]) => ({
      familyCode,
      familyName: cache.get(familyCode)?.profiles[dir.identity]
        ? displayName(cache.get(familyCode).snapshot)
        : familyName
    })),
    connected: connected && space.linked,
    joinLocked: Boolean(space.joinLocked),
    aiEnabled: isAiEnabled(code),
    wechatAuth: !local && isWechatOpenid(dir.identity),
    env: settings.env === cloud.defaultEnv() ? '' : settings.env,
    archives: Object.keys(settings.scopes).filter((key) => key !== 'env:' && key.slice(4) !== cloud.defaultEnv()).map((key) => key.slice(4))
  }
}
function commit(before, after) {
  const { code, space, me } = active()
  const snapshot = ws.stamp(before, after, me.nickname)
  write(code, {
    ...space,
    snapshot,
    files: referencedFiles(snapshot, space.files),
    mediaUrls: referencedFiles(snapshot, space.mediaUrls),
    activeBaby: after.active,
    dirty: true,
    pristine: false,
    generation: space.generation + 1
  })
  schedule()
}
function updateMember(input) {
  const { code, space, me, memberId } = active()
  const member = { ...me, ...ws.memberProfile(input, me), pending: true }
  write(code, {
    ...space,
    pristine: false,
    profiles: { ...space.profiles, [memberId]: member },
    members: space.members.map((m) => (m.id === me.id ? member : m))
  })
  schedule()
}
function selectLocalMember(id) {
  const { code, space, local } = active()
  if (!local || !space.profiles[id]) throw Error('本机成员不可用')
  write(code, { ...space, localMember: id })
}
function addLocalMember(input) {
  const { code, space, local } = active()
  if (!local) throw Error('请使用微信转发邀请家人')
  const id = 'guest-' + uid(),
    member = { id, ...ws.memberProfile(input), pending: true }
  write(code, {
    ...space,
    localMember: id,
    pristine: false,
    profiles: { ...space.profiles, [id]: member },
    members: space.members.concat(member)
  })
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
function markOffline() {
  connected = false
  schedule(delay)
}
async function previewFamily(input) {
  const code = validate(input),
    s = read(code)
  if (s && (!s.linked || account().joined[code]))
    return {
      familyCode: code,
      familyName: displayName(s.snapshot),
      memberCount: s.members.length
    }
  try {
    return await cloud.call('previewFamily', { familyCode: code })
  } catch (e) {
    if (e.reason) throw e
    throw Error('连接云端后可验证这个家庭码')
  }
}
function accept(reply, localCode, sent, acknowledged) {
  const code = validate(reply.activeFamilyCode),
    id = dir.identity
  const space = read(localCode) || {}
  const mine = (space.profiles || {})[id]
  if (reply.openid !== id) throw Error('微信身份已切换')
  const pending = mine && mine.pending && (!acknowledged || !samePrefs(mine, acknowledged))
  const member = pending
    ? { ...mine, id: reply.member.id, localJoin: false }
    : { ...reply.member, pending: false }
  let local = mine ? space.snapshot : null
  if (sent && !sent.incomplete && space.generation === sent.generation) local = null
  // Upload paths in unchanged rows have the same version as their local file. Prefer the cloud copy.
  if (sent && local) local = withUploadedPaths(local, sent.files)
  const snapshot = local ? ws.mergeFamily(reply.snapshot, local) : reply.snapshot
  const expiresAt = reply.mediaUrlsExpireAt || Date.now() + 50 * 60 * 1000
  const urls = { ...space.mediaUrls }
  for (const [path, url] of Object.entries(reply.mediaUrls || {})) {
    if (url) urls[path] = { url, expiresAt }
  }
  const keptMediaUrls = referencedFiles(snapshot, urls)
  mediaUrls.set(code, keptMediaUrls)
  const aiEnabled = typeof reply.aiEnabled === 'boolean'
    ? reply.aiEnabled
    : readAiFlag(code) ?? readAiFlag(localCode)
  if (typeof aiEnabled === 'boolean') writeAiFlag(code, aiEnabled)
  aiChecked.add(code)
  const joinLocked = space.joinLockedPending
    ? Boolean(space.joinLocked)
    : typeof reply.joinLocked === 'boolean'
      ? reply.joinLocked
      : Boolean(space.joinLocked)
  const cloudEnv = cloud.defaultEnv()
  write(code, {
    files: referencedFiles(snapshot, { ...space.files, ...sent?.files }),
    mediaUrls: keptMediaUrls,
    ...(typeof aiEnabled === 'boolean' ? { aiEnabled } : {}),
    joinLocked,
    joinLockedPending: Boolean(space.joinLockedPending),
    ...(cloudEnv ? { cloudEnv } : {}),
    snapshot,
    generation: space.generation || 1,
    linked: true,
    pristine: false,
    dirty: Boolean(space.dirty && (!sent || sent.incomplete || sent.generation !== space.generation)),
    activeBaby: snapshot.babies.some((b) => b.id === space.activeBaby)
      ? space.activeBaby
      : snapshot.babies[0].id,
    creationId: space.creationId || '',
    profiles: { ...space.profiles, [id]: member },
    members: reply.members
      .map((m) => (m.id === member.id ? member : m))
      .concat(
        Object.entries(space.profiles || {})
          .filter(([owner, m]) => owner !== id && dir.accounts[owner]?.joined[localCode] && m.localJoin)
          .map(([, m]) => m)
      )
  })
  remember(code, displayName(snapshot), false, localCode)
  if (localCode !== code) {
    cache.delete(localCode)
    mediaUrls.delete(localCode)
    storage.remove(key(localCode))
    try { wx.removeStorageSync(mediaCacheKey(localCode)) } catch (_) {}
    try { wx.removeStorageSync(aiKey(localCode)) } catch (_) {}
  }
}
function samePrefs(a, b) {
  return (
    a.nickname === b.nickname && a.role === b.role && JSON.stringify(a.prefs) === JSON.stringify(b.prefs)
  )
}
function visitMedia(snapshot, visit) {
  for (const b of snapshot.babies) {
    for (const r of b.records) {
      if (r.photo) visit(r, 'photo')
      if (r.audio) visit(r, 'audio')
      if (Array.isArray(r.photos)) r.photos.forEach((_, i) => visit(r.photos, i))
    }
    for (const day of Object.values(b.days))
      for (const m of day.meals) if (m.photo) visit(m, 'photo')
  }
}
function referencedFiles(snapshot, files) {
  const kept = {}
  if (files && Object.keys(files).length) visitMedia(snapshot, (row, field) => {
    const id = row[field]
    if (files[id]) kept[id] = files[id]
  })
  return kept
}
function withUploadedPaths(local, files) {
  const ids = new Map(Object.entries(files).map(([id, path]) => [path, id]))
  if (!ids.size) return local
  const next = clone(local)
  visitMedia(next, (row, field) => {
    if (ids.has(row[field])) row[field] = ids.get(row[field])
  })
  return next
}
async function joinFamily(input, inputMember) {
  const code = validate(input),
    s = read(code),
    id = dir.identity,
    ctx = context()
  if (s && !s.linked) {
    const memberId = id === settings.device && s.localMember ? s.localMember : id
    const member = {
      id: memberId,
      ...ws.memberProfile(inputMember, s.profiles[memberId]),
      pending: true,
      localJoin: true
    }
    write(code, {
      ...s,
      profiles: { ...s.profiles, [memberId]: member },
      members: [...s.members.filter((m) => m.id !== member.id), member],
      pristine: false
    })
    remember(code, displayName(s.snapshot), true)
  } else {
    if (running) await running
    if (scope !== ctx.split('/')[0]) throw Error('云环境已切换，请重试')
    const scopeAtJoin = scope
    try {
      const reply = await cloud.call('joinFamily',
        { familyCode: code, member: inputMember }, isWechatOpenid(id) ? id : undefined)
      if (scope !== scopeAtJoin) throw Error('云环境已切换，请重试')
      identify(reply.openid)
      accept(reply, code, null, read(code)?.profiles[dir.identity])
      remember(code, displayName(reply.snapshot), true)
      connected = true
    } catch (e) {
      if (scope !== scopeAtJoin || e.reason || !account().joined[code] || !read(code)?.profiles[dir.identity]) throw e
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
    const ctx = context(),
      reply = await cloud.call('syncFamily', { familyCode: code }, dir.identity)
    if (ctx !== context() || reply.openid !== dir.identity) throw Error('微信身份已切换')
    accept(reply, code)
  }
  remember(code, account().joined[code], true)
  notify()
  schedule()
}
function identify(openid) {
  if (!openid) throw Error('微信身份不可用')
  const old = dir.identity
  if (old === openid) return
  const next = clone(dir)
  if (!next.accounts[openid]) next.accounts[openid] = { active: '', joined: {} }
  const device = old === settings.device
  const upgrade = old.startsWith('tcb_') && isWechatOpenid(openid)
  if (device || upgrade) {
    const previous = next.accounts[old], target = next.accounts[openid]
    for (const [code, name] of Object.entries(previous.joined)) {
      const s = read(code)
      const profile = s?.profiles[old]
      if (device && (!profile || s.linked)) continue
      if (profile) {
        const member = device && s.localMember ? s.profiles[s.localMember] : profile
        // Keep the original profile until the directory commit succeeds so migration can retry.
        write(code, { ...s, profiles: { ...s.profiles, [openid]: member } })
      }
      target.joined[code] = name
      if (previous.active === code) target.active = code
    }
    delete next.accounts[old]
  }
  next.identity = openid
  saveDir(next)
}
async function synchronize() {
  init()
  const currentScope = scope, currentWx = typeof wx !== 'undefined' ? wx : null
  const boot = await cloud.call('bootstrap', { preferredFamilyCode: account().active })
  if (scope !== currentScope || (currentWx && wx !== currentWx)) return false
  identify(boot.openid)
  const memberCall = (action, data) => cloud.call(action, data, boot.openid)
  const ctx = context(),
    currentEnv = cloud.defaultEnv(),
    remote = new Set(boot.families.map((f) => f.familyCode))
  const next = clone(dir),
    a = next.accounts[next.identity]
  for (const code of Object.keys(a.joined)) {
    if (remote.has(code)) continue
    const s = read(code)
    const migratingEnv = Boolean(
      s?.linked &&
      currentEnv &&
      (s.cloudEnv ? s.cloudEnv !== currentEnv : currentEnv === 'sprout-selfhost')
    )
    if (migratingEnv) {
      write(code, {
        ...s,
        linked: false,
        dirty: true,
        cloudEnv: currentEnv,
        creationId: s.creationId || uid()
      })
      continue
    }
    const keepLocal = s && (s.linked ? s.profiles[dir.identity]?.localJoin : !s.pristine || !remote.size)
    if (!keepLocal) delete a.joined[code]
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
    if (code === boot.activeFamilyCode && (!me || (s.linked && !s.dirty && !me.pending))) {
      accept(boot, code)
      continue
    }
    if (!s || !me) {
      const reply = await memberCall('syncFamily', { familyCode: code })
      if (ctx !== context()) return false
      accept(reply, code)
      continue
    }
    let acknowledged = null
    let reply
    if (s.linked && me.pending) {
      reply = await memberCall(me.localJoin ? 'joinFamily' : 'updateMember', {
        familyCode: code,
        member: me
      })
      acknowledged = me
    }
    if (ctx !== context()) return false
    s = read(code)
    // Reserve an offline workspace before uploading media. A collision receives a different code.
    if (!s.linked) {
      const pendingJoinLock = Boolean(s.joinLockedPending)
      reply = await memberCall('createFamily', {
        familyCode: code,
        creationId: s.creationId,
        member: me,
        ...(s.joinLocked ? { joinLocked: true } : {}),
        snapshot: {
          babies: s.snapshot.babies.map(({ id, name, birth, gest, sex, stage, delivery }) => ({
            id,
            name,
            birth,
            gest,
            sex,
            stage,
            delivery
          }))
        }
      })
      if (ctx !== context()) return false
      if (pendingJoinLock) {
        const beforeAccept = read(code)
        if (beforeAccept) write(code, { ...beforeAccept, joinLockedPending: false })
      }
      accept(reply, code, null, me)
    }
    const target = reply?.activeFamilyCode || code
    s = read(target)
    if (s.linked && s.joinLockedPending) {
      const desiredLock = Boolean(s.joinLocked)
      reply = await memberCall('setJoinLock', { familyCode: target, joinLocked: desiredLock })
      if (ctx !== context()) return false
      const latest = read(target)
      if (latest && Boolean(latest.joinLocked) === desiredLock) {
        write(target, { ...latest, joinLockedPending: false })
      }
      accept(reply, target)
      s = read(target)
    }
    let sent = null
    if (s.dirty) {
      sent = { generation: s.generation, ...(await cloud.uploadMedia(target, s.snapshot, boot.openid, s.files)) }
    }
    if (ctx !== context()) return false
    reply = await memberCall('syncFamily', {
      familyCode: target,
      ...(sent ? { snapshot: sent.snapshot } : {})
    })
    if (ctx !== context()) return false
    accept(reply, target, sent, acknowledged)
  }
  connected = true
  delay = 1200
  return true
}
function sync(options = {}) {
  if (!cloud.available()) {
    init()
    cloud.init(settings.env)
  }
  if (!cloud.available()) return Promise.resolve(false)
  if (running) return options?.force ? running.then(() => sync()) : running
  clearTimeout(retry)
  retry = null
  running = synchronize()
    .then((ok) => {
      // Pull edits from other devices while this app is in the foreground.
      if (ok && !retry) schedule(30000)
      return ok
    })
    .catch(() => {
      connected = false
      delay = Math.min(delay * 2, 60000)
      schedule(delay)
      return false
    })
    .finally(() => {
      running = null
      notify()
    })
  return running
}
function schedule(ms = 250) {
  if (!foreground || !cloud.available() || settings?.env && settings.env !== cloud.activeEnv()) return
  clearTimeout(retry)
  retry = setTimeout(() => {
    retry = null
    if (running) running.then(() => schedule(ms))
    else sync()
  }, ms)
}
function start() {
  init()
  cloud.init(settings.env)
  schedule(0)
  if (wx.onNetworkStatusChange)
    wx.onNetworkStatusChange((e) => {
      if (e.isConnected) schedule(0)
      else {
        connected = false
        notify()
      }
    })
}
async function setEnv(value) {
  const raw = String(value || '').trim()
  if (raw && !/^[A-Za-z0-9_-]{1,80}$/.test(raw)) throw Error('请检查云环境 ID')
  const env = raw === cloud.defaultEnv() ? '' : raw
  if (env && !settings.scopes['env:' + env]) throw Error('仅可打开已有的本机旧手记')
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
function setForeground(value) {
  foreground = value
  clearTimeout(retry)
  retry = null
  if (value && dir && account().active) schedule(0)
}
function currentCode() {
  try {
    return active().code || ''
  } catch (_) {
    return ''
  }
}
function hasAiStatus(targetCode) {
  const c = targetCode ? validate(targetCode) : currentCode()
  return Boolean(c && (aiChecked.has(c) || typeof readAiFlag(c) === 'boolean'))
}
function isLinked(targetCode) {
  const c = targetCode ? validate(targetCode) : currentCode()
  return Boolean(c && read(c)?.linked)
}
function isAiEnabled(targetCode) {
  const c = targetCode ? validate(targetCode) : currentCode()
  if (!c) return false
  return readAiFlag(c) !== false
}
async function setJoinLock(locked) {
  const { code, space } = active(),
    nextLocked = Boolean(locked),
    id = dir.identity,
    ctx = context()
  if (!space.linked || !cloud.available()) {
    write(code, { ...space, joinLocked: nextLocked, joinLockedPending: true, pristine: false })
    notify()
    schedule()
    return nextLocked
  }
  if (running) await running
  if (scope !== ctx.split('/')[0]) throw Error('云环境已切换，请重试')
  const current = read(code)
  if (!current?.linked) {
    write(code, { ...current, joinLocked: nextLocked, joinLockedPending: true, pristine: false })
    notify()
    schedule()
    return nextLocked
  }
  const reply = await cloud.call(
    'setJoinLock',
    { familyCode: code, joinLocked: nextLocked },
    isWechatOpenid(id) ? id : undefined
  )
  if (scope !== ctx.split('/')[0]) throw Error('云环境已切换，请重试')
  identify(reply.openid)
  const beforeAccept = read(code)
  if (beforeAccept) write(code, { ...beforeAccept, joinLockedPending: false })
  accept(reply, code)
  connected = true
  notify()
  return Boolean(reply.joinLocked)
}

function setAiEnabled(enabled, targetCode) {
  const c = targetCode ? validate(targetCode) : currentCode()
  if (!c) return
  const val = Boolean(enabled)
  writeAiFlag(c, val)
  const s = read(c)
  if (s && s.aiEnabled !== val) cache.set(c, { ...s, aiEnabled: val })
  notify()
}
function existingUserDataFile(cloudPath) {
  try {
    const name = String(cloudPath || '').split('/').pop()
    if (!name || !/^anxinya-[a-z0-9-]+\.[a-z0-9]+$/i.test(name)) return ''
    if (typeof wx === 'undefined' || !wx.env?.USER_DATA_PATH) return ''
    const fs = wx.getFileSystemManager?.()
    if (!fs || typeof fs.accessSync !== 'function') return ''
    const candidate = wx.env.USER_DATA_PATH + '/' + name
    fs.accessSync(candidate)
    return candidate
  } catch (_) {
    return ''
  }
}
function mediaSource(path) {
  if (!path || !path.startsWith('cloud://')) return path || ''
  const { code, space } = active()
  const signed = mediaUrls.get(code)?.[path]
  return (
    space.files?.[path] ||
    (signed && signed.expiresAt > Date.now() ? signed.url : '') ||
    existingUserDataFile(path) ||
    path
  )
}
function rawMediaPath(value) {
  if (!value || typeof value !== 'string' || value.startsWith('cloud://')) return value || ''
  try {
    const { code } = active()
    const entries = Object.entries(mediaUrls.get(code) || {})
    const found = entries.find(([, entry]) => entry?.url === value)
    return found ? found[0] : value
  } catch (_) {
    return value
  }
}
function needsMediaSync() {
  try {
    const { code, space } = active()
    if (!code || !space?.snapshot) return false
    const now = Date.now()
    const signedMap = mediaUrls.get(code) || {}
    let missing = false
    visitMedia(space.snapshot, (row, field) => {
      const val = row[field]
      if (typeof val !== 'string' || !val.startsWith('cloud://')) return
      if (val.split('/')[4] !== code) return
      if (space.files?.[val]) return
      const entry = signedMap[val]
      if (!entry?.url || !(entry.expiresAt > now)) missing = true
    })
    return missing
  } catch (_) {
    return false
  }
}
module.exports = {
  init,
  start,
  load,
  info,
  code: currentCode,
  isLinked,
  hasAiStatus,
  isAiEnabled,
  setAiEnabled,
  setJoinLock,
  wechatSubject() {
    init()
    return isWechatOpenid(dir.identity) ? dir.identity : ''
  },
  commit,
  addLocalMember,
  selectLocalMember,
  createFamily,
  previewFamily,
  joinFamily,
  switchFamily,
  updateMember,
  sync,
  schedule,
  setEnv,
  setForeground,
  mediaSource,
  rawMediaPath,
  needsMediaSync,
  visitMedia,
  subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  }
}

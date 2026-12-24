const storage = require('./storage')
const cloud = require('./cloud')
const ws = require('./workspace')
const ledger = require('./care-state')
const { uid, initial, profile } = require('./seed')
const SETTINGS = 'anxinya.family.settings.v1'
let settings,
  dir,
  scope,
  connected = false,
  syncState = 'pending',
  lastSyncedAt = 0,
  lastError = null,
  networkOffline = false,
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
function isOnboardingSpace(s) {
  return Boolean(
    s &&
      s.pristine &&
      !s.linked &&
      s.snapshot?.babies?.length === 1 &&
      s.snapshot.babies[0].onboarding &&
      !s.snapshot.babies[0].records?.length &&
      !s.snapshot.babies[0].items?.length
  )
}
function dropOnboardingSpace(replaceCode) {
  if (!replaceCode) return
  cache.delete(replaceCode)
  mediaUrls.delete(replaceCode)
  storage.remove(key(replaceCode))
  try { wx.removeStorageSync(mediaCacheKey(replaceCode)) } catch (_) {}
  try { wx.removeStorageSync(aiKey(replaceCode)) } catch (_) {}
}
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
  if (syncState === 'synced' && (data.dirty || data.joinLockedPending || data.profiles?.[dir?.identity]?.pending)) syncState = 'pending'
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
  connected = false
  lastError = null
  lastSyncedAt = 0
  networkOffline = false
  syncState = settings.env || cloud.available() ? 'pending' : 'unconfigured'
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
function normalizeViewMode(member) {
  return ws.viewModes.includes(member?.prefs?.viewMode)
    ? member.prefs.viewMode
    : ws.elder(member?.role) ? 'viewer' : 'caregiver'
}
function withNormalizedMember(member) {
  if (!member) return member
  const viewMode = normalizeViewMode(member)
  if (member.prefs?.viewMode === viewMode) return member
  return { ...member, prefs: { ...member.prefs, viewMode } }
}
function active() {
  init()
  const code = account().active,
    space = read(code)
  if (!space || !space.profiles[dir.identity]) throw Error('本机家庭手记不完整')
  const local = dir.identity === settings.device && !space.linked
  const memberId = local && space.localMember ? space.localMember : dir.identity
  return { code, space, memberId, local, me: withNormalizedMember(space.profiles[memberId]) }
}
function hasCareReceipt(id) {
  const {space,me} = active()
  return space.care?.rows.some(r => r.owner === me.id && r.id === id)
}
function careState() {
  const { space, me } = active()
  return ledger.read(space, me.id)
}
function changeCare(changes, mutate) {
  const { code, space, me } = active()
  if (space.linked && !isWechatOpenid(dir.identity)) throw Error('请先通过微信确认本人身份')
  const care = ledger.change(space, me.id, changes)
  const next = clone(space.snapshot)
  if (mutate) mutate(next)
  const snapshot = mutate ? ws.stamp(space.snapshot, next, me.nickname) : space.snapshot
  const dirty = Boolean(space.dirty || mutate || changes.edits?.length)
  write(code, { ...space, care, snapshot, dirty, pristine: false, generation: space.generation + 1 })
  if (dirty) schedule()
}
function load() {
  const { space, me } = active()
  return { ...space.snapshot, active: ledger.read(space, me.id).id, large: me.prefs.large, viewMode: normalizeViewMode(me) }
}
// Only fixed messages and codes leave this boundary; transport errors can contain credentials.
function classifySyncError(err) {
  const codes = [err?.reason, err?.code].map((v) => String(v || '').toUpperCase())
  const statuses = [err?.statusCode, err?.status, err?.code].map(Number)
  const message = typeof err === 'string' ? err : String(err?.errMsg || '') + ' ' + String(err?.message || '')
  const has = (...values) => codes.some((v) => values.includes(v))
  let category = 'unknown', code = 'SYNC_ERROR', text = '同步暂未完成，请稍后重试'
  if ((!settings.env && !cloud.available()) || has('UNCONFIGURED')) {
    category = 'unconfigured'; code = 'UNCONFIGURED'; text = '当前未配置云服务，已保存在本机'
  } else if (statuses.includes(401) || has('UNAUTHORIZED', 'AUTH_401', 'IDENTITY_CHANGED') || /401|请先完成微信登录|微信登录暂不可用|微信身份已切换|微信身份不可用|unauthorized|token expired|invalid jwt/i.test(message)) {
    category = 'auth'; code = has('IDENTITY_CHANGED') || /微信身份已切换/.test(message) ? 'IDENTITY_CHANGED' : 'AUTH_401'; text = '微信登录状态已失效，请重新登录后重试'
  } else if (statuses.includes(403) || has('FORBIDDEN', 'FAMILY_FORBIDDEN', 'JOIN_LOCKED') || /403|forbidden|FAMILY_FORBIDDEN|请先确认加入该家庭|成员锁定|无权限/i.test(message)) {
    category = 'forbidden'; code = 'FORBIDDEN'; text = '暂无该家庭的同步权限，请确认家庭成员身份后重试'
  } else if (has('INVALID_MEDIA') || /INVALID_MEDIA|媒体文件|无本机媒体文件|照片路径无效|文件系统不可用/i.test(message)) {
    category = 'media'; code = 'INVALID_MEDIA'; text = '部分媒体文件暂不可用，请检查本机照片或录音后重试'
  } else if (statuses.includes(429) || statuses.includes(413) || has('RATE_LIMITED', 'QUOTA_EXCEEDED') || /429|quota|rate.?limit|配额|上限|空间不足|频繁/i.test(message)) {
    category = 'quota'; code = 'QUOTA_EXCEEDED'; text = '云服务配额不足或操作过于频繁，请稍后重试'
  } else if (Number(err?.errCode) === -601034 || has('FUNCTION_NOT_FOUND') || statuses.some((v) => v >= 500) || /request:fail|network|offline|timeout|超时|连接失败|ECONNREFUSED|ENOTFOUND|云服务暂未连接|云端同步繁忙|打开调试|502|503|504|FUNCTION_NOT_FOUND/i.test(message)) {
    category = 'network'; code = /timeout|超时/i.test(message) ? 'TIMEOUT' : 'NETWORK_ERROR'; text = '云端暂时无法连接，已保存在本机，请检查网络后重试'
  }
  return { category, message: text, code, at: Date.now() }
}
function pendingStatus(space) {
  if (!space || isOnboardingSpace(space)) return { pendingDirty: false, pendingMediaCount: 0 }
  const files = new Set()
  visitMedia(space.snapshot, (row, field) => {
    const path = row[field]
    if (typeof path !== 'string' || !path.trim() || path.startsWith('/assets/')) return
    if (!path.startsWith('cloud://') || (space.files?.[path] && path.split('/')[2] !== cloud.defaultEnv())) files.add(space.files?.[path] || path)
  })
  const actor = space.profiles?.[dir.identity]?.id
  for (const op of ledger.outgoing(space,actor)) {
    if (op.photo && !op.photo.startsWith('cloud://')) files.add(op.photo)
  }
  return {
    pendingDirty: Boolean(space.dirty || space.joinLockedPending || space.profiles[dir.identity]?.pending || (dir.identity === settings.device && space.localMember && space.profiles[space.localMember]?.pending)),
    pendingMediaCount: files.size
  }
}
function syncStatus(space) {
  const pending = pendingStatus(space)
  const unconfigured = !settings.env && !cloud.available()
  const state = unconfigured ? 'unconfigured'
    : running != null ? 'syncing'
    : networkOffline ? 'offline'
    : syncState === 'error' && lastError ? 'error'
    : pending.pendingDirty || pending.pendingMediaCount > 0 ? 'pending'
    : syncState === 'synced' || (connected && space.linked) ? 'synced' : 'pending'
  return { state, lastSyncedAt, ...pending, lastError: unconfigured ? null : lastError && { ...lastError } }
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
    syncStatus: syncStatus(space),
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
    activeBaby: after.babies.some(b => b.id === after.active) ? after.active : space.activeBaby,
    ...(space.care ? { care: ledger.change(space, me.id, { target: after.active }) } : {}),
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
  networkOffline = true
  syncState = 'offline'
  notify()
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
  if (sent && !sent.incomplete && !reply.careConflict && space.generation === sent.generation) local = null
  // Upload paths in unchanged rows have the same version as their local file. Prefer the cloud copy.
  if (sent && local) local = withUploadedPaths(local, sent.files)
  const snapshot = local ? ws.mergeFamily(reply.snapshot, local) : reply.snapshot
  if (reply.careConflict) {
    const conflicts = reply.care?.find(r => r.id === reply.careConflict)
    if (conflicts?.kind === 'pregnancy') {
      const child = 'born-' + conflicts.id
      const remote = reply.snapshot.babies.find(b => b.id === child)
      if (!remote) snapshot.babies = snapshot.babies.filter(b => b.id !== child)
      else snapshot.babies = snapshot.babies.map(b => b.id === child ? { ...b, name:remote.name, birth:remote.birth,
        birthGrams:remote.birthGrams, birthTime:remote.birthTime, sex:remote.sex, gest:remote.gest, delivery:remote.delivery } : b)
    }
  }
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
    ...ledger.receive(space, reply, sent, mine?.id),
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
    dirty: Boolean(space.dirty && (!sent || sent.incomplete || reply.careConflict || sent.generation !== space.generation)),
    activeBaby: snapshot.babies.some((b) => b.id === space.activeBaby)
      ? space.activeBaby
      : snapshot.babies[0]?.id || '',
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
  for (const b of [...snapshot.babies, ...(snapshot.resources || [])]) {
    for (const r of b.records) {
      if (r.photo) visit(r, 'photo')
      if (r.audio) visit(r, 'audio')
      if (Array.isArray(r.photos)) r.photos.forEach((_, i) => visit(r.photos, i))
    }
    for (const day of Object.values(b.days))
      for (const m of day.meals) if (m.photo) visit(m, 'photo')
    for (const c of Object.values(b.comments || {})) if (c?.audio) visit(c, 'audio')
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
    ctx = context(),
    prevCode = account().active,
    prevSpace = prevCode && prevCode !== code ? read(prevCode) : null,
    replaceCode = prevSpace && isOnboardingSpace(prevSpace) ? prevCode : ''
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
    remember(code, displayName(s.snapshot), true, replaceCode)
    dropOnboardingSpace(replaceCode)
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
      remember(code, displayName(reply.snapshot), true, replaceCode)
      dropOnboardingSpace(replaceCode)
      connected = true
    } catch (e) {
      if (scope !== scopeAtJoin || e.reason || !account().joined[code] || !read(code)?.profiles[dir.identity]) throw e
      remember(code, account().joined[code], true, replaceCode)
      dropOnboardingSpace(replaceCode)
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
    if (!keepLocal) {
      delete a.joined[code]
      if (isOnboardingSpace(s)) dropOnboardingSpace(code)
    }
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
    if (code !== account().active && (!me || (!s.dirty && !me.pending && !s.joinLockedPending))) continue
    if (code === boot.activeFamilyCode && (!me || (s.linked && !s.dirty && !me.pending && !s.joinLockedPending))) {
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
    if (!s.linked && isOnboardingSpace(s)) continue
    // Reserve an offline workspace before uploading media. A collision receives a different code.
    if (!s.linked) {
      if (s.care?.rows?.length && !isWechatOpenid(boot.openid)) throw Error('请通过微信确认本人再同步档案')
      const pendingJoinLock = Boolean(s.joinLockedPending)
      reply = await memberCall('createFamily', {
        familyCode: code,
        creationId: s.creationId,
        ...(s.care ? { careOps: ledger.outgoing(s, me.id).filter(r => r.kind === 'pregnancy') } : {}),
        member: me,
        ...(s.joinLocked ? { joinLocked: true } : {}),
        snapshot: {
          ...(s.snapshot.resources?.length ? { resources: s.snapshot.resources.map(({ id, name }) => ({ id, name, resource: true })) } : {}),
          babies: s.snapshot.babies.map(({ id, name, birth, gest, sex, stage, delivery, pregnancyId }) => ({
            id,
            ...(pregnancyId ? { pregnancyId } : {}),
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
      sent = { generation: s.generation, careOps: ledger.outgoing(s, s.profiles[dir.identity].id), ...(await cloud.uploadMedia(target, s.snapshot, boot.openid, s.files)) }
    }
    if (ctx !== context()) return false
    reply = await memberCall('syncFamily', {
      familyCode: target,
      ...(sent ? { snapshot: sent.snapshot, ...(sent.careOps.length ? { careOps: sent.careOps } : {}) } : {})
    })
    if (ctx !== context()) return false
    if (sent?.careOps.length && !Array.isArray(reply.care)) throw Error('云端尚未支持孕期同步')
    accept(reply, target, sent, acknowledged)
  }
  return true
}
function sync(options = {}) {
  init()
  if (!cloud.available()) cloud.init(settings.env)
  if (!cloud.available()) {
    syncState = settings.env ? 'offline' : 'unconfigured'
    connected = false
    lastError = null
    notify()
    return Promise.resolve(false)
  }
  if (running) return options?.force ? running.then(() => sync()) : running
  clearTimeout(retry)
  retry = null
  syncState = 'syncing'
  networkOffline = false
  // Assign the promise before notifying, so subscribers observe the in-flight state.
  running = Promise.resolve().then(() => synchronize())
    .then((ok) => {
      if (ok) {
        connected = true
        delay = 1200
        lastSyncedAt = Date.now()
        lastError = null
        networkOffline = false
        const pending = pendingStatus(active().space)
        syncState = pending.pendingDirty || pending.pendingMediaCount > 0 ? 'pending' : 'synced'
        if (!retry) schedule(30000)
      } else syncState = 'pending'
      return ok
    })
    .catch((err) => {
      connected = false
      lastError = classifySyncError(err)
      syncState = 'error'
      delay = Math.min(delay * 2, 60000)
      schedule(delay)
      return false
    })
    .finally(() => {
      running = null
      notify()
    })
  notify()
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
      if (e.isConnected) {
        networkOffline = false
        if (syncState === 'offline') syncState = 'pending'
        notify()
        schedule(0)
      } else {
        connected = false
        networkOffline = true
        syncState = 'offline'
        notify()
      }
    })
}
async function setEnv(value) {
  init()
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
  notify()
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
function mediaSource(path, { failed } = {}) {
  if (!path || !path.startsWith('cloud://')) return path || ''
  const { code, space } = active()
  const signed = mediaUrls.get(code)?.[path]
  const local = space.files?.[path]
  if (local && !failed?.has(local)) return local
  if (signed && signed.expiresAt > Date.now() && !failed?.has(signed.url)) return signed.url
  const cached = existingUserDataFile(path)
  return (cached && !failed?.has(cached)) ? cached : path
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
  careState, hasCareReceipt,
  changeCare,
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

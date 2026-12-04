const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const { familyCode, generateCode, memberProfile, merge, mergeFamily } = require('./workspace')
const { resolveJdProduct } = require('./jd')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database({ throwOnNotFound: false })
const FAMILIES = 'anxinya_families',
  MEMBERS = 'anxinya_members'
let collectionsReady

function deny(code, message) {
  const error = Error(message)
  error.reason = code
  throw error
}
async function createCollections() {
  for (const name of [FAMILIES, MEMBERS]) {
    try {
      await db.createCollection(name)
    } catch (e) {
      if (
        !/already exists?|ResourceExist|collection .* exists|已存在/i.test(
          [e.code, e.errCode, e.errMsg, e.message].join(' ')
        )
      )
        throw e
    }
  }
}
async function getDoc(ref) {
  try {
    const { data } = await ref.get()
    // Client-created documents cannot confer membership or become a workspace.
    return data && !data._openid ? data : null
  } catch (e) {
    if (
      /document .*does not exist|document[_ .-]?not[_ .-]?(exist|found)/i.test(
        e.errMsg || e.message || String(e)
      )
    )
      return null
    throw e
  }
}
const hash = (...parts) =>
  crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32)
const memberKey = (code, openid) => hash('member', code, openid)
const familyRef = (ctx, code) => ctx.collection(FAMILIES).doc(code)
const memberRef = (ctx, code, openid) => ctx.collection(MEMBERS).doc(memberKey(code, openid))
async function membership(ctx, code, openid) {
  const m = await getDoc(memberRef(ctx, code, openid))
  if (!m || m.openid !== openid || m.familyCode !== code) deny('FORBIDDEN', '请先确认加入该家庭')
  return m
}
async function family(ctx, code) {
  const f = await getDoc(familyRef(ctx, code))
  if (!f) deny('NOT_FOUND', '未找到这个家庭码')
  return f
}
async function members(where) {
  const result = []
  for (let skip = 0; ; skip += 100) {
    const { data } = await db
      .collection(MEMBERS)
      .where(where)
      .orderBy('_id', 'asc')
      .skip(skip)
      .limit(100)
      .get()
    result.push(...data.filter((m) => !m._openid && m._id === memberKey(m.familyCode, m.openid)))
    if (data.length < 100) return result
  }
}
async function metadata(code) {
  const { data } = await db
    .collection(FAMILIES)
    .where({ _id: code })
    .field({ _openid: true, familyName: true, babyNames: true, joinLocked: true })
    .limit(1)
    .get()
  if (!data[0] || data[0]._openid) deny('NOT_FOUND', '未找到这个家庭码')
  return { ...summary(code, data[0]), joinLocked: Boolean(data[0].joinLocked) }
}
function summary(code, f) {
  return { familyCode: code, familyName: f.familyName, babyNames: f.babyNames }
}
function names(snapshot) {
  const babyNames = snapshot.babies.map((b) => String(b.name || '宝宝').slice(0, 16))
  return { babyNames, familyName: babyNames.join('、') || '我的家庭' }
}
function publicMember(m) {
  return { id: memberKey(m.familyCode, m.openid), role: m.role, nickname: m.nickname }
}
function familyFiles(code, snapshot) {
  const ids = new Set()
  function add(value, gallery = false) {
    if (!value || /^\/assets\/[\w-]+\.\w+$/.test(value)) return
    const path = String(value).split('/')
    if (
      path.length !== 6 ||
      path[0] !== 'cloud:' ||
      path[1] ||
      !path[2] ||
      (gallery && !/^[a-z0-9_-]+$/i.test(path[2])) ||
      path[3] !== 'anxinya' ||
      path[4] !== code ||
      !/^anxinya-[a-z0-9-]+\.[a-z0-9]+$/i.test(path[5])
    )
      deny('INVALID_MEDIA', '媒体文件不属于当前家庭')
    ids.add(value)
  }
  for (const b of snapshot.babies) {
    for (const r of b.records) {
      add(r.photo)
      add(r.audio)
      if (r.photos != null) {
        if (!Array.isArray(r.photos) || r.photos.length > 9) deny('INVALID_MEDIA', '每次最多添加 9 张照片')
        for (const path of r.photos) {
          if (typeof path !== 'string' || !path) deny('INVALID_MEDIA', '照片路径无效')
          add(path, true)
        }
      }
    }
    for (const day of Object.values(b.days)) for (const m of day.meals) add(m.photo)
    for (const c of Object.values(b.comments || {})) {
      if (c?.audio == null) continue
      if (typeof c.audio !== 'string') deny('INVALID_MEDIA', '语音留言路径无效')
      add(c.audio)
    }
  }
  return Array.from(ids)
}
async function signedMedia(code, snapshot) {
  const files = familyFiles(code, snapshot),
    urls = {}
  for (let i = 0; i < files.length; i += 50) {
    try {
      const { fileList } = await cloud.getTempFileURL({ fileList: files.slice(i, i + 50) })
      for (const file of fileList) if (file.tempFileURL) urls[file.fileID] = file.tempFileURL
    } catch (_) {
      /* A temporarily unavailable file must not block the journal. */
    }
  }
  return urls
}
async function result(code, openid) {
  const m = await membership(db, code, openid)
  const [f, list] = await Promise.all([family(db, code), members({ familyCode: code })])
  return {
    openid,
    activeFamilyCode: code,
    ...summary(code, f),
    joinLocked: Boolean(f.joinLocked),
    member: { ...publicMember(m), prefs: m.prefs },
    members: list.map(publicMember),
    snapshot: f.snapshot,
    mediaUrls: await signedMedia(code, f.snapshot)
  }
}
function newSnapshot() {
  return {
    babies: [
      {
        id: crypto.randomBytes(12).toString('hex'),
        name: '宝宝',
        sex: 'girls',
        birth: new Date().toISOString().slice(0, 10),
        gest: 40,
        delivery: '顺产',
        stage: 0
      }
    ]
  }
}
async function create(event, openid) {
  const requested = familyCode(event.familyCode)
  const token = String(event.creationId || crypto.randomBytes(16).toString('hex')).slice(0, 128)
  const key = hash('creation', openid, token)
  const snapshot = merge(
    {},
    event.snapshot && event.snapshot.babies?.length ? event.snapshot : newSnapshot()
  )
  // The creation receipt makes retries after a lost response idempotent, including code collisions.
  const code = await db.runTransaction(async (tx) => {
    const receipt = tx.collection(MEMBERS).doc(key)
    const saved = await getDoc(receipt)
    if (saved) return saved.code
    let candidate = /^[A-HJ-NP-Z2-9]{8}$/.test(requested) ? requested : generateCode(crypto.randomInt)
    for (let n = 0; n < 20; n++) {
      if (!(await getDoc(familyRef(tx, candidate)))) {
        familyFiles(candidate, snapshot)
        await familyRef(tx, candidate).set({
          data: {
            ...names(snapshot),
            snapshot,
            ...(event.joinLocked ? { joinLocked: true } : {})
          }
        })
        await memberRef(tx, candidate, openid).set({
          data: {
            familyCode: candidate,
            openid,
            ...memberProfile(event.member)
          }
        })
        await receipt.set({ data: { code: candidate } })
        return candidate
      }
      candidate = generateCode(crypto.randomInt)
    }
    deny('CODE_BUSY', '请重试生成家庭码')
  })
  return result(code, openid)
}
async function dispatch(event, openid) {
  event = {
    ...event,
    member: event.member || { role: event.role, nickname: event.nickname, prefs: event.prefs }
  }
  if (event.action === 'resolveJdProduct') return resolveJdProduct(event.url)
  if (!collectionsReady)
    collectionsReady = createCollections().catch((e) => {
      collectionsReady = null
      throw e
    })
  await collectionsReady
  if (event.action === 'createFamily') return create(event, openid)
  let code = familyCode(event.familyCode)
  if (event.action === 'bootstrap') {
    const mine = await members({ openid })
    const families = (await Promise.all(mine.map((m) => metadata(m.familyCode)))).map(
      ({ familyCode: c, familyName, babyNames }) => ({ familyCode: c, familyName, babyNames })
    )
    if (event.familyCode && !mine.some((m) => m.familyCode === code))
      deny('FORBIDDEN', '请先确认加入该家庭')
    const preferred = familyCode(event.preferredFamilyCode)
    code = code || mine.find((m) => m.familyCode === preferred)?.familyCode || mine[0]?.familyCode
    if (!code) return { openid, families, activeFamilyCode: '', member: null, members: [], snapshot: null }
    return { ...(await result(code, openid)), families }
  }
  if (!code) deny('INVALID_CODE', '请输入含数字和字母的8位家庭码')
  if (event.action === 'previewFamily') {
    const { joinLocked, ...f } = await metadata(code)
    if (joinLocked && !(await getDoc(memberRef(db, code, openid))))
      deny('FAMILY_LOCKED', '该家庭已开启成员锁定，请让家人先在「我的」页解锁后再加入')
    const count = await db
      .collection(MEMBERS)
      .where({ familyCode: code, _openid: db.command.exists(false) })
      .count()
    return { ...f, memberCount: count.total, ...(joinLocked ? { joinLocked: true } : {}) }
  }
  await db.runTransaction(async (tx) => {
    const ref = memberRef(tx, code, openid)
    if (event.action === 'joinFamily') {
      const f = await family(tx, code)
      const previous = await getDoc(ref)
      if (!previous && f.joinLocked)
        deny('FAMILY_LOCKED', '该家庭已开启成员锁定，请让家人先在「我的」页解锁后再加入')
      await ref.set({ data: { openid, familyCode: code, ...memberProfile(event.member, previous || {}) } })
      return
    }
    const me = await membership(tx, code, openid)
    if (event.action === 'setJoinLock') {
      const current = await family(tx, code)
      const next = { ...current }
      delete next._id
      next.joinLocked = Boolean(event.joinLocked)
      await familyRef(tx, code).set({ data: next })
    } else if (event.action === 'updateMember') {
      await ref.set({ data: { openid, familyCode: code, ...memberProfile(event.member, me) } })
    } else if (event.action === 'syncFamily') {
      if (!event.snapshot) return
      const current = await family(tx, code)
      const snapshot = mergeFamily(current.snapshot, event.snapshot)
      if (!snapshot.babies.length) deny('INVALID_SNAPSHOT', '家庭至少需要一份宝宝档案')
      familyFiles(code, snapshot)
      await familyRef(tx, code).set({
        data: {
          snapshot,
          ...names(snapshot),
          ...(current.joinLocked ? { joinLocked: true } : {})
        }
      })
    } else deny('INVALID_ACTION', '未知操作')
  })
  return result(code, openid)
}
exports.main = async (event = {}) => {
  const { OPENID } = cloud.getWXContext()
  try {
    if (!OPENID) deny('UNAUTHENTICATED', '需要微信身份')
    return await dispatch(event, OPENID)
  } catch (e) {
    if (e.reason) return { error: { code: e.reason, message: e.message } }
    throw e
  }
}

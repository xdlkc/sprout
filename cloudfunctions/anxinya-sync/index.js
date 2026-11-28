const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const { familyCode, generateCode, memberProfile, merge } = require('./workspace')
const { resolveJdProduct } = require('./jd')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database({ throwOnNotFound: false })
const FAMILIES = 'anxinya_families', MEMBERS = 'anxinya_members'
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
      if (!/already exists?|ResourceExist|已存在|-502002\b/i.test([e.code, e.errCode, e.errMsg, e.message].join(' '))) throw e
    }
  }
}
async function getDoc(ref) {
  try {
    const { data } = await ref.get()
    // Client-created documents cannot confer membership or become a workspace.
    return data && !data._openid ? data : null
  } catch (e) {
    if (/document .*does not exist|document[_ .-]?not[_ .-]?(exist|found)/i.test(e.errMsg || e.message || String(e))) return null
    throw e
  }
}
const hash = (...parts) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex')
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
    const { data } = await db.collection(MEMBERS).where(where).orderBy('_id', 'asc').skip(skip).limit(100).get()
    result.push(...data.filter((m) => !m._openid && m._id === memberKey(m.familyCode, m.openid)))
    if (data.length < 100) return result
  }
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
async function result(code, openid) {
  const m = await membership(db, code, openid)
  const [f, list] = await Promise.all([family(db, code), members({ familyCode: code })])
  return {
    openid, activeFamilyCode: code, ...summary(code, f),
    member: { ...publicMember(m), prefs: m.prefs }, members: list.map(publicMember), snapshot: f.snapshot
  }
}
function newSnapshot() {
  return { babies: [{ id: crypto.randomBytes(12).toString('hex'), name: '宝宝', sex: 'girls',
    birth: new Date().toISOString().slice(0, 10), gest: 40, delivery: '顺产', stage: 0 }] }
}
async function create(event, openid) {
  const requested = familyCode(event.familyCode)
  const token = String(event.creationId || crypto.randomBytes(16).toString('hex')).slice(0, 128)
  const key = hash('creation', openid, token)
  const snapshot = merge({}, event.snapshot && event.snapshot.babies?.length ? event.snapshot : newSnapshot())
  // The creation receipt makes retries after a lost response idempotent, including code collisions.
  const code = await db.runTransaction(async (tx) => {
    const receipt = tx.collection(MEMBERS).doc(key)
    const saved = await getDoc(receipt)
    if (saved) return saved.code
    let candidate = requested || generateCode(crypto.randomInt)
    for (let n = 0; n < 20; n++) {
      if (!await getDoc(familyRef(tx, candidate))) {
        await familyRef(tx, candidate).set({ data: { ...names(snapshot), snapshot } })
        await memberRef(tx, candidate, openid).set({ data: {
          familyCode: candidate, openid, ...memberProfile(event.member)
        } })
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
  if (event.action === 'resolveJdProduct') return resolveJdProduct(event.url)
  if (!collectionsReady) collectionsReady = createCollections().catch((e) => { collectionsReady = null; throw e })
  await collectionsReady
  if (event.action === 'createFamily') return create(event, openid)
  let code = familyCode(event.familyCode)
  if (event.action === 'bootstrap') {
    const mine = await members({ openid })
    const families = await Promise.all(mine.map(async (m) => summary(m.familyCode, await family(db, m.familyCode))))
    if (event.familyCode && !mine.some((m) => m.familyCode === code)) deny('FORBIDDEN', '请先确认加入该家庭')
    code = code || (mine[0] || {}).familyCode
    if (!code) return { openid, families, activeFamilyCode: '', member: null, members: [], snapshot: null }
    return { ...await result(code, openid), families }
  }
  if (!code) deny('INVALID_CODE', '请输入含数字和字母的8位家庭码')
  if (event.action === 'previewFamily') {
    const f = await family(db, code)
    return { ...summary(code, f), memberCount: (await members({ familyCode: code })).length }
  }
  await db.runTransaction(async (tx) => {
    const ref = memberRef(tx, code, openid)
    if (event.action === 'joinFamily') {
      await family(tx, code)
      const previous = await getDoc(ref)
      await ref.set({ data: { openid, familyCode: code, ...memberProfile(event.member, previous || {}) } })
      return
    }
    const me = await membership(tx, code, openid)
    if (event.action === 'updateMember') {
      await ref.set({ data: { openid, familyCode: code, ...memberProfile(event.member, me) } })
    } else if (event.action === 'syncFamily') {
      if (!event.snapshot) return
      const current = await family(tx, code)
      const snapshot = merge(current.snapshot, event.snapshot)
      if (!snapshot.babies.length) deny('INVALID_SNAPSHOT', '家庭至少需要一份宝宝档案')
      await familyRef(tx, code).set({ data: { snapshot, ...names(snapshot) } })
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

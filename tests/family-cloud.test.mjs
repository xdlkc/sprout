import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { service, testCloudConfig } from './cloud-runtime.mjs'
const require = createRequire(import.meta.url)
const ws = require('../cloudfunctions/anxinya-sync/workspace')
const fresh = () =>
  ws.stamp(
    {},
    {
      babies: [
        {
          id: 'baby',
          name: '芽芽',
          items: [{ id: 'tin', cat: '奶粉', remaining: 800 }],
          records: [],
          days: {},
          checked: {},
          timers: {}
        }
      ]
    }
  )
const prefs = { large: true, viewMode: 'viewer', haptic: false, defaultBottleMl: 150, defaultFilter: '喝奶' }
test('moment galleries sign only distinct family files and reject malformed or oversized galleries atomically', async () => {
  const api = service(), familyCode = 'ABCD2345'
  const file = (n) => 'cloud://' + testCloudConfig.envId + '/anxinya/' + familyCode + '/anxinya-' + n + '.jpg'
  const base = fresh(), photo = '/assets/meal-1.webp'
  const photos = [photo, file(1), file(1), ...Array.from({ length: 6 }, (_, i) => file(i + 2))]
  base.babies[0].records.push({ type: 'moment', id: 'gallery', text: '', photos, tags: [], updatedAt: 1 })
  const created = await api.call('mother', 'createFamily', { familyCode, snapshot: base })
  assert.equal(created.activeFamilyCode, familyCode)
  const allowed = [...new Set(photos.slice(1))]
  assert.deepEqual(Object.keys(created.mediaUrls), allowed)
  assert.ok(allowed.every((id) => created.mediaUrls[id].startsWith('https://')))
  for (const invalid of [file(1), [...photos, photo], [''], [null], [{}], ['/assets/../x.jpg'],
    ['wxfile://usr/anxinya-local.jpg'], [file(1).replace(testCloudConfig.envId, 'invalid:env')], [file(1).replace(familyCode, 'EFGH6789')]]) {
    const next = structuredClone(base)
    Object.assign(next.babies[0].records[0], { photos: invalid, updatedAt: 2 })
    const reply = await api.call('mother', 'syncFamily', { familyCode, snapshot: next })
    assert.equal(reply.error.code, 'INVALID_MEDIA')
  }
  const peer = await api.call('father', 'joinFamily', { familyCode })
  assert.deepEqual(peer.snapshot.babies[0].records[0].photos, photos)
})

test('conflicting offline profile deletions preserve the last committed family journal on sync and retry', async () => {
  const api = service()
  const base = ws.stamp({}, { babies: [
    { id: 'first', name: '甲', records: [{ id: 'feed', type: 'bottle', ml: 90 }] },
    { id: 'second', name: '乙' }
  ] })
  const { familyCode } = await api.call('mother', 'createFamily', { snapshot: base })
  await api.call('father', 'joinFamily', { familyCode })
  const keepFirst = ws.stamp(base, { babies: [base.babies[0]] })
  const keepSecond = ws.stamp(base, { babies: [base.babies[1]] })
  await api.call('mother', 'syncFamily', { familyCode, snapshot: keepFirst })
  for (let attempt = 0; attempt < 2; attempt++) {
    const { snapshot } = await api.call('father', 'syncFamily', { familyCode, snapshot: keepSecond })
    assert.deepEqual(snapshot.babies, keepFirst.babies)
    assert.deepEqual(snapshot.revisions, keepFirst.revisions)
  }
})
test('clean family codes have both character classes, reject malformed input and vary across 10,000 draws', () => {
  const codes = new Set()
  let seed = 982451653
  function randomIndex(limit) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * limit)
  }
  for (let n = 0; n < 10000; n++) {
    const code = ws.generateCode(randomIndex)
    assert.match(code, /^(?=.*[A-Z])(?=.*[2-9])[A-HJ-NP-Z2-9]{8}$/)
    assert.equal(ws.familyCode(' ' + code.toLowerCase() + ' '), code)
    codes.add(code)
  }
  assert.equal(codes.size, 10000)
  for (const value of ['12345678', 'ABCDEFGH', 'A1', '家A234567', 'AB12345!', 'AA1234567'])
    assert.equal(ws.familyCode(value), '')
})
test('OPENID membership guards bootstrap, writes and pulls; preview only reveals metadata; joins are idempotent', async () => {
  const api = service()
  assert.deepEqual(api.init, [{ env: 'dynamic' }])
  for (const action of [
    'bootstrap',
    'createFamily',
    'previewFamily',
    'joinFamily',
    'updateMember',
    'syncFamily',
    'resolveJdProduct'
  ])
    assert.equal((await api.call('', action, { OPENID: 'mother' })).error.code, 'UNAUTHENTICATED')
  const make = {
    snapshot: fresh(),
    familyCode: 'ABCD2345',
    creationId: 'a',
    member: { role: '妈妈', nickname: '小禾' }
  }
  const a = await api.call('mother', 'createFamily', make),
    code = a.activeFamilyCode
  const b = await api.call('father', 'createFamily', make)
  assert.equal(code, make.familyCode)
  assert.notEqual(b.activeFamilyCode, code)
  assert.equal((await api.call('father', 'createFamily', make)).activeFamilyCode, b.activeFamilyCode)
  assert.deepEqual(api.collections, ['anxinya_families', 'anxinya_members'])
  for (const action of ['syncFamily', 'updateMember', 'bootstrap'])
    assert.equal(
      (
        await api.call('father', action, {
          familyCode: code,
          openid: 'mother',
          OPENID: 'mother',
          snapshot: fresh()
        })
      ).error.code,
      'FORBIDDEN'
    )
  assert.deepEqual((await api.call('stranger', 'bootstrap')).families, [])
  assert.equal(
    (await api.call('stranger', 'joinFamily', { familyCode: 'ABCD0000' })).error.code,
    'NOT_FOUND'
  )
  assert.equal(
    (await api.call('stranger', 'previewFamily', { familyCode: '12345678' })).error.code,
    'INVALID_CODE'
  )
  assert.deepEqual(await api.call('grandma', 'previewFamily', { familyCode: code.toLowerCase() }), {
    familyCode: code,
    familyName: '芽芽',
    babyNames: ['芽芽'],
    memberCount: 1
  })
  for (let i = 0; i < 2; i++) {
    const joined = await api.call('grandma', 'joinFamily', {
      familyCode: code.toLowerCase(),
      member: { role: '奶奶', prefs }
    })
    assert.equal(joined.members.length, 2)
    assert.equal(joined.member.nickname, '奶奶')
    assert.deepEqual(joined.member.prefs, prefs)
    assert.equal(joined.snapshot.babies[0].id, 'baby')
  }
  await api.call('grandma', 'updateMember', {
    familyCode: code,
    openid: 'mother',
    member: { nickname: '阿婆', prefs: { defaultBottleMl: 180 } }
  })
  const grandmother = await api.call('grandma', 'bootstrap')
  assert.equal(grandmother.member.nickname, '阿婆')
  assert.equal(grandmother.member.prefs.defaultBottleMl, 180)
  assert.equal(grandmother.member.prefs.haptic, false)
  const mother = await api.call('mother', 'bootstrap')
  assert.equal(mother.member.nickname, '小禾')
  assert.equal(mother.member.prefs.defaultBottleMl, 120)
  assert.equal(mother.families.length, 1)
  assert.ok(mother.members.every((m) => !m.openid && !m.prefs))
})
test('optimistic concurrent saves merge two formula feeds, stock, different meals and vaccine checks; stale pulls cannot resurrect tombstones', async () => {
  const api = service(),
    base = fresh()
  const { activeFamilyCode: code } = await api.call('a', 'createFamily', { snapshot: base })
  await api.call('b', 'joinFamily', { familyCode: code })
  const variants = ['a', 'b'].map((id, i) => {
    const s = structuredClone(base),
      b = s.babies[0]
    b.records.push({ id, type: 'bottle', used: 18, itemId: 'tin' })
    b.items[0].remaining -= 18
    b.days['2026-06-15'] = {
      water: i ? 200 : 0,
      meals: ['07:30', '10:00', '12:00', '15:00', '18:00', '20:30'].map((time, j) => ({
        time,
        foods: j === i ? [id] : [],
        status: [],
        photo: ''
      }))
    }
    b.checked['dose' + i] = '2026-06-15'
    return ws.stamp(base, s, id)
  })
  await Promise.all(
    variants.map((snapshot, i) => api.call(i ? 'b' : 'a', 'syncFamily', { familyCode: code, snapshot }))
  )
  assert.ok(api.conflicts() > 0)
  const res = await api.call('b', 'syncFamily', { familyCode: code }),
    b = res.snapshot.babies[0]
  assert.deepEqual(b.records.map((r) => r.by).sort(), ['a', 'b'])
  assert.equal(b.items[0].remaining, 764)
  assert.equal(b.days['2026-06-15'].water, 200)
  assert.deepEqual(
    b.days['2026-06-15'].meals.slice(0, 2).map((m) => m.foods),
    [['a'], ['b']]
  )
  assert.equal(Object.keys(b.checked).length, 2)
  const next = structuredClone(res.snapshot)
  next.babies[0].records = []
  next.babies[0].items = []
  delete next.babies[0].checked.dose0
  next.babies[0].days = {}
  const deleted = ws.stamp(res.snapshot, next, 'a')
  await api.call('a', 'syncFamily', { familyCode: code, snapshot: deleted })
  const replay = await api.call('b', 'syncFamily', { familyCode: code, snapshot: variants[1] })
  assert.deepEqual(replay.snapshot.babies[0].records, [])
  assert.deepEqual(replay.snapshot.babies[0].items, [])
  assert.deepEqual(replay.snapshot.babies[0].days, {})
  assert.deepEqual(replay.snapshot.babies[0].checked, { dose1: '2026-06-15' })
})
test('JD resolver follows bounded JD redirects and returns the canonical product; off-site redirects are never fetched', async () => {
  const { resolveJdProduct } = require('../cloudfunctions/anxinya-sync/jd')
  const visited = []
  const answer = await resolveJdProduct('https://3.cn/abc', async (u) => {
    visited.push(u.hostname)
    return u.hostname === '3.cn'
      ? { location: 'https://item.m.jd.com/product/10008888.html' }
      : { body: '<title>贝亲 奶瓶 300ml - 京东</title>' }
  })
  assert.deepEqual(visited, ['3.cn', 'item.m.jd.com'])
  assert.deepEqual(answer, {
    sku: '10008888',
    url: 'https://item.jd.com/10008888.html',
    title: '贝亲 奶瓶 300ml'
  })
  let requests = 0
  for (const url of ['https://wrong.example', 'https://item.jd.com@wrong.example', 'https://3.cn/abc']) {
    await resolveJdProduct(url, async () => {
      requests++
      return { location: 'http://wrong.example/no' }
    })
  }
  assert.equal(requests, 1)
})

test('setJoinLock blocks outsiders on previewFamily and joinFamily without blocking existing members', async () => {
  const api = service()
  const { activeFamilyCode: code, joinLocked: initialLocked } = await api.call('mother', 'createFamily', {
    familyCode: 'LOCK2345',
    snapshot: fresh()
  })
  assert.equal(initialLocked, false)

  // Father joins before lock
  const dadJoined = await api.call('father', 'joinFamily', { familyCode: code, member: { role: '爸爸' } })
  assert.equal(dadJoined.members.length, 2)

  // Outsider cannot toggle join lock
  assert.equal((await api.call('stranger', 'setJoinLock', { familyCode: code, joinLocked: true })).error.code, 'FORBIDDEN')

  // Mother enables join lock
  const locked = await api.call('mother', 'setJoinLock', { familyCode: code, joinLocked: true })
  assert.equal(locked.joinLocked, true)

  // Outsider cannot preview baby names or join while locked
  const previewDenied = await api.call('stranger', 'previewFamily', { familyCode: code })
  assert.equal(previewDenied.error.code, 'FAMILY_LOCKED')
  assert.equal(previewDenied.babyNames, undefined)
  assert.equal((await api.call('stranger', 'joinFamily', { familyCode: code })).error.code, 'FAMILY_LOCKED')

  // Existing member Father can still preview, sync, and idempotently update joinFamily
  const dadPreview = await api.call('father', 'previewFamily', { familyCode: code })
  assert.equal(dadPreview.joinLocked, true)
  const dadSync = await api.call('father', 'syncFamily', { familyCode: code })
  assert.equal(dadSync.joinLocked, true)
  const dadRejoin = await api.call('father', 'joinFamily', { familyCode: code, member: { role: '爸爸', nickname: '宝爸' } })
  assert.equal(dadRejoin.member.nickname, '宝爸')

  // Unlocking allows Grandma to join
  const unlocked = await api.call('father', 'setJoinLock', { familyCode: code, joinLocked: false })
  assert.equal(unlocked.joinLocked, false)
  const grandmaJoined = await api.call('grandma', 'joinFamily', { familyCode: code, member: { role: '奶奶' } })
  assert.equal(grandmaJoined.members.length, 3)
})

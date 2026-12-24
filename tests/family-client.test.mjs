import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change, choice } from './runtime.mjs'
import { service, connectPg as setCloud, testCloudConfig } from './cloud-runtime.mjs'
import { renderer } from './templates.mjs'
const grandma = {
  role: '奶奶',
  nickname: '阿婆',
  prefs: { large: true, viewMode: 'viewer', haptic: false, defaultBottleMl: 180, defaultFilter: '喝奶' }
}
const wechatOpenid = 'openid-sprout-test-caregiver'
const providerPath = '/auth/v1/provider/token'
const signinPath = '/auth/v1/signin/with/provider'
const refreshPath = '/auth/v1/token'
const rpcPath = '/v1/rdb/rest/rpc/anxinya_rpc'
const signPath = '/v1/storages/object/sign/anxinya'
function tokens(version) {
  return {
    token_type: 'Bearer', access_token: 'access-' + version, refresh_token: 'refresh-' + version,
    expires_in: 7200, sub: wechatOpenid
  }
}
function mockPg(routes = {}) {
  const requests = [], codes = []
  wx.login = ({ success }) => {
    const code = 'wx-code-' + (codes.length + 1)
    codes.push(code)
    success({ code })
  }
  const handlers = {
    [providerPath]: () => ({ data: { provider_token: 'provider-ticket', provider_profile: { sub: wechatOpenid } } }),
    [signinPath]: () => ({ data: tokens(1) }),
    [rpcPath]: () => ({ data: {} }),
    ...routes
  }
  wx.request = (options) => {
    const path = new URL(options.url).pathname
    requests.push({ path, ...options })
    Promise.resolve().then(() => handlers[path](options)).then(
      (reply) => options.success({ statusCode: 200, ...reply }),
      options.fail
    )
  }
  return { requests, codes }
}
async function familyRpc(api, openid, payload) {
  const action = ['getFamilyState', 'saveFamilySnapshot'].includes(payload.action) ? 'syncFamily' : payload.action
  return { data: await api.call(openid, action, payload) }
}
function memberChoiceFields(view, page) {
  return view.render(page)
    .filter((n) => n.owner === page && (n.tag === 'choice-group' || n.tag === 'switch'))
    .map((n) => n.props.field || n.dataset.field)
}

test('an unconfigured client can edit its offline journal without making cloud requests', async (t) => {
  const request = t.mock.fn()
  const h = runtime(t, { cloudConfig: {}, setupWx(wx) { wx.request = request } })
  const cloud = h.util('cloud'), family = h.util('family')
  assert.equal(family.info().syncStatus.state, 'unconfigured')
  assert.equal(family.info().syncStatus.lastError, null)
  assert.equal(cloud.defaultEnv(), '')
  assert.equal(cloud.available(), false)
  const store = personal(h, '本机手记')
  for (const field of ['envId', 'baseUrl', 'publishableKey']) {
    cloud.configure({ ...testCloudConfig, [field]: '  ' })
    cloud.init()
    assert.equal(cloud.activeEnv(), '')
    assert.equal(await family.sync(), false)
    cloud.warmHarness()
  }
  h.tick(60000)
  assert.equal(request.mock.callCount(), 0)
  assert.equal(store.baby().name, '本机手记')
  assert.deepEqual(h.calls.modals, [])
})

for (const envVersion of ['develop', 'trial', 'release']) {
  test('the ' + envVersion + ' client uses its channel gateway, service and WeChat AppID', async (t) => {
    const appId = 'wx0000000000000002', envId = testCloudConfig.envId + '-' + envVersion
    const baseUrl = 'https://' + envVersion + '.example.test', cloudRunService = 'harness-' + envVersion
    const h = runtime(t, {
      cloudConfig: { ...testCloudConfig, wxProviderId: '', envVersions: {
        [envVersion]: { envId, baseUrl: baseUrl + '/', cloudRunService }
      } },
      setupWx(wx) { wx.getAccountInfoSync = () => ({ miniProgram: { envVersion, appId } }) }
    })
    const healthPath = '/v1/cloudrun/' + cloudRunService + '/health'
    const { requests } = mockPg({ [healthPath]: () => ({ data: {} }) })
    const cloud = h.util('cloud')
    cloud.init(testCloudConfig.envId)
    assert.equal(cloud.available(), false)
    cloud.init(envId)
    assert.equal(cloud.activeEnv(), envId)
    cloud.warmHarness()
    await new Promise(setImmediate)
    assert.deepEqual(requests.map((r) => r.url), [providerPath, signinPath, healthPath].map((p) => baseUrl + p))
    assert.equal(requests[0].data.provider_id, appId)
    assert.equal(requests[0].header.Authorization, 'Bearer ' + testCloudConfig.publishableKey)
  })
}

test('uploadMedia uploads each local gallery file once to its family bucket with stable ordering', async (t) => {
  const h = runtime(t), cloud = h.util('cloud'), code = 'TEST1234', env = cloud.defaultEnv()
  const folder = '/v1/storages/object/anxinya/' + code + '/', prefix = 'cloud://' + env + '/anxinya/' + code + '/'
  const names = ['anxinya-one.jpg', 'anxinya-two.png'], paths = names.map((n) => 'wxfile://usr/' + n)
  const asset = '/assets/meal-1.webp', existing = prefix + 'anxinya-three.jpg'
  const { requests } = mockPg(Object.fromEntries(names.map((n) => [folder + n, () => ({ data: {} })])))
  wx.getFileSystemManager = () => ({ readFileSync: (path) => path })
  cloud.init()
  const photos = [paths[0], asset, existing, paths[1], paths[0]]
  const snapshot = { babies: [{ records: [{ type: 'moment', photos }, { photo: paths[1] }], days: {} }] }
  const sent = await cloud.uploadMedia(code, snapshot, wechatOpenid)
  assert.equal(sent.incomplete, false)
  assert.deepEqual(sent.snapshot.babies[0].records[0].photos, [prefix + names[0], asset, existing, prefix + names[1], prefix + names[0]])
  assert.deepEqual(sent.files, Object.fromEntries(names.map((n, i) => [prefix + n, paths[i]])))
  assert.deepEqual(requests.filter((r) => r.path.startsWith(folder)).map((r) => [r.path, r.method, r.data, r.header['Content-Type']]),
    [[folder + names[0], 'POST', paths[0], 'image/jpeg'], [folder + names[1], 'POST', paths[1], 'image/png']])
  assert.deepEqual(snapshot.babies[0].records[0].photos, [paths[0], asset, existing, paths[1], paths[0]])
})

test('concurrent PostgreSQL RPC and private media share a silent WeChat session across restarts', async (t) => {
  const h = runtime(t), cloud = h.util('cloud')
  const code = 'TEST1234', name = 'anxinya-test.jpg', file = 'wxfile://usr/' + name
  const fileID = 'cloud://' + cloud.defaultEnv() + '/anxinya/' + code + '/' + name
  const uploadPath = '/v1/storages/object/anxinya/' + code + '/' + name
  const bytes = new Uint8Array([1, 2, 3]).buffer
  wx.getFileSystemManager = () => ({ readFileSync: () => bytes })
  const { requests, codes } = mockPg({
    [rpcPath]: () => ({ data: { snapshot: {}, mediaFiles: [fileID] } }),
    [uploadPath]: () => ({ data: {} }),
    [signPath]: () => ({ data: [{ signedURL: '/signed/photo' }] })
  })
  cloud.init()
  const [boot, upload] = await Promise.all([
    cloud.call('bootstrap'),
    cloud.uploadMedia(code, { babies: [{ records: [{ photo: file }], days: {} }] })
  ])
  const gateway = { login: wx.login, request: wx.request }
  const restarted = h.reboot().util('cloud')
  Object.assign(wx, gateway)
  restarted.init(cloud.defaultEnv())
  await restarted.call('bootstrap')
  assert.deepEqual(codes, ['wx-code-1'])
  const auth = requests.filter((r) => r.path.startsWith('/auth/'))
  assert.deepEqual(auth.map((r) => r.path), [providerPath, signinPath])
  assert.deepEqual(auth[0].data, { provider_id: testCloudConfig.wxProviderId, provider_code: codes[0] })
  assert.deepEqual(auth[1].data, { provider_token: 'provider-ticket', force_disable_sign_up: false, sync_profile: false })
  const { baseUrl } = testCloudConfig
  for (const r of auth) {
    assert.equal(r.url, baseUrl + r.path)
    assert.equal(r.method, 'POST')
    assert.equal(r.header['Content-Type'], 'application/json')
    assert.ok(r.header['x-device-id'])
    assert.deepEqual(r.header, auth[0].header)
    assert.equal(r.header.Authorization, 'Bearer ' + testCloudConfig.publishableKey)
  }
  assert.equal(boot.mediaUrls[fileID], baseUrl + '/signed/photo')
  assert.equal(upload.snapshot.babies[0].records[0].photo, fileID)
  const resource = requests.filter((r) => r.path.startsWith('/v1/'))
  assert.deepEqual(resource.map((r) => r.path).sort(), [rpcPath, rpcPath, uploadPath, signPath, signPath].sort())
  for (const r of resource) assert.equal(r.header.Authorization, 'Bearer access-1')
  const calls = resource.filter((r) => r.path === rpcPath)
  assert.ok(calls[0].data.payload.clientToken.length >= 24)
  assert.equal(calls[1].data.payload.clientToken, calls[0].data.payload.clientToken)
  const uploaded = resource.find((r) => r.path === uploadPath)
  assert.equal(uploaded.header['Content-Type'], 'image/jpeg')
  assert.equal(uploaded.data, bytes)
})

test('an unfinished sign-in cannot replace the session opened after changing environments', async (t) => {
  const h = runtime(t), cloud = h.util('cloud')
  let started, finish, signins = 0
  const waiting = new Promise((resolve) => { started = resolve })
  const stale = new Promise((resolve) => { finish = resolve })
  const { requests } = mockPg({
    [signinPath]: () => {
      if (++signins > 1) return { data: tokens(2) }
      started()
      return stale
    }
  })
  cloud.init()
  const first = cloud.call('bootstrap')
  await waiting
  cloud.init('other-env')
  cloud.init(cloud.defaultEnv())
  await cloud.call('bootstrap')
  finish({ data: tokens(1) })
  await assert.rejects(first, /云环境已切换/)
  cloud.init()
  await cloud.call('bootstrap')
  assert.deepEqual(requests.filter((r) => r.path === rpcPath).map((r) => r.header.Authorization),
    ['Bearer access-2', 'Bearer access-2'])
})

test('PostgreSQL rotates refresh tokens once at the two-minute expiry boundary', async (t) => {
  const h = runtime(t), cloud = h.util('cloud')
  let version = 1
  const { requests, codes } = mockPg({ [refreshPath]: () => ({ data: tokens(++version) }) })
  cloud.init()
  await cloud.call('bootstrap')
  const refreshAfter = (7200 - 120) * 1000
  h.tick(refreshAfter - 1)
  await cloud.call('bootstrap')
  h.tick(1)
  await Promise.all([cloud.call('bootstrap'), cloud.call('previewFamily')])
  cloud.init()
  h.tick(refreshAfter)
  await cloud.call('bootstrap')
  assert.deepEqual(codes, ['wx-code-1'])
  const refreshes = requests.filter((r) => r.path === refreshPath)
  assert.deepEqual(refreshes.map((r) => r.data), ['refresh-1', 'refresh-2'].map((refresh_token) => ({
    client_id: cloud.defaultEnv(), grant_type: 'refresh_token', refresh_token
  })))
  for (const r of refreshes) {
    assert.deepEqual(r.header, requests[0].header)
    assert.equal(r.method, 'POST')
  }
  assert.deepEqual(requests.filter((r) => r.path === rpcPath).map((r) => r.header.Authorization),
    [1, 1, 2, 2, 3].map((v) => 'Bearer access-' + v))
})

test('temporary auth failures allow a provisional device to sync and keep a bound device offline until login recovers', async (t) => {
  const h = runtime(t), cloud = h.util('cloud')
  let available = false, version = 0
  const { requests, codes } = mockPg({
    [providerPath]: () => available ? { data: { provider_token: 'provider-ticket' } } : { statusCode: 503 },
    [signinPath]: () => ({ data: tokens(++version) }),
    [refreshPath]: () => ({ statusCode: 401 })
  })
  cloud.init()
  await cloud.call('bootstrap')
  assert.equal(requests.at(-1).header.Authorization, requests[0].header.Authorization)
  available = true
  await cloud.call('bootstrap')
  assert.equal(requests.at(-1).header.Authorization, 'Bearer access-1')

  h.tick(7200 * 1000)
  cloud.init()
  const login = wx.login
  wx.login = ({ fail }) => fail(Error('WeChat offline'))
  await assert.rejects(cloud.call('bootstrap'))
  assert.equal(requests.at(-1).path, refreshPath)
  assert.equal(requests.filter((r) => r.path === rpcPath).length, 2)
  wx.login = login
  await cloud.call('bootstrap')
  assert.deepEqual(requests.slice(-4).map((r) => r.path), [refreshPath, providerPath, signinPath, rpcPath])
  assert.equal(requests.at(-1).header.Authorization, 'Bearer access-2')
  assert.equal(codes.length, 3)
})

test('RPC, media uploads and signed URLs each replay an authenticated 401 only once', async (t) => {
  const h = runtime(t), cloud = h.util('cloud')
  const familyCode = 'TEST1234', name = 'anxinya-retry.jpg'
  const fileID = 'cloud://' + cloud.defaultEnv() + '/anxinya/' + familyCode + '/' + name
  const uploadPath = '/v1/storages/object/anxinya/' + familyCode + '/' + name
  wx.getFileSystemManager = () => ({ readFileSync: () => new ArrayBuffer(1) })
  let version = 1, rejectAll = false
  const { requests, codes } = mockPg({
    [refreshPath]: () => ({ data: tokens(++version) }),
    [rpcPath]: ({ header, data }) => {
      if (rejectAll || header.Authorization === 'Bearer access-1') return { statusCode: 401 }
      return { data: data.payload.action === 'bootstrap' ? { snapshot: {}, mediaFiles: [fileID] } : {} }
    },
    [uploadPath]: ({ header }) => header.Authorization === 'Bearer access-2' ? { statusCode: 401 } : { data: {} },
    [signPath]: ({ header }) => header.Authorization === 'Bearer access-3'
      ? { statusCode: 401 } : { data: [{ fullSignedURL: 'https://example.test/photo' }] }
  })
  cloud.init()
  await cloud.call('previewFamily', { familyCode })
  const upload = await cloud.uploadMedia(familyCode, { babies: [{ records: [{ photo: 'wxfile://usr/' + name }], days: {} }] })
  assert.equal(upload.incomplete, false)
  const boot = await cloud.call('bootstrap')
  assert.equal(boot.mediaUrls[fileID], 'https://example.test/photo')
  for (const [path, version] of [[rpcPath, 1], [uploadPath, 2], [signPath, 3]]) {
    const [first, retry] = requests.filter((r) => r.path === path)
    assert.equal(first.header.Authorization, 'Bearer access-' + version)
    assert.equal(retry.header.Authorization, 'Bearer access-' + (version + 1))
    assert.deepEqual(retry.data, first.data)
  }

  rejectAll = true
  const before = requests.length
  await assert.rejects(cloud.call('previewFamily', { familyCode }))
  assert.deepEqual(requests.slice(before).map((r) => r.path), [rpcPath, refreshPath, rpcPath])
  rejectAll = false
  cloud.init()
  await cloud.call('previewFamily', { familyCode })
  assert.deepEqual(requests.slice(-2).map((r) => r.path), [refreshPath, rpcPath])
  assert.equal(requests.at(-1).header.Authorization, 'Bearer access-6')
  assert.deepEqual(codes, ['wx-code-1'])
})

test('a late 401 reuses the token another request already refreshed', async (t) => {
  const h = runtime(t), cloud = h.util('cloud')
  let finish
  const delayed = new Promise((resolve) => { finish = resolve })
  const { requests } = mockPg({
    [refreshPath]: () => ({ data: tokens(2) }),
    [rpcPath]: ({ header, data }) => {
      if (header.Authorization !== 'Bearer access-1') return { data: {} }
      return data.payload.action === 'previewFamily' ? delayed : { statusCode: 401 }
    }
  })
  cloud.init()
  const preview = cloud.call('previewFamily')
  await cloud.call('bootstrap')
  finish({ statusCode: 401 })
  await preview
  assert.equal(requests.filter((r) => r.path === refreshPath).length, 1)
  assert.deepEqual(requests.filter((r) => r.path === rpcPath).map((r) => r.header.Authorization),
    [1, 1, 2, 2].map((v) => 'Bearer access-' + v))
})

test('upgrading a provisional family keeps dirty records, pending preferences and the active offline family', async (t) => {
  const h = runtime(t), f = h.util('family'), cloud = h.util('cloud'), store = personal(h, '小芽')
  const legacy = service(), migrated = service(), old = 'tcb_provisional'
  const { requests } = mockPg({
    [rpcPath]: async ({ header, data: { payload } }) => {
      const verified = header.Authorization === 'Bearer access-1'
      return familyRpc(verified ? migrated : legacy, verified ? wechatOpenid : old, payload)
    }
  })
  const login = wx.login
  delete wx.login
  cloud.init()
  assert.equal(await f.sync(), true)
  const linked = f.info().familyCode, provisionalStatus = f.info().wechatAuth
  const before = await legacy.call(old, 'bootstrap')
  // The applied migration gives the same family to the verified OPENID before bootstrap returns.
  await migrated.call(wechatOpenid, 'createFamily', {
    familyCode: linked, snapshot: before.snapshot, member: before.member
  })
  const record = store.saveRecord(h.util('records').draft(store.baby(), 'pee', h.util('date').dateKey()))
  f.updateMember(grandma)
  const offline = f.createFamily()
  wx.login = login
  assert.equal(await f.sync(), true)
  assert.equal(f.info().familyCode, offline)
  assert.deepEqual(f.info().families.map((v) => v.familyCode).sort(), [linked, offline].sort())
  await f.switchFamily(linked)
  assert.ok(store.baby().records.some((r) => r.id === record))
  const after = await migrated.call(wechatOpenid, 'bootstrap', { familyCode: linked })
  assert.ok(after.snapshot.babies.some((b) => b.records.some((r) => r.id === record)))
  assert.deepEqual(after.member.prefs, grandma.prefs)
  assert.equal(after.member.nickname, grandma.nickname)
  assert.equal(f.info().member.id, after.member.id)
  assert.equal(f.info().member.pending, false)
  assert.equal(f.info().wechatAuth, true)
  assert.equal(provisionalStatus, false)
  const clientTokens = requests.filter((r) => r.path === rpcPath).map((r) => r.data.payload.clientToken)
  assert.equal(new Set(clientTokens).size, 1)
  assert.ok(clientTokens[0].length >= 24)
  const next = h.reboot()
  assert.equal(next.util('family').info().familyCode, linked)
  assert.deepEqual(next.util('family').info().member.prefs, grandma.prefs)
})

test('reauthentication as another caregiver never replays the first caregiver’s pending write under the new OPENID', async (t) => {
  const h = runtime(t), f = h.util('family'), cloud = h.util('cloud'), api = service()
  personal(h)
  const other = 'another-wechat-openid'
  let switched = false
  const { requests } = mockPg({
    [signinPath]: () => ({ data: switched ? { ...tokens(2), sub: other } : tokens(1) }),
    [refreshPath]: () => ({ statusCode: 401 }),
    [rpcPath]: ({ header, data: { payload } }) => {
      const first = header.Authorization === 'Bearer access-1'
      if (switched && first && payload.action === 'updateMember') return { statusCode: 401 }
      return familyRpc(api, first ? wechatOpenid : other, payload)
    }
  })
  cloud.init()
  assert.equal(await f.sync(), true)
  const familyCode = f.info().familyCode
  await api.call(other, 'joinFamily', { familyCode, member: { role: '爸爸' } })
  f.updateMember(grandma)
  switched = true
  assert.equal(await f.sync(), false)
  const updates = requests.filter((r) => r.path === rpcPath && r.data.payload.action === 'updateMember')
  assert.deepEqual(updates.map((r) => r.header.Authorization), ['Bearer access-1'])
  assert.equal(f.info().member.pending, true)
  assert.equal(await f.sync(), true)
  assert.equal(f.info().member.role, '爸爸')
  assert.equal(f.info().wechatAuth, true)
})

test('PostgreSQL sync preserves partial growth and metric removals from a second device', async (t) => {
    const api = service(), first = runtime(t), s = personal(first), babyId = s.baby().id
    const connect = (device) => setCloud(device, api.client(wechatOpenid))
    const id = s.saveRecord({ type: 'growth', day: first.util('date').dateKey(), time: '08:00', weight: 5.2 })
    connect(first)
    assert.equal(await first.util('family').sync(), true)

    const second = runtime(t, { reboot: true }), peer = second.util('store')
    connect(second)
    assert.equal(await second.util('family').sync(), true)
    peer.switchBaby(babyId)
    const row = peer.baby().records.find((r) => r.id === id)
    assert.equal(row.weight, 5.2)
    assert.ok(!Object.hasOwn(row, 'length') && !Object.hasOwn(row, 'head'))
    const edit = second.util('records').editable(peer.baby(), row)
    assert.deepEqual(edit.growthKeys, ['weight'])
    peer.saveRecord({ ...edit, growthKeys: ['length', 'head'], length: 58, head: 38.5 }, id)
    assert.equal(await second.util('family').sync(), true)
    const { snapshot } = await api.call(wechatOpenid, 'bootstrap')
    const saved = snapshot.babies.find((b) => b.id === babyId).records.find((r) => r.id === id)
    assert.equal(saved.length, 58)
    assert.equal(saved.head, 38.5)
    assert.ok(!Object.hasOwn(saved, 'weight') && !Object.hasOwn(saved, 'growthKeys'))
})

test('a sync during entry preserves the form and refreshes the daily timeline when the sheet closes', async (t) => {
  const h = runtime(t), s = personal(h), family = h.util('family'), home = h.show('home')
  const api = service()
  setCloud(h, api.client('mother'))
  await family.sync()
  home.openLog('bottle')
  const view = renderer(h), f = view.find(home, (n) => n.tag === 'logger-form').component
  f.choose(choice('ml', 180))
  s.saveRecord(h.util('records').draft(s.baby(), 'pee', home.data.today))
  assert.equal(await family.sync(), true)
  assert.equal(home.data.space.connected, true)
  assert.equal(home.data.sheet, 'log')
  assert.equal(home.data.count, 0)
  const form = view.find(home, (n) => n.tag === 'logger-form').component
  assert.equal(form, f)
  assert.equal(form.data.d.ml, 180)
  home.closeSheet()
  assert.equal(home.data.count, 1)
})

test('the default PostgreSQL snapshot uses the local birth date around midnight', async (t) => {
  const zone = process.env.TZ
  process.env.TZ = 'Asia/Shanghai'
  t.after(() => {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })
  const h = runtime(t, { now: Date.UTC(2026, 10, 28, 16, 10) })
  const cloud = h.util('cloud')
  let birth
  wx.request = (o) => {
    birth = o.data.payload.snapshot.babies[0].birth
    o.success({ statusCode: 200, data: {} })
  }
  cloud.init()
  await cloud.call('createFamily')
  assert.equal(birth, '2026-11-29')
})
test('local families preserve separate babies, records, stock, meal slots, vaccines and drafts through switching and reboot', async (t) => {
  const h = runtime(t),
    s = personal(h, '青芽'),
    f = h.util('family'),
    a = f.info().familyCode
  const today = h.util('date').dateKey()
  const id = s.saveRecord(h.util('records').draft(s.baby(), 'pee', today))
  s.saveItem({ ...h.util('inventory').blank(), brand: '贝亲', name: '测试' })
  s.updateDay(today, (d) => {
    d.water = 300
    d.meals[2].foods = ['小米粥']
  })
  s.checkVaccine('卡介苗-1', today)
  const home = h.show('home')
  home.openLog('pee', {}, id)
  const b = f.createFamily()
  home.refresh()
  assert.equal(home.data.sheet, '')
  assert.notEqual(a, b)
  assert.equal(s.load().babies.length, 1)
  assert.equal(s.baby().name, '宝宝')
  assert.deepEqual(s.baby().records, [])
  assert.deepEqual(s.baby().items, [])
  assert.deepEqual(s.baby().days, {})
  assert.deepEqual(s.baby().checked, {})
  s.saveProfile({ id: s.baby().id, name: '第二家', birth: today, sex: 'boys', gest: 39 })
  f.updateMember({ role: '爸爸', nickname: '爸爸', prefs: { defaultBottleMl: 90 } })
  await f.switchFamily(a)
  assert.equal(s.baby().name, '青芽')
  assert.equal(s.baby().records[0].id, id)
  assert.equal(s.baby().items[0].brand, '贝亲')
  assert.deepEqual(s.baby().days[today].meals[2].foods, ['小米粥'])
  assert.equal(s.baby().checked['卡介苗-1'], today)
  assert.equal(f.info().member.prefs.defaultBottleMl, 120)
  const next = h.reboot(),
    f2 = next.util('family')
  assert.equal(f2.info().familyCode, a)
  await f2.switchFamily(b)
  assert.equal(next.util('store').baby().name, '第二家')
  assert.equal(f2.info().member.nickname, '爸爸')
  await assert.rejects(() => f2.switchFamily('NOPE1234'), /加入/)
})
test('all five tabs share an invite without a header family pill and joining applies defaults for the final role', async (t) => {
  const h = runtime(t),
    f = h.util('family')
  personal(h, '芽宝')
  const code = f.info().familyCode
  const view = renderer(h)
  for (const tab of ['home', 'trends', 'meals', 'inventory', 'mine']) {
    const p = h.show(tab)
    assert.equal(view.render(p).some((n) => n.props.class?.includes('family-pill')), false)
    assert.deepEqual(p.onShareAppMessage(), {
      title: '邀请加入「芽宝」家庭照护空间 · 家庭码 ' + code,
      path: '/pages/home/index?familyCode=' + code
    })
    if (tab === 'mine') {
      assert.ok(view.find(p, (n) => n.props['open-type'] === 'share'))
      view.find(p, (n) => n.props.class === 'tool copy-code').fire()
      assert.equal(h.calls.clipboard.at(-1), code)
    } else {
      p.openFamily()
      assert.equal(p.data.sheet, 'family')
      assert.ok(view.find(p, (n) => n.props['open-type'] === 'share'))
      p.copyFamilyCode()
      assert.equal(h.calls.clipboard.at(-1), code)
      p.closeSheet()
    }
  }
  f.createFamily()
  const p = h.show('home')
  const join = () => view.find(p, (n) => n.tag === 'button' && n.text === '确认加入家庭')
  const chooseRole = (value) =>
    view.find(p, (n) => n.owner.data.field === 'role' && n.dataset.v === value).fire()
  p.onLoad({ familyCode: code.toLowerCase() })
  p.onShow()
  assert.equal(join().props.disabled, true)
  await p.previewCode()
  assert.equal(p.data.inviteCode, code)
  assert.equal(p.data.sheet, 'joinFamily')
  assert.match(p.data.preview.familyName, /芽宝/)
  assert.deepEqual(memberChoiceFields(view, p), ['role'])
  chooseRole('奶奶')
  assert.equal(p.data.memberDraft.prefs.large, true)
  assert.equal(p.data.memberDraft.prefs.viewMode, 'viewer')
  chooseRole('爸爸')
  assert.equal(p.data.memberDraft.prefs.large, false)
  assert.equal(p.data.memberDraft.prefs.viewMode, 'caregiver')
  chooseRole('奶奶')
  assert.equal(p.data.memberDraft.nickname, '奶奶')
  view.find(p, (n) => n.tag === 'input' && n.props.placeholder === '奶奶').fire('input', { value: '' })
  assert.equal(join().props.disabled, false)
  const joining = join().fire()
  assert.equal(join().props.disabled, true)
  await joining
  const member = f.info().member
  assert.equal(member.role, '奶奶')
  assert.equal(member.nickname, '奶奶')
  assert.deepEqual(member.prefs, { large: true, viewMode: 'viewer', haptic: true, defaultBottleMl: 120, defaultFilter: '全部' })
  assert.equal(p.data.large, true)
  assert.equal(p.data.filter, 0)
  h.app.onShow({ query: { familyCode: code } })
  p.onShow()
  assert.equal(p.data.sheet, 'joinFamily')
})
test('the member preference editor saves personal settings for quick feeds and timeline attribution', async (t) => {
  const h = runtime(t), s = personal(h, '芽宝'), f = h.util('family'), p = h.show('home'), view = renderer(h)
  const button = (text) => view.find(p, (n) => n.tag === 'button' && n.text === text)
  const choose = (field, value) => view.find(p, (n) => n.owner.data.field === field && n.dataset.v === value).fire()
  const nickname = () => view.find(p, (n) => n.tag === 'input' && n.props.placeholder === p.data.memberDraft.role)
  p.openFamily()
  button('修改我的身份与偏好').fire()
  assert.equal(p.data.sheet, 'memberPrefs')
  choose('role', '奶奶')
  choose('large', '标准模式')
  assert.equal(p.data.memberDraft.prefs.large, false)
  choose('large', '长辈大字版')
  nickname().fire('input', { value: '阿婆' })
  view.find(p, (n) => n.tag === 'switch' && n.dataset.field === 'haptic').fire('change', { value: false })
  choose('defaultBottleMl', '180 ml')
  choose('defaultFilter', '喝奶')
  await button('保存配置').fire()
  assert.deepEqual(f.info().member.prefs, grandma.prefs)
  assert.equal(p.data.filter, 1)
  assert.equal(p.data.large, true)
  p.closeSheet()
  p.quickLog(tap({ type: 'bottle' }))
  assert.equal(s.baby().records.length, 0, 'viewer shortcuts cannot change the journal')
  s.viewMode('caregiver')
  p.refresh()
  const vibrations = h.calls.vibrate.length
  p.quickLog(tap({ type: 'bottle' }))
  assert.equal(h.calls.vibrate.length, vibrations)
  const r = s.baby().records[0]
  assert.equal(r.ml, 180)
  assert.equal(r.by, '阿婆')
  assert.match(p.data.rows[0].tags, /阿婆/)
  p.openMemberPrefs()
  choose('role', '爸爸')
  assert.equal(p.data.memberDraft.prefs.large, true)
  nickname().fire('input', { value: '爸爸' })
  await button('保存配置').fire()
  s.saveRecord(h.util('records').editable(s.baby(), r), r.id)
  assert.equal(s.baby().records[0].by, '爸爸')
})
test('legacy chunked journal migrates once, preserving baby IDs, large text, files and later edits', (t) => {
  const old = runtime(t),
    today = old.util('date').dateKey(),
    rec = old.util('records'),
    baby = old.util('seed').profile({ id: 'legacy-baby-1', name: '小芽', birth: today }),
    journal = {
      version: 1,
      active: baby.id,
      large: true,
      babies: [{
        ...baby,
        records: [
          { ...rec.prepare(baby, rec.draft(baby, 'bottle', today)), id: 'rec-legacy-1' },
          { ...rec.prepare(baby, { ...rec.draft(baby, 'poop', today), photo: '/assets/sample-stool.webp' }), id: 'rec-legacy-2' }
        ]
      }]
    }
  old.util('storage').write(journal)
  const legacy = new Map([...old.disk].filter(([k]) => k.startsWith('anxinya.journal.v1')))
  const h = runtime(t, { disk: legacy, reboot: true }),
    s = h.util('store'),
    code = h.util('family').info().familyCode
  assert.equal(s.load().active, journal.active)
  assert.deepEqual(
    s.load().babies.map((b) => b.id),
    journal.babies.map((b) => b.id)
  )
  assert.equal(s.load().large, true)
  assert.equal(s.baby().records.find((r) => r.photo).photo, '/assets/sample-stool.webp')
  s.removeRecord(s.baby().records[0].id)
  const next = h.reboot()
  assert.equal(next.util('family').info().familyCode, code)
  assert.equal(next.util('store').baby().records.length, journal.babies[0].records.length - 1)
})
for (const failure of [
  { errCode: -601034 },
  { errMsg: 'FUNCTION_NOT_FOUND' },
  { errMsg: 'network offline' }
]) {
  test('offline journal replays automatically after ' + JSON.stringify(failure), async (t) => {
    const h = runtime(t),
      s = personal(h, '本地芽'),
      f = h.util('family'),
      api = service()
    setCloud(h, {
      rpc() { throw failure }
    })
    assert.equal(await f.sync(), false)
    const code = f.info().familyCode,
      today = h.util('date').dateKey()
    const id = s.saveRecord(h.util('records').draft(s.baby(), 'pee', today))
    f.updateMember(grandma)
    assert.equal(f.info().connected, false)
    setCloud(h, api.client('caregiver'))
    h.tick(300)
    await new Promise(setImmediate)
    assert.equal(f.info().connected, true)
    const remote = await api.call('caregiver', 'bootstrap')
    assert.equal(remote.activeFamilyCode, code)
    assert.equal(remote.member.nickname, '阿婆')
    assert.ok(remote.snapshot.babies.find((b) => b.name === '本地芽').records.some((r) => r.id === id))
    assert.equal(await f.sync(), true)
    assert.equal((await api.call('caregiver', 'bootstrap')).families.length, 1)
  })
}
test('fresh devices discover cloud families, invitees have independent preferences and media uploads never expose local paths', async (t) => {
  const api = service(),
    a = runtime(t),
    s = personal(a, '共享芽'),
    f = a.util('family')
  const p = a.show('home')
  p.openLog('poop')
  const form = a.logger(p)
  await form.photo()
  form.save()
  setCloud(a, api.client('mother'))
  assert.equal(await f.sync(), true)
  const code = f.info().familyCode
  const cloudPhoto = s.baby().records[0].photo
  assert.ok(cloudPhoto.startsWith('cloud://' + a.util('cloud').defaultEnv() + '/anxinya/' + code + '/'))
  const b = runtime(t, { reboot: true }),
    f2 = b.util('family')
  setCloud(b, api.client('grandma'))
  await f2.sync()
  const own = f2.info().familyCode
  assert.notEqual(own, code)
  assert.equal((await f2.previewFamily(code)).memberCount, 1)
  await f2.joinFamily(code, grandma)
  assert.equal(f2.info().members.length, 2)
  assert.deepEqual(f2.info().member.prefs, grandma.prefs)
  assert.equal(
    b
      .util('store')
      .load()
      .babies.find((v) => v.name === '共享芽').records[0].photo,
    cloudPhoto
  )
  assert.equal((await api.call('mother', 'bootstrap')).member.nickname, '妈妈')
  // A different authenticated account on the same simulator cannot inherit a cached family's journals.
  setCloud(b, api.client('outsider'))
  await f2.sync()
  assert.ok(!f2.info().families.some((v) => v.familyCode === code))
  await assert.rejects(() => f2.switchFamily(code), /加入/)
})
test('local invite can register a second member on one device while the cloud function is unavailable', async (t) => {
  const api = service(),
    h = runtime(t),
    f = h.util('family')
  setCloud(h, api.client('mother'))
  await f.sync()
  const code = f.createFamily()
  f.updateMember({ role: '妈妈', nickname: '小禾' })
  const grandmaClient = api.client('grandma')
  setCloud(h, {
    ...grandmaClient,
    rpc(action, payload) {
      return action === 'bootstrap'
        ? grandmaClient.rpc(action, payload)
        : Promise.reject(Error('offline'))
    }
  })
  await f.sync()
  assert.notEqual(f.info().familyCode, code)
  assert.equal((await f.previewFamily(code)).memberCount, 1)
  await f.joinFamily(code, grandma)
  assert.deepEqual(
    f.info().members.map((m) => m.nickname),
    ['小禾', '阿婆']
  )
  assert.deepEqual(f.info().member.prefs, grandma.prefs)
})
test('late sync response cannot overwrite a newer local record or switch the active family', async (t) => {
  const h = runtime(t),
    api = service(),
    f = h.util('family'),
    client = api.client('parent')
  const s = personal(h, '竞态'),
    d = h.util('records').draft(s.baby(), 'pee', h.util('date').dateKey())
  setCloud(h, client)
  await f.sync()
  const code = f.info().familyCode
  let release, signal
  const pending = new Promise((resolve) => {
    signal = resolve
  })
  setCloud(h, {
    ...client,
    async rpc(action, payload) {
      const res = await client.rpc(action, payload)
      if (action === 'syncFamily' && payload.snapshot) {
        signal()
        await new Promise((resolve) => {
          release = resolve
        })
      }
      return res
    }
  })
  const first = s.saveRecord(d),
    flight = f.sync()
  await pending
  const second = s.saveRecord(d),
    other = f.createFamily()
  release()
  await flight
  assert.equal(f.info().familyCode, other)
  setCloud(h, client)
  await f.switchFamily(code)
  assert.deepEqual(
    s.baby().records.map((v) => v.id),
    [first, second]
  )
  await f.sync()
  const remote = await api.call('parent', 'syncFamily', { familyCode: code })
  assert.deepEqual(
    remote.snapshot.babies.find((v) => v.name === '竞态').records.map((v) => v.id),
    [first, second]
  )
})

test('two completely offline caregivers sharing a device can switch identities without sharing preferences', async (t) => {
  const h = runtime(t),
    s = personal(h),
    f = h.util('family'),
    p = h.show('home')
  const mother = f.info().member.id
  const view = renderer(h)
  p.openFamily()
  view.find(p, (n) => n.tag === 'button' && n.text === '添加本机照护人').fire()
  assert.equal(p.data.sheet, 'memberPrefs')
  assert.deepEqual(memberChoiceFields(view, p), ['role', 'viewMode', 'large', 'haptic', 'defaultBottleMl', 'defaultFilter'])
  p.memberField(choice('role', '奶奶'))
  p.memberField(change('阿婆', { field: 'nickname' }))
  p.memberField(choice('defaultBottleMl', '180 ml'))
  p.memberField(change(false, { field: 'haptic' }))
  await p.saveMember()
  assert.equal(f.info().members.length, 2)
  assert.equal(f.info().member.nickname, '阿婆')
  const guest = f.info().member.id
  s.viewMode('caregiver')
  p.refresh()
  p.quickLog(tap({ type: 'bottle' }))
  await p.localMemberTap(tap({ id: mother }))
  assert.equal(p.data.large, false)
  assert.equal(f.info().member.prefs.haptic, true)
  p.quickLog(tap({ type: 'bottle' }))
  assert.deepEqual(
    s.baby().records.map((v) => [v.by, v.ml]),
    [
      ['阿婆', 180],
      ['妈妈', 120]
    ]
  )
  const next = h.reboot(),
    family = next.util('family')
  family.selectLocalMember(guest)
  assert.equal(family.info().member.prefs.large, true)
  assert.equal(family.info().member.prefs.haptic, false)
  setCloud(next, service().client('real-user'))
  assert.equal(await family.sync(), true)
  assert.equal(family.info().local, false)
  assert.equal(family.info().member.nickname, '阿婆')
  assert.equal(family.info().members.length, 1)
  assert.throws(() => family.selectLocalMember(mother), /本机成员/)
})

test('upload failure syncs the record immediately, then retries its private media and preserves the original offline file', async (t) => {
  const h = runtime(t),
    s = personal(h),
    f = h.util('family'),
    api = service(),
    client = api.client('mother')
  const p = h.show('home')
  p.openLog('poop')
  const form = h.logger(p)
  await form.photo()
  form.save()
  const original = s.baby().records[0].photo
  setCloud(h, {
    ...client,
    upload: async () => {
      throw Error('offline')
    }
  })
  assert.equal(await f.sync(), true)
  assert.equal(s.baby().records[0].photo, original)
  assert.equal(f.info().syncStatus.state, 'pending')
  assert.equal(f.info().syncStatus.pendingDirty, true)
  assert.equal(f.info().syncStatus.pendingMediaCount, 1)
  let reply = await api.call('mother', 'bootstrap')
  const baby = (data) => data.snapshot.babies.find((b) => b.id === s.baby().id)
  assert.equal(baby(reply).records[0].photo, '')
  setCloud(h, client)
  assert.equal(await f.sync(), true)
  reply = await api.call('mother', 'bootstrap')
  const id = baby(reply).records[0].photo
  assert.match(id, /^cloud:/)
  assert.equal(f.mediaSource(id), original)
  const peer = await api.call('father', 'joinFamily', { familyCode: reply.activeFamilyCode })
  assert.match(peer.mediaUrls[id], /^https:/)
  const invalid = structuredClone(peer.snapshot)
  baby({ snapshot: invalid }).records[0].photo = id.replace(reply.activeFamilyCode, 'ZZ123456')
  baby({ snapshot: invalid }).records[0].updatedAt += 1000
  const denied = await api.call('father', 'syncFamily', {
    familyCode: reply.activeFamilyCode,
    snapshot: invalid
  })
  assert.equal(denied.error.code, 'INVALID_MEDIA')
})

test('legacy journal scopes remain available on-device and cannot contact a different backend', async (t) => {
  const h = runtime(t), store = personal(h, '旧版手记'), family = h.util('family')
  const code = family.info().familyCode
  const settingsKey = [...h.disk.keys()].find((key) => h.disk.get(key)?.scopes)
  const settings = wx.getStorageSync(settingsKey)
  settings.scopes['env:legacy'] = settings.scopes['env:']
  delete settings.scopes['env:']
  settings.env = 'legacy'
  wx.setStorageSync(settingsKey, settings)
  assert.equal(store.baby().name, '旧版手记')
  const next = h.reboot(), archive = next.util('family')
  let calls = 0
  wx.request = () => { calls++ }
  assert.equal(await archive.sync(), false)
  assert.equal(calls, 0)
  assert.equal(archive.info().familyCode, code)
  assert.deepEqual(archive.info().archives, ['legacy'])
  await assert.rejects(() => archive.setEnv('new-environment'), /旧手记/)
  setCloud(next, service().client('parent'))
  assert.equal(await archive.setEnv(''), true)
  assert.equal(next.util('store').baby().name, '旧版手记')
})

test('offline code collision on promotion never imports the other family or leaves a stale invite behind', async (t) => {
  const api = service(),
    h = runtime(t),
    f = h.util('family'),
    s = personal(h, '本机手记')
  const old = f.info().familyCode
  await api.call('other', 'createFamily', { familyCode: old, member: { role: '爸爸' } })
  setCloud(h, api.client('mine'))
  await f.sync()
  assert.notEqual(f.info().familyCode, old)
  assert.equal(s.baby().name, '本机手记')
  assert.equal(f.info().families.length, 1)
  assert.equal((await f.previewFamily(old)).familyName, '宝宝')
  const peer = await api.call('other', 'bootstrap')
  assert.ok(peer.snapshot.babies.every((b) => b.name !== '本机手记'))
  assert.equal((await api.call('mine', 'syncFamily', { familyCode: old })).error.code, 'FORBIDDEN')
})

test('CloudBase PostgreSQL gateway transport syncs family snapshots, resolves revision conflicts and signs uploaded media', async (t) => {
  const h = runtime(t),
    s = personal(h, '云端芽'),
    f = h.util('family'),
    ws = h.util('workspace')
  const p = h.show('home')
  p.openLog('poop')
  const form = h.logger(p)
  await form.photo()
  form.save()

  const baseFs = wx.getFileSystemManager()
  wx.getFileSystemManager = () => ({
    ...baseFs,
    readFileSync: (filePath) => {
      if (!h.files.has(filePath)) throw Error('ENOENT')
      return new Uint8Array([1, 2, 3, 4]).buffer
    }
  })

  const pgState = { families: new Map(), uploads: [], injectedConflict: false }
  wx.request = (opts) => {
    const u = String(opts.url)
    if (u.includes('/v1/storages/object/sign/anxinya')) {
      const out = (opts.data.paths || []).map((objectPath) => ({
        fullSignedURL: testCloudConfig.baseUrl + '/signed/' + objectPath
      }))
      opts.success({ statusCode: 200, data: out })
      return
    }
    if (u.includes('/v1/storages/object/anxinya/')) {
      pgState.uploads.push(u)
      opts.success({ statusCode: 200, data: { Key: u.split('/object/')[1] } })
      return
    }
    if (u.endsWith('/v1/rdb/rest/rpc/anxinya_rpc')) {
      const payload = opts.data.payload
      const openid = 'tcb_' + payload.clientToken.slice(0, 20)
      if (payload.action === 'bootstrap') {
        const list = [...pgState.families.values()].filter((row) => row.members.has(openid))
        if (!list.length) {
          opts.success({
            statusCode: 200,
            data: { openid, families: [], activeFamilyCode: '', member: null, members: [], snapshot: null }
          })
          return
        }
        const cur = list[0]
        opts.success({
          statusCode: 200,
          data: {
            openid,
            activeFamilyCode: cur.code,
            familyCode: cur.code,
            familyName: cur.familyName,
            babyNames: [cur.familyName],
            revision: cur.revision,
            member: cur.members.get(openid),
            members: [...cur.members.values()].map(({ id, role, nickname }) => ({ id, role, nickname })),
            snapshot: cur.snapshot,
            mediaFiles: cur.mediaFiles,
            families: list.map((x) => ({ familyCode: x.code, familyName: x.familyName, babyNames: [x.familyName] }))
          }
        })
        return
      }
      if (payload.action === 'createFamily') {
        const code = payload.familyCode
        const me = { id: 'm1', ...ws.memberProfile(payload.member) }
        const row = {
          code,
          familyName: payload.snapshot.babies[0].name,
          revision: 1,
          snapshot: payload.snapshot,
          mediaFiles: [],
          members: new Map([[openid, me]])
        }
        pgState.families.set(code, row)
        opts.success({
          statusCode: 200,
          data: {
            openid,
            activeFamilyCode: code,
            familyCode: code,
            familyName: row.familyName,
            babyNames: [row.familyName],
            revision: row.revision,
            member: me,
            members: [{ id: me.id, role: me.role, nickname: me.nickname }],
            snapshot: row.snapshot,
            mediaFiles: []
          }
        })
        return
      }
      if (payload.action === 'getFamilyState') {
        const row = pgState.families.get(payload.familyCode)
        opts.success({
          statusCode: 200,
          data: {
            openid,
            activeFamilyCode: row.code,
            familyCode: row.code,
            familyName: row.familyName,
            babyNames: [row.familyName],
            revision: row.revision,
            member: row.members.get(openid),
            members: [...row.members.values()].map(({ id, role, nickname }) => ({ id, role, nickname })),
            snapshot: row.snapshot,
            mediaFiles: row.mediaFiles
          }
        })
        return
      }
      if (payload.action === 'saveFamilySnapshot') {
        const row = pgState.families.get(payload.familyCode)
        if (!pgState.injectedConflict) {
          pgState.injectedConflict = true
          row.revision += 1
          opts.success({ statusCode: 200, data: { conflict: true, revision: row.revision, snapshot: row.snapshot } })
          return
        }
        row.snapshot = payload.snapshot
        row.revision += 1
        const photo = row.snapshot.babies[0].records[0]?.photo || ''
        row.mediaFiles = photo.startsWith('cloud://') ? [photo] : []
        const me = row.members.get(openid)
        opts.success({
          statusCode: 200,
          data: {
            openid,
            activeFamilyCode: row.code,
            familyCode: row.code,
            familyName: row.familyName,
            babyNames: [row.familyName],
            revision: row.revision,
            member: me,
            members: [{ id: me.id, role: me.role, nickname: me.nickname }],
            snapshot: row.snapshot,
            mediaFiles: row.mediaFiles
          }
        })
      }
    }
  }

  h.util('cloud').init('')
  assert.equal(h.util('cloud').isPg(), true)
  assert.equal(await f.sync(), true)
  assert.equal(f.info().connected, true)
  assert.equal(pgState.uploads.length, 1)
  assert.equal(pgState.injectedConflict, true)
  assert.ok(s.baby().records[0].photo.startsWith('cloud://' + testCloudConfig.envId + '/anxinya/'))
  assert.equal(await f.setEnv(testCloudConfig.envId), true)
})

test('mediaUrls and aiEnabled update before notify() fires and isolate per family', async (t) => {
  const h = runtime(t), s = personal(h), f = h.util('family')
  const api = service(), client = api.client('mother')
  let aiFlag = false
  setCloud(h, {
    ...client,
    async rpc(action, payload) {
      const reply = await client.rpc(action, payload)
      return { ...reply, aiEnabled: aiFlag }
    }
  })
  assert.equal(await f.sync(), true)
  const code = f.code()
  assert.equal(f.isAiEnabled(), false)

  const cloudPath = 'cloud://' + testCloudConfig.envId + '/anxinya/' + code + '/anxinya-order-check.jpg'
  s.saveRecord({ type: 'moment', day: h.util('date').dateKey(), time: '10:00', photos: [cloudPath] })
  assert.equal(f.needsMediaSync(), true)

  const observedInNotify = []
  const unsub = f.subscribe(() => {
    observedInNotify.push({ src: f.mediaSource(cloudPath), ai: f.isAiEnabled() })
  })
  aiFlag = true
  assert.equal(await f.sync({ force: true }), true)
  unsub()

  const expectedSigned = testCloudConfig.baseUrl + '/signed/' + code + '/anxinya-order-check.jpg'
  assert.ok(observedInNotify.length >= 1)
  assert.deepEqual(observedInNotify.at(-1), { src: expectedSigned, ai: true })
  assert.equal(f.needsMediaSync(), false)

  const second = f.createFamily()
  f.setAiEnabled(false, second)
  assert.equal(f.isAiEnabled(second), false)
  assert.equal(f.isAiEnabled(code), true)
  await f.switchFamily(code)
  assert.equal(f.isAiEnabled(), true)
  assert.equal(f.mediaSource(cloudPath), expectedSigned)
})

test('switching default gateway to sprout-selfhost migrates linked family and re-uploads local photos', async (t) => {
  const h = runtime(t), s = personal(h, '小芽'), f = h.util('family')
  const oldApi = service(), oldClient = oldApi.client('mother')
  setCloud(h, oldClient)
  assert.equal(await f.sync(), true)
  const code = f.code()

  const p = h.show('home')
  p.openLog('poop')
  const form = h.logger(p)
  await form.photo()
  form.save()
  const localSaved = s.baby().records[0].photo
  assert.equal(await f.sync(), true)

  const oldPhoto = s.baby().records[0].photo
  assert.match(oldPhoto, new RegExp('^cloud://' + testCloudConfig.envId + '/anxinya/' + code + '/'))

  h.util('cloud').configure({
    ...testCloudConfig,
    envId: 'sprout-selfhost',
    publishableKey: 'sprout_pub_unit_test_key_123456'
  })
  const newApi = service(), newClient = newApi.client('mother')
  setCloud(h, newClient)
  assert.equal(await f.sync({ force: true }), true)

  const newCode = f.code()
  assert.ok(newCode)
  const migratedPhoto = s.baby().records[0].photo
  assert.match(migratedPhoto, new RegExp('^cloud://sprout-selfhost/anxinya/' + newCode + '/'))
  assert.equal(f.mediaSource(migratedPhoto), localSaved)
})

test('cleartext http:// signed photos download into USER_DATA_PATH for iOS ATS and skip 404 legacy objects', async (t) => {
  const httpConfig = {
    envId: 'sprout-selfhost',
    baseUrl: 'http://127.0.0.1:19080',
    bucket: 'anxinya',
    cloudRunService: 'anxinya-harness',
    wxProviderId: 'wx0000000000000001',
    publishableKey: 'sprout_pub_unit_test_key_123456'
  }
  const h = runtime(t, { cloudConfig: httpConfig }), s = personal(h, '晨晨'), f = h.util('family')
  const api = service(), client = api.client('mother')
  const cloud = h.util('cloud')
  wx.setStorageSync('anxinya.cloud.pg_session.v1.sprout-selfhost', {
    accessToken: 'fixture-access', refreshToken: 'fixture-refresh', sub: 'mother', expiresAt: Date.now() + 3600000
  })
  wx.login = ({ success }) => success({ code: 'fixture-code' })
  const baseFs = wx.getFileSystemManager()
  const written = new Map()
  wx.getFileSystemManager = () => ({
    ...baseFs,
    accessSync(p) {
      if (!written.has(p)) throw Error('ENOENT')
    },
    writeFileSync(p, data) {
      written.set(p, data)
    }
  })
  wx.request = (request) => {
    const { pathname: path } = new URL(request.url)
    async function dispatch() {
      if (path.includes('/object/sign/')) {
        return {
          statusCode: 200,
          data: request.data.paths.map((p) => ({ fullSignedURL: httpConfig.baseUrl + '/v1/storages/signed/anxinya/' + p }))
        }
      }
      if (path.includes('/v1/storages/signed/anxinya/')) {
        if (path.endsWith('anxinya-missing01.jpg')) return { statusCode: 404, data: new ArrayBuffer(0) }
        return { statusCode: 200, data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer }
      }
      const payload = request.data.payload
      const action = ['getFamilyState', 'saveFamilySnapshot'].includes(payload.action) ? 'syncFamily' : payload.action
      const reply = await client.rpc(action, payload)
      return { statusCode: 200, data: { ...reply, mediaFiles: Object.keys(reply.mediaUrls || {}) } }
    }
    dispatch().then(request.success, request.fail)
  }
  cloud.init()
  assert.equal(await f.sync({ force: true }), true)
  const code = f.code()
  const liveId = 'cloud://sprout-selfhost/anxinya/' + code + '/anxinya-live01.jpg'
  const missingId = 'cloud://old-env/anxinya/' + code + '/anxinya-missing01.jpg'
  s.saveRecord({ type: 'moment', day: h.util('date').dateKey(), time: '12:00', photos: [liveId, missingId] })
  assert.equal(await f.sync({ force: true }), true)
  assert.equal(f.mediaSource(liveId), wx.env.USER_DATA_PATH + '/anxinya-live01.jpg')
  assert.equal(f.mediaSource(missingId), missingId)
})

test('sync lifecycle notifies in flight, tracks dirty media and clears errors on recovery', async (t) => {
  const h = runtime(t), s = personal(h), f = h.util('family')
  const client = service().client('sync-state-parent')
  setCloud(h, client)
  const observed = []
  const unsub = f.subscribe(() => observed.push(f.info().syncStatus.state))
  let release
  const call = h.util('cloud').call
  h.util('cloud').call = async (...args) => {
    if (args[0] === 'bootstrap') await new Promise((resolve) => { release = resolve })
    return call(...args)
  }
  const inflight = f.sync()
  assert.equal(f.info().syncStatus.state, 'syncing')
  assert.equal(observed.at(-1), 'syncing')
  await Promise.resolve()
  release()
  assert.equal(await inflight, true)
  h.util('cloud').call = call
  assert.equal(f.info().syncStatus.state, 'synced')
  assert.ok(f.info().syncStatus.lastSyncedAt > 0)
  assert.equal(f.info().syncStatus.lastError, null)
  h.files.set('wxfile://one.jpg', 'image')
  h.files.set('wxfile://two.jpg', 'image')
  s.saveRecord({ type: 'moment', day: h.util('date').dateKey(), time: '10:00', photos: ['wxfile://one.jpg', 'wxfile://one.jpg', 'wxfile://two.jpg', '/assets/example.jpg'] })
  const pending = f.info().syncStatus
  assert.equal(pending.state, 'pending')
  assert.equal(pending.pendingDirty, true)
  assert.equal(pending.pendingMediaCount, 2)
  assert.equal(await f.sync(), true)
  assert.equal(f.info().syncStatus.pendingMediaCount, 0)
  assert.equal(f.info().syncStatus.state, 'synced')
  unsub()
})

test('network status changes mark offline and recovery schedules a sync', async (t) => {
  let network
  const h = runtime(t, { setupWx(wx) { wx.onNetworkStatusChange = (fn) => { network = fn } } })
  const f = h.util('family')
  setCloud(h, service().client('network-parent'))
  assert.equal(await f.sync(), true)
  network({ isConnected: false })
  assert.equal(f.info().syncStatus.state, 'offline')
  assert.equal(f.info().connected, false)
  network({ isConnected: true })
  assert.equal(f.info().syncStatus.state, 'pending')
  h.tick(0)
  assert.equal(f.info().syncStatus.state, 'syncing')
  assert.equal(await f.sync(), true)
  assert.equal(f.info().syncStatus.state, 'synced')
})

const syncErrorCases = [
  [{ errMsg: 'request:fail https://private.test Bearer secret-token' }, 'network'],
  [{ message: 'timeout secret-key' }, 'network'],
  [{ errCode: -601034 }, 'network'],
  [{ code: 'FUNCTION_NOT_FOUND' }, 'network'],
  [{ statusCode: 503 }, 'network'],
  [{ statusCode: 401, message: 'Bearer secret-token' }, 'auth'],
  [{ reason: 'UNAUTHORIZED', message: 'https://private.test secret-key' }, 'auth'],
  [{ message: 'invalid jwt secret-token' }, 'auth'],
  [{ code: 'IDENTITY_CHANGED' }, 'auth'],
  [{ status: 403, message: 'https://private.test' }, 'forbidden'],
  [{ code: 'FORBIDDEN' }, 'forbidden'],
  [{ reason: 'FAMILY_FORBIDDEN' }, 'forbidden'],
  [{ code: 'JOIN_LOCKED' }, 'forbidden'],
  [{ code: 'INVALID_MEDIA' }, 'media'],
  [{ message: '无本机媒体文件' }, 'media'],
  [{ statusCode: 413 }, 'quota'],
  [{ code: 429 }, 'quota'],
  [{ reason: 'RATE_LIMITED' }, 'quota'],
  [{ message: '空间不足' }, 'quota'],
  [{ reason: 'UNCONFIGURED' }, 'unconfigured'],
  [{ message: 'unknown https://private.test Bearer secret-token secret-key' }, 'unknown']
]
for (const [error, category] of syncErrorCases) {
  test('sync safely classifies ' + JSON.stringify(error) + ' as ' + category, async (t) => {
    const h = runtime(t), f = h.util('family'), cloud = h.util('cloud')
    setCloud(h, service().client('error-parent'))
    const call = cloud.call
    cloud.call = async () => { throw error }
    assert.equal(await f.sync(), false)
    const status = f.info().syncStatus
    assert.equal(status.state, 'error')
    assert.equal(status.lastError.category, category)
    assert.match(status.lastError.code, /^[A-Z][A-Z0-9_]{0,31}$/)
    assert.doesNotMatch(status.lastError.message + status.lastError.code, /https?:|Bearer|secret|token|jwt|stack/i)
    assert.ok(status.lastError.at > 0)
    cloud.call = call
    assert.equal(await f.sync(), true)
    assert.equal(f.info().syncStatus.state, 'synced')
    assert.equal(f.info().syncStatus.lastError, null)
  })
}

test('pending media deduplicates record, audio, photo arrays, meals and cross-environment local mappings', (t) => {
  const h = runtime(t), f = h.util('family')
  personal(h)
  const code = f.code(), storage = h.util('storage')
  const head = [...h.disk.keys()].find((key) => key.endsWith('.' + code) && h.disk.get(key)?.keys)
  const space = storage.read(head)
  const local = 'wxfile://shared.jpg', audio = 'wxfile://speech.mp3'
  const foreign = 'cloud://old-env/anxinya/' + code + '/photo.jpg'
  const uploaded = 'cloud://' + testCloudConfig.envId + '/anxinya/' + code + '/uploaded.jpg'
  space.snapshot.babies[0].records = [{ photo: local, audio, photos: [local, foreign, uploaded, '/assets/demo.jpg', '', null] }]
  space.snapshot.babies[0].days = { '2026-06-15': { meals: [{ photo: local }, { photo: 'wxfile://meal.jpg' }] } }
  space.files = { [foreign]: local, [uploaded]: 'wxfile://uploaded-copy.jpg' }
  storage.write(space, head)
  const rebooted = h.reboot().util('family')
  assert.equal(rebooted.info().syncStatus.pendingMediaCount, 3)
  assert.equal(rebooted.info().syncStatus.pendingDirty, true)
  assert.equal(rebooted.info().syncStatus.lastSyncedAt, 0)
  assert.equal(rebooted.info().syncStatus.lastError, null)
})

test('pending member preferences and join lock changes clear after cloud acknowledgement', async (t) => {
  const h = runtime(t), f = h.util('family'), cloud = h.util('cloud')
  const client = service().client('pending-prefs-parent')
  setCloud(h, client)
  assert.equal(await f.sync(), true)
  f.updateMember({ nickname: '新昵称' })
  assert.equal(f.info().syncStatus.pendingDirty, true)
  assert.equal(f.info().syncStatus.state, 'pending')
  assert.equal(await f.sync(), true)
  assert.equal(f.info().syncStatus.pendingDirty, false)
  const available = cloud.available
  cloud.available = () => false
  await f.setJoinLock(true)
  cloud.available = available
  assert.equal(f.info().syncStatus.pendingDirty, true)
  assert.equal(await f.sync(), true)
  assert.equal(f.info().joinLocked, true)
  assert.equal(f.info().syncStatus.pendingDirty, false)
  assert.equal(f.info().syncStatus.state, 'synced')
})

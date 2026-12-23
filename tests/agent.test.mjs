import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, change } from './runtime.mjs'
import { renderer } from './templates.mjs'
import { service, connectPg, testCloudConfig, testHarnessUrl as harnessBase } from './cloud-runtime.mjs'

const gateway = testCloudConfig.baseUrl

async function connectedCloud(h) {
  personal(h)
  const family = h.util('family')
  family.setForeground(false)
  connectPg(h, service().client('openid-a'))
  assert.equal(await family.sync(), true)
  return h.util('cloud')
}

function harness(h, chat = () => ({ message: '已收到', sessionId: 'thread' })) {
  const calls = []
  wx.canIUse = () => false
  connectPg(h, service().client('openid-a'))
  const journalRequest = wx.request
  wx.request = (o) => {
    if (o.url === gateway + '/v1/rdb/rest/rpc/anxinya_rpc') return journalRequest(o)
    const url = new URL(o.url)
    calls.push({ url, method: o.method, header: { ...o.header }, data: structuredClone(o.data) })
    if (o.method === 'GET' && o.url === harnessBase + '/health') return o.success({ statusCode: 200, data: { ok: true } })
    if (o.method !== 'POST' || ![harnessBase + '/api/v1/chat', harnessBase + '/api/v1/chat/stream'].includes(o.url)) {
      o.fail({ errMsg: 'unexpected request' })
      return
    }
    Promise.resolve(chat(o.data)).then((data) => o.success({ statusCode: 200, data }))
  }
  return { calls }
}
function holdFamilyRegistration() {
  const request = wx.request
  let registration
  wx.request = (o) => {
    if (o.data?.payload?.action === 'createFamily') registration = o
    else request(o)
  }
  return () => {
    assert.ok(registration, 'createFamily should be waiting')
    request(registration)
  }
}
function controls(h, p) {
  const view = renderer(h)
  return {
    by: (pred) => view.find(p, pred),
    button: (text) => view.find(p, (n) => n.tag === 'button' && n.text === text),
    all: () => view.render(p)
  }
}
async function enter(h, tab, text) {
  const source = h.show(tab)
  if (tab === 'trends') source.setData({ viewIndex: 2 })
  if (text === '问芽芽') controls(h, source).by((n) => n.props.class?.split(' ').includes('ask-yaya-pill')).fire()
  else controls(h, source).button(text).fire()
  const p = h.current()
  assert.equal(p.route, 'pages/agent/index')
  return p
}

test('the family assistant opens with journal conversation controls and warms the gateway', async (t) => {
  const h = runtime(t), store = personal(h), mock = harness(h)
  const p = await enter(h, 'home', '问芽芽'), ui = controls(h, p)
  assert.deepEqual(mock.calls.map((o) => [o.method, o.url.href]), [['GET', harnessBase + '/health']])
  assert.equal(p.data.babyName, store.baby().name)
  assert.ok(ui.all().some((n) => n.text === '芽芽智能助手'))
  assert.equal(ui.all().filter((n) => n.tag === 'button' && n.text === '新对话').length, 1)
  const forbidden = /apiKey|baseURL|settings|endpoint|token|skills|mcp|harness|loom|自进化|回滚|连通测试/i
  assert.doesNotMatch(JSON.stringify(p.data), forbidden)
  assert.doesNotMatch(ui.all().map((n) => [n.text, n.props.placeholder, n.props['aria-label']].join(' ')).join(' '), forbidden)
  assert.deepEqual(p.data.scenarios.map((s) => s.title), ['拍照识便', '拍餐盘入账', '一句话记手记', '今日喂养睡眠复盘'])
  assert.equal(p.data.prompts.length, 4)
  await ui.by((n) => n.dataset.prompt === p.data.prompts[0]).fire()
  assert.equal(mock.calls.length, 2)
  const sent = mock.calls.at(-1)
  assert.equal(sent.url.href, harnessBase + '/api/v1/chat/stream')
  assert.deepEqual(Object.keys(sent.data).sort(), ['activeBabyId', 'babyContext', 'day', 'familyCode', 'images', 'message', 'model', 'provider', 'sessionId', 'thinking', 'thinkingEffort'])
  assert.deepEqual([sent.data.provider, sent.data.model, sent.data.thinking, sent.data.thinkingEffort], ['deepseek', 'deepseek-v4.1-flash', true, 'medium'])
  assert.equal(sent.header.Authorization, 'Bearer fixture-access')
  assert.equal(sent.data.familyCode, h.util('family').info().familyCode)
  assert.equal(sent.data.activeBabyId, store.baby().id)
  assert.ok(sent.data.sessionId)
  ui.button('新对话').fire()
  assert.deepEqual(p.data.messages, [])
  await ui.by((n) => n.dataset.prompt === p.data.prompts[0]).fire()
  assert.notEqual(mock.calls.at(-1).data.sessionId, sent.data.sessionId)
  ui.by((n) => n.props['aria-label'] === '返回').fire()
  const returned = await enter(h, 'trends', '芽芽解读')
  assert.equal(returned.data.scene, 'growth')
  assert.match(returned.data.prompts[0], /身高体重|曲线/)
})

test('a pending or failed health check leaves the page usable and is throttled across visits', async (t) => {
  const h = runtime(t), calls = []
  personal(h)
  h.util('family').setForeground(false)
  wx.request = (o) => calls.push(o)
  h.util('cloud').init()
  const page = await enter(h, 'home', '问芽芽')
  page.editDraft(change('今天的记录'))
  assert.equal(page.data.sending, false)
  assert.equal(calls.length, 1)
  const [health] = calls
  assert.equal(health.method, 'GET')
  assert.equal(health.url, harnessBase + '/health')
  assert.equal(health.timeout, 15000)
  assert.equal(health.data, undefined)
  health.fail({ errMsg: 'request:fail timeout' })
  await new Promise(setImmediate)
  assert.equal(page.data.chatError, '')
  assert.equal(page.data.draft, '今天的记录')

  h.tick(44999)
  page.onShow()
  await new Promise(setImmediate)
  assert.equal(calls.length, 1)
  h.tick(1)
  page.onShow()
  await new Promise(setImmediate)
  assert.equal(calls.length, 2)
  calls[1].success({ statusCode: 200 })
  t.mock.method(h.util('agent'), 'journalTarget', () => { throw Error('no journal') })
  h.tick(45000)
  page.onShow()
  await new Promise(setImmediate)
  assert.ok(page.data.contextError)
  assert.equal(calls.length, 2)
})

test('meal photo chat sends one baby and the selected day, renders context badges and commits each proposed card exactly once', async (t) => {
  const h = runtime(t), store = personal(h), date = h.util('date'), catalog = h.util('food-catalog')
  const day = date.shift(date.dateKey(), -1), babyId = store.baby().id
  store.updateDay(day, (d) => {
    d.meals[2] = { time: '12:15', foods: ['小米粥'], status: ['通畅'], photo: 'cloud://existing-photo' }
  })
  store.saveRecord({ type: 'growth', day: date.shift(day, -20), time: '08:00', length: 55 })
  store.saveRecord({ type: 'growth', day: date.dateKey(), time: '08:00', head: 37 })
  store.saveItem({ brand: '家庭', name: '纸尿裤', cat: '纸尿裤', size: 70, unit: '片', remaining: 10, maxWeight: 7 })
  const mock = harness(h, () => ({ message: '请核对三张记录卡。', sessionId: 'meal-thread',
    trace: [{ type: 'tool.call', name: 'internal_journal_tool' }],
    proposedActions: [
      { type: 'meal', fields: { slot: '午餐', foods: ['无糖酸奶', '胡萝卜', '私房小菜'] } },
      { type: 'growth', fields: { weight: 5.2, growthKeys: ['weight'] } },
      { type: 'breast', fields: { way: '吸奶器', side: '双侧', pumpedMl: 130 } }
    ].map((a) => ({ ...a, requiresConfirmation: true, babyId })) }))
  h.app.globalData.day = day
  const p = await enter(h, 'meals', 'AI识餐'), ui = controls(h, p)
  assert.ok(p.data.prompts.some((v) => v.includes('哺乳期')))
  const photos = ['wxfile://plate.png', 'wxfile://package.jpg', 'wxfile://second.gif']
  const encoded = ['iVBORw0KGgo=', '/9j/4A==', 'R0lGODlh']
  wx.chooseMedia = (o) => {
    assert.equal(o.count, 3)
    assert.deepEqual(o.sourceType, ['album', 'camera'])
    o.success({ tempFiles: photos.map((tempFilePath) => ({ tempFilePath })) })
  }
  wx.getFileSystemManager = () => ({
    readFileSync(path, encoding) { assert.equal(encoding, 'base64'); return encoded[photos.indexOf(path)] }
  })
  await ui.by((n) => n.dataset.id === 'meal').fire()
  assert.deepEqual(p.data.messages[0].photos, photos)
  assert.equal(p.data.chatError, '')
  const sent = mock.calls.at(-1)
  assert.equal(sent.url.href, harnessBase + '/api/v1/chat/stream')
  assert.deepEqual(sent.data.images.map((i) => i.dataUrl),
    ['png', 'jpeg', 'gif'].map((mime, i) => 'data:image/' + mime + ';base64,' + encoded[i]))
  const ctx = sent.data.babyContext
  assert.deepEqual([ctx.baby.id, ctx.day, ctx.records.length, ctx.records[0].length], [babyId, day, 1, 55])
  assert.deepEqual(ctx.days[day].meals[2].foods, ['小米粥'])
  assert.equal(ctx.inventory[0].remaining, 10)
  assert.equal(ctx.familyCode, sent.data.familyCode)
  assert.doesNotMatch(JSON.stringify(ctx), /cloud:\/\/|babies|wxfile:|Bearer/)
  assert.doesNotMatch(JSON.stringify(p.data), /data:image\/(?:png|jpeg|gif);base64,/)
  assert.deepEqual(p.data.messages[1].badges, ['DeepSeek V4.1 Flash', '已结合宝宝手记', '已识别附图'])
  assert.ok(!JSON.stringify(p.data).includes('internal_journal_tool'))
  const reply = ui.by((n) => n.props.class === 'message-text')
  assert.equal(reply.props['user-select'], true)
  assert.equal(store.baby().records.length, 2)
  for (let i = 0; i < 3; i++) {
    if (i > 0) ui.by(n => n.dataset.field === 'review' && n.dataset.card === i).fire()
    const button = ui.by((n) => n.dataset.card === i && n.text === '一键记入手记')
    button.fire()
    button.fire()
  }
  assert.equal(ui.all().filter((n) => n.text === '已记入 ✓' && n.props.disabled).length, 3)
  const b = store.baby(), weight = b.records.find((r) => r.weight === 5.2)
  assert.equal(b.records.length, 4)
  assert.deepEqual([weight.length, weight.head, date.dateKey(weight.at)], [undefined, undefined, day])
  assert.deepEqual(b.days[day].meals[2], { time: '12:15', foods: ['小米粥', '无糖酸奶', '胡萝卜', '私房小菜'],
    photo: 'cloud://existing-photo', status: ['通畅'] })
  const pump = b.records.find((r) => r.type === 'breast')
  assert.deepEqual([pump.way, pump.side, pump.pumpedMl, pump.duration], ['吸奶器', '双侧', 130, 0])
  const stats = h.util('records').stats(b, day)
  assert.deepEqual([stats.pumpedMl, stats.pumpedCount, stats.breast, stats.ml], [130, 1, 0, 0])
  p.editDraft(change('再看看今天的记录'))
  await p.send()
  assert.equal(mock.calls.at(-1).data.sessionId, 'meal-thread')
  assert.ok(mock.calls.at(-1).data.babyContext.records.some((r) => r.pumpedMl === 130))
  wx.navigateBack()
  const chips = h.current().data.meals[2].chips
  assert.deepEqual(chips.slice(1).map((c) => c.art), [
    catalog.getFood('无糖酸奶').index, catalog.getFood('胡萝卜').index, catalog.foods.length
  ])
})

test('journal adapter handles the other card types, exact sleep times, timed pumping and formula stock', (t) => {
  const h = runtime(t), s = personal(h), a = h.util('agent'), target = a.journalTarget()
  const write = (type, fields) => a.commitAction(a.journalCard({ type, fields }, target))
  const id = write('inventory', { cat: '奶粉', brand: '样品', name: '配方奶', qty: 2, size: 100, unit: 'g', ratio: 30, scoop: 4.5 })
  write('bottle', { ml: 60, milk: '配方奶', itemId: id })
  write('bottle', { ml: 70 })
  write('breast', { side: '右侧', minutes: 10 })
  write('breast', { way: '吸奶器', side: '左侧', minutes: 12, pumpedMl: 65 })
  write('growth', { head: 35 })
  write('pee', { urine: '清亮' })
  write('poop', { color: '黄金色' })
  write('health', { sub: '量体温', temp: 37.2 })
  write('care', { care: ['抚触'] })
  const start = Date.now() - 10000
  write('sleep', { at: new Date(start).toISOString(), end: start + 1500 })
  write('sleep', { minutes: 25 })
  const b = s.baby()
  assert.equal(b.items[0].remaining, 191)
  const types = b.records.map((r) => r.type).sort()
  assert.deepEqual(types, ['bottle', 'bottle', 'breast', 'breast', 'care', 'growth', 'health', 'pee', 'poop', 'sleep', 'sleep'])
  assert.deepEqual(b.records.filter((r) => r.type === 'sleep').map((r) => r.duration), [1500, 1500000])
  assert.equal(b.records.find((r) => r.type === 'care').bathTemp, undefined)
  assert.equal(b.records.find((r) => r.way === '吸奶器').duration, 720000)
  assert.throws(() => write('breast', { way: '吸奶器', side: '右侧', pumpedMl: 501 }))
  assert.throws(() => write('bottle', { milk: '配方奶', ml: 90, itemId: 'missing' }))
  assert.equal(s.baby().records.length, b.records.length)
})

test('failed sends keep their input on the turn, and a late reply or card cannot write to a different baby', async (t) => {
  const h = runtime(t), s = personal(h), a = h.util('agent')
  let finish
  const mock = harness(h, () => new Promise((resolve) => { finish = resolve }))
  const p = await enter(h, 'home', '问芽芽')
  const target = a.journalTarget(), action = a.journalCard({ type: 'growth', fields: { weight: 5.1 } }, target)
  p.editDraft(change('请记体重'))
  const send = p.send()
  await new Promise(setImmediate)
  assert.ok(mock.calls.at(-1).url.pathname.endsWith('/chat/stream'))
  personal(h, '另一位宝宝')
  finish({ message: '旧会话', sessionId: 'old', proposedActions: [{ type: 'growth', fields: { weight: 5.1 } }] })
  await send
  assert.deepEqual(p.data.messages, [])
  assert.throws(() => a.commitAction(action), /宝宝档案已切换/)
  assert.equal(s.baby().records.length, 0)
  wx.request = (o) => o.fail({ errMsg: 'timeout' })
  p.editDraft(change('重试这条消息'))
  await p.send()
  assert.equal(p.data.draft, '')
  assert.equal(p.data.messages[0].text, '重试这条消息')
  assert.equal(p.data.messages[1].state, 'failed')
  assert.equal(p.data.messages[1].error, '智能助手服务暂未连接，请稍后再试')
  assert.equal(p.data.sending, false)
  await assert.rejects(a.imagePayload(['1.jpg', '2.jpg', '3.jpg', '4.jpg']), /最多/)
})

test('three near-limit photos retain their order and fit within the attachment budget', async (t) => {
  const h = runtime(t), compressed = []
  const data = '/9j/' + 'A'.repeat(6500000)
  wx.getFileSystemManager = () => ({ readFileSync: (path) => path === 'small.jpg' ? '/9j/4A==' : data })
  wx.compressImage = (o) => { compressed.push(o.src); o.success({ tempFilePath: 'small.jpg' }) }
  const images = await h.util('agent').imagePayload(['first.jpg', 'second.jpg', 'third.jpg'])
  assert.deepEqual(compressed, ['first.jpg'])
  assert.equal(images[0].dataUrl, 'data:image/jpeg;base64,/9j/4A==')
  assert.equal(images[1].dataUrl, images[2].dataUrl)
  assert.ok(images.reduce((sum, im) => sum + im.dataUrl.length, 0) < 18 * 1024 * 1024)
})

test('CloudRun uses the WeChat subject across a single 401 refresh and pins the active family', async (t) => {
  const h = runtime(t), store = personal(h), family = h.util('family'), cloud = h.util('cloud')
  connectPg(h, service().client('openid-a'))
  assert.equal(await family.sync(), true)
  const env = cloud.defaultEnv(), code = family.info().familyCode, calls = [], refresh = []
  assert.equal(family.wechatSubject(), 'openid-a')
  assert.notEqual(family.info().member.id, family.wechatSubject())
  wx.login = () => { throw Error('Unexpected login') }
  wx.setStorageSync('anxinya.cloud.pg_session.v1.' + env, { sub: 'openid-a', accessToken: 'old-jwt',
    refreshToken: 'refresh-a', expiresAt: Date.now() + 3600000 })
  wx.request = (o) => {
    if (o.url === harnessBase + '/api/v1/chat') {
      calls.push(o)
      return o.success(calls.length === 1 ? { statusCode: 401 } : { statusCode: 200, data: { message: '你好' } })
    }
    assert.equal(new URL(o.url).pathname, '/auth/v1/token')
    refresh.push(o.data.grant_type)
    o.success({ statusCode: 200, data: { sub: 'openid-a', access_token: 'new-jwt', refresh_token: 'refresh-b', expires_in: 7200 } })
  }
  cloud.init(env)
  const reply = await cloud.callHarness('/api/v1/chat', { data: { message: '你好', activeBabyId: store.baby().id, familyCode: 'OTHER001' } })
  assert.equal(reply.message, '你好')
  assert.deepEqual(refresh, ['refresh_token'])
  assert.deepEqual(calls.map(o => o.header.Authorization), ['Bearer old-jwt', 'Bearer new-jwt'])
  for (const o of calls) {
    assert.equal(o.method, 'POST')
    assert.equal(o.timeout, 120000)
    assert.equal(o.header['Content-Type'], 'application/json')
    assert.equal(o.data.familyCode, code)
  }
  wx.request = (o) => o.success({ statusCode: 403 })
  await assert.rejects(cloud.callHarness('/api/v1/chat'), /当前家庭/)
  assert.equal(refresh.length, 1)
})

test('the assistant rejects anonymous auth and discards an account change during refresh', async (t) => {
  const h = runtime(t); personal(h)
  const cloud = h.util('cloud'), env = cloud.defaultEnv()
  let sent = 0
  wx.request = (o) => {
    if (o.url === harnessBase + '/api/v1/chat') sent++
    o.fail({ errMsg: 'request:fail' })
  }
  cloud.init(env)
  await assert.rejects(cloud.callHarness('/api/v1/chat'), /微信登录/)
  assert.equal(sent, 0)
  await connectedCloud(h)
  wx.login = () => {}
  wx.setStorageSync('anxinya.cloud.pg_session.v1.' + env, { sub: 'openid-a', accessToken: 'user-jwt', refreshToken: 'refresh', expiresAt: Date.now() + 3600000 })
  wx.request = (o) => {
    if (o.url === harnessBase + '/api/v1/chat') {
      sent++
      return o.success({ statusCode: 401 })
    }
    assert.equal(o.url, gateway + '/auth/v1/token')
    o.success({ statusCode: 200, data: { sub: 'second', access_token: 'other-jwt', refresh_token: 'other-refresh' } })
  }
  cloud.init(env)
  await assert.rejects(cloud.callHarness('/api/v1/chat'), /身份已切换/)
  assert.equal(sent, 1)
})

test('chat uses only the whitelisted HTTPS gateway even when wx.cloud is available', async (t) => {
  const h = runtime(t), journal = personal(h)
  wx.cloud = { init: t.mock.fn(), callContainer: t.mock.fn(async () => ({ statusCode: 200, data: {} })) }
  const mock = harness(h)
  const cloud = h.util('cloud'), familyCode = h.util('family').info().familyCode
  const request = { data: { message: '今天的记录', activeBabyId: journal.baby().id } }
  assert.equal((await cloud.callHarness('/api/v1/chat', request)).message, '已收到')
  assert.equal(mock.calls.length, 1)
  const [call] = mock.calls
  assert.equal(call.header.Authorization, 'Bearer fixture-access')
  assert.equal(call.data.familyCode, familyCode)
  assert.equal(call.url.href, harnessBase + '/api/v1/chat')
  assert.equal(wx.cloud.init.mock.callCount(), 0)
  assert.equal(wx.cloud.callContainer.mock.callCount(), 0)
})

test('the first chat waits for family registration on a cold launch', async (t) => {
  const h = runtime(t), family = h.util('family')
  personal(h)
  const mock = harness(h), finishRegistration = holdFamilyRegistration()
  const page = await enter(h, 'home', '问芽芽')
  page.editDraft(change('你好'))
  const turn = page.send()
  await new Promise(setImmediate)
  assert.equal(family.info().connected, false)
  assert.ok(!mock.calls.some((call) => call.method === 'POST'))
  finishRegistration()
  await turn
  assert.equal(family.info().connected, true)
  assert.equal(mock.calls.at(-1).data.familyCode, family.info().familyCode)
  assert.equal(page.data.messages[1].text, '已收到')
})

test('a turn composed before family registration cannot follow a switch to a different family', async (t) => {
  const h = runtime(t), family = h.util('family')
  personal(h)
  const mock = harness(h), finishRegistration = holdFamilyRegistration()
  const switched = assert.rejects(h.util('cloud').callHarness('/api/v1/chat', {
    data: { message: '今天的记录' }
  }), /家庭已切换/)
  await new Promise(setImmediate)
  family.createFamily()
  finishRegistration()
  await switched
  assert.deepEqual(mock.calls, [])
})

test('a cold launch under another WeChat account cannot send the old caregiver’s pending turn', async (t) => {
  const h = runtime(t), backend = service(), family = h.util('family')
  personal(h)
  connectPg(h, backend.client('openid-a'))
  assert.equal(await family.sync(), true)
  const code = family.info().familyCode
  await backend.call('openid-b', 'joinFamily', { familyCode: code, member: { role: '爸爸' } })
  const rebooted = h.reboot(), restored = rebooted.util('family')
  connectPg(rebooted, backend.client('openid-b'))
  const request = wx.request, chats = []
  wx.request = (o) => {
    if (o.url !== harnessBase + '/api/v1/chat') return request(o)
    chats.push(o)
    o.success({ statusCode: 200 })
  }
  assert.equal(restored.wechatSubject(), 'openid-a')
  await assert.rejects(rebooted.util('cloud').callHarness('/api/v1/chat'), /身份已切换/)
  assert.equal(restored.wechatSubject(), 'openid-b')
  assert.equal(restored.info().familyCode, code)
  assert.deepEqual(chats, [])
})

for (const [signal, firstReply] of [
  ['HTTP 503', { statusCode: 503 }],
  ['SERVICE_NOT_READY', { statusCode: 429, data: { code: 'SERVICE_NOT_READY' } }]
]) {
  test('chat retries after 1200 ms when the gateway reports ' + signal, async (t) => {
    const h = runtime(t), cloud = await connectedCloud(h), calls = []
    wx.request = (o) => {
      calls.push(o)
      o.success(calls.length === 1 ? firstReply : { statusCode: 200, data: { message: '已收到' } })
    }
    const turn = cloud.callHarness('/api/v1/chat', { data: { message: '你好' } })
    await new Promise(setImmediate)
    h.tick(1199)
    await new Promise(setImmediate)
    assert.equal(calls.length, 1)
    h.tick(1)
    assert.deepEqual(await turn, { message: '已收到' })
    assert.equal(calls.length, 2)
    assert.equal(calls[1].url, harnessBase + '/api/v1/chat')
    assert.deepEqual(calls[1].data, calls[0].data)
    assert.equal(calls[1].header.Authorization, 'Bearer fixture-access')
  })
}

test('a second cold-start response ends the turn and a family switch cancels a pending retry', async (t) => {
  const h = runtime(t), cloud = await connectedCloud(h), family = h.util('family')
  wx.request = t.mock.fn((o) => o.success({ statusCode: 503, data: { code: 'SERVICE_NOT_READY' } }))
  const exhausted = assert.rejects(cloud.callHarness('/api/v1/chat'), /稍后再试/)
  await new Promise(setImmediate)
  h.tick(1200)
  await exhausted
  assert.equal(wx.request.mock.callCount(), 2)

  const switched = assert.rejects(cloud.callHarness('/api/v1/chat'), /家庭已切换/)
  await new Promise(setImmediate)
  family.createFamily()
  h.tick(1200)
  await switched
  assert.equal(wx.request.mock.callCount(), 3)
})

test('chat never replays a timeout or an ambiguous server failure', async (t) => {
  const h = runtime(t), cloud = await connectedCloud(h)
  for (const respond of [
    (o) => o.fail({ errMsg: 'request:fail timeout' }),
    (o) => o.success({ statusCode: 500 }),
    (o) => o.success({ statusCode: 502 })
  ]) {
    wx.request = t.mock.fn(respond)
    await assert.rejects(cloud.callHarness('/api/v1/chat'), /稍后再试/)
    assert.equal(wx.request.mock.callCount(), 1)
  }
})

test('family AI gate card shows copyable familyCode when aiEnabled is false, handles 403 AI_NOT_ENABLED, and unlocks on refresh', async (t) => {
  const h = runtime(t), family = h.util('family'), cloud = h.util('cloud')
  personal(h)
  const api = service(), client = api.client('openid-a')
  let serverAiEnabled = false
  connectPg(h, {
    ...client,
    async rpc(action, payload) {
      const reply = await client.rpc(action, payload)
      return { ...reply, aiEnabled: serverAiEnabled }
    }
  })
  assert.equal(await family.sync(), true)
  const code = family.code()
  assert.equal(family.isAiEnabled(), false)
  assert.equal(wx.getStorageSync('anxinya.family.ai.' + code), false)

  const page = await enter(h, 'home', '问芽芽'), ui = controls(h, page)
  assert.equal(page.data.aiEnabled, false)
  assert.equal(page.data.familyCode, code)
  assert.ok(ui.all().some((n) => n.text === '芽芽 AI 待开通'))
  assert.ok(ui.all().some((n) => n.text === '当前家庭尚未开启芽芽 AI 助手'))
  assert.ok(ui.all().some((n) => n.text === code))

  ui.button('复制家庭码').fire()
  assert.equal(h.calls.clipboard.at(-1), code)

  await page.send()
  assert.equal(page.data.messages.length, 0)
  assert.match(h.calls.toast.at(-1), /尚未开启/)

  serverAiEnabled = true
  await ui.button('我已开通，刷新状态').fire()
  assert.equal(family.isAiEnabled(), true)
  assert.equal(page.data.aiEnabled, true)
  assert.equal(wx.getStorageSync('anxinya.family.ai.' + code), true)
  assert.ok(!ui.all().some((n) => n.text === '芽芽 AI 待开通'))

  // Server-side 403 AI_NOT_ENABLED revokes cached AI state immediately and re-shows the gate card.
  const baseRequest = wx.request
  wx.request = (o) => {
    if (o.url === harnessBase + '/health') return o.success({ statusCode: 200, data: { ok: true } })
    if (o.url === harnessBase + '/api/v1/chat/stream' || o.url === harnessBase + '/api/v1/chat') {
      const payload = JSON.stringify({ code: 'AI_NOT_ENABLED', error: '当前家庭尚未开通芽芽 AI 权限，请联系管理员在后台开启' })
      return o.success({
        statusCode: 403,
        data: o.responseType === 'arraybuffer' ? new TextEncoder().encode(payload).buffer : JSON.parse(payload)
      })
    }
    return baseRequest(o)
  }
  await assert.rejects(
    cloud.askFamilyAgent({ question: '测试' }),
    (err) => err.code === 'AI_NOT_ENABLED' && /尚未开通/.test(err.message)
  )
  assert.equal(family.isAiEnabled(), false)

  family.setAiEnabled(true, code)
  assert.equal(page.data.aiEnabled, true)
  page.editDraft(change('帮我看看今天奶量'))
  await page.send()
  assert.equal(family.isAiEnabled(), false)
  assert.equal(page.data.aiEnabled, false)
  assert.equal(page.data.messages[1].state, 'failed')
  assert.ok(ui.all().some((n) => n.text === '芽芽 AI 待开通'))
})

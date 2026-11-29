import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, change } from './runtime.mjs'
import { renderer } from './templates.mjs'
import { service, connectPg } from './cloud-runtime.mjs'

function harness(h, chat = () => ({ message: '已收到', sessionId: 'thread' })) {
  const calls = []
  const cloud = h.util('cloud'), env = cloud.defaultEnv()
  wx.login = () => { throw Error('unexpected sign-in') }
  wx.setStorageSync('anxinya.cloud.pg_session.v1.' + env, {
    accessToken: 'wechat-user-a', refreshToken: 'refresh-a', sub: 'openid-a', expiresAt: Date.now() + 3600000
  })
  wx.request = (o) => {
    const url = new URL(o.url)
    calls.push({ url, method: o.method, header: { ...o.header }, data: structuredClone(o.data) })
    if (o.method !== 'POST' || url.pathname !== '/api/v1/chat') {
      o.fail({ errMsg: 'unexpected request' })
      return
    }
    Promise.resolve(chat(o.data)).then((data) => o.success({ statusCode: 200, data }))
  }
  cloud.init(env)
  return { calls }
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
  controls(h, source).button(text).fire()
  const p = h.current()
  assert.equal(p.route, 'pages/agent/index')
  return p
}

test('the family assistant opens without network access and offers only journal conversation controls', async (t) => {
  const h = runtime(t), store = personal(h), mock = harness(h)
  const p = await enter(h, 'home', '芽芽AI'), ui = controls(h, p)
  assert.deepEqual(mock.calls, [])
  assert.equal(p.data.babyName, store.baby().name)
  assert.ok(ui.all().some((n) => n.text === '芽芽智能助手'))
  assert.equal(ui.all().filter((n) => n.tag === 'button' && n.text === '新对话').length, 1)
  const forbidden = /provider|model|settings|endpoint|token|skills|mcp|harness|kimi|glm|minimax|deepseek|loom|模型|自进化|回滚|连通测试/i
  assert.doesNotMatch(JSON.stringify(p.data), forbidden)
  assert.doesNotMatch(ui.all().map((n) => [n.text, n.props.placeholder, n.props['aria-label']].join(' ')).join(' '), forbidden)
  assert.deepEqual([...p.data.prompts].sort(), ['分析今日喂养与睡眠', '拍照识别这顿月子餐并入账', '解读宝宝生长曲线', '吸奶器与亲喂怎么安排'].sort())
  await ui.by((n) => n.dataset.prompt === '分析今日喂养与睡眠').fire()
  assert.equal(mock.calls.length, 1)
  const sent = mock.calls[0]
  assert.equal(sent.url.href, 'https://<your-cloudrun-domain>/api/v1/chat')
  assert.deepEqual(Object.keys(sent.data).sort(), ['activeBabyId', 'babyContext', 'day', 'familyCode', 'images', 'message', 'sessionId'])
  assert.equal(sent.header.Authorization, 'Bearer wechat-user-a')
  assert.equal(sent.data.familyCode, h.util('family').info().familyCode)
  assert.equal(sent.data.activeBabyId, store.baby().id)
  assert.ok(sent.data.sessionId)
  ui.button('新对话').fire()
  assert.deepEqual(p.data.messages, [])
  await ui.by((n) => n.dataset.prompt === '分析今日喂养与睡眠').fire()
  assert.notEqual(mock.calls[1].data.sessionId, sent.data.sessionId)
  ui.button('‹ 返回').fire()
  const returned = await enter(h, 'trends', 'AI 解读曲线')
  assert.equal(returned.data.draft, '解读宝宝生长曲线')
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
  const p = await enter(h, 'meals', 'AI 识餐/营养'), ui = controls(h, p)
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
  await ui.by((n) => n.dataset.prompt === '拍照识别这顿月子餐并入账').fire()
  assert.deepEqual(p.data.photos, photos)
  assert.equal(mock.calls.some((c) => c.url.pathname.endsWith('/chat')), false)
  await ui.button('发送').fire()
  assert.equal(p.data.chatError, '')
  const sent = mock.calls.at(-1)
  assert.equal(sent.url.pathname, '/api/v1/chat')
  assert.deepEqual(sent.data.images.map((i) => i.dataUrl),
    ['png', 'jpeg', 'gif'].map((mime, i) => 'data:image/' + mime + ';base64,' + encoded[i]))
  const ctx = sent.data.babyContext
  assert.deepEqual([ctx.baby.id, ctx.day, ctx.records.length, ctx.records[0].length], [babyId, day, 1, 55])
  assert.deepEqual(ctx.days[day].meals[2].foods, ['小米粥'])
  assert.equal(ctx.inventory[0].remaining, 10)
  assert.equal(ctx.familyCode, sent.data.familyCode)
  assert.doesNotMatch(JSON.stringify(ctx), /cloud:\/\/|babies|wxfile:|Bearer/)
  assert.ok(!JSON.stringify(p.data).includes(';base64,'))
  assert.deepEqual(p.data.messages[1].badges, ['已结合宝宝手记', '已识别附图'])
  assert.ok(!JSON.stringify(p.data).includes('internal_journal_tool'))
  const reply = ui.by((n) => n.props.class === 'message-text' && n.text === p.data.messages[1].text)
  assert.equal(reply.props['user-select'], true)
  assert.equal(store.baby().records.length, 2)
  for (let i = 0; i < 3; i++) {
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

test('failed sends keep the draft, and a late reply or card cannot write to a different baby', async (t) => {
  const h = runtime(t), s = personal(h), a = h.util('agent')
  let finish
  const mock = harness(h, () => new Promise((resolve) => { finish = resolve }))
  const p = await enter(h, 'home', '芽芽AI')
  const target = a.journalTarget(), action = a.journalCard({ type: 'growth', fields: { weight: 5.1 } }, target)
  p.editDraft(change('请记体重'))
  const send = p.send()
  await new Promise(setImmediate)
  assert.ok(mock.calls.at(-1).url.pathname.endsWith('/chat'))
  personal(h, '另一位宝宝')
  finish({ message: '旧会话', sessionId: 'old', proposedActions: [{ type: 'growth', fields: { weight: 5.1 } }] })
  await send
  assert.deepEqual(p.data.messages, [])
  assert.throws(() => a.commitAction(action), /宝宝档案已切换/)
  assert.equal(s.baby().records.length, 0)
  wx.request = (o) => o.fail({ errMsg: 'timeout' })
  p.editDraft(change('重试这条消息'))
  await p.send()
  assert.equal(p.data.draft, '重试这条消息')
  assert.equal(p.data.chatError, '智能助手服务暂未连接，请稍后再试')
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
  const env = cloud.defaultEnv(), code = family.info().familyCode, calls = [], init = [], refresh = []
  assert.equal(family.wechatSubject(), 'openid-a')
  assert.notEqual(family.info().member.id, family.wechatSubject())
  wx.cloud = { init: (options) => init.push(options), async callContainer(options) {
    calls.push(options)
    return calls.length === 1 ? { statusCode: 401 } : { statusCode: 200, data: { message: '你好' } }
  } }
  wx.login = () => { throw Error('Unexpected login') }
  wx.setStorageSync('anxinya.cloud.pg_session.v1.' + env, { sub: 'openid-a', accessToken: 'old-jwt',
    refreshToken: 'refresh-a', expiresAt: Date.now() + 3600000 })
  wx.request = (o) => {
    assert.equal(new URL(o.url).pathname, '/auth/v1/token')
    refresh.push(o.data.grant_type)
    o.success({ statusCode: 200, data: { sub: 'openid-a', access_token: 'new-jwt', refresh_token: 'refresh-b', expires_in: 7200 } })
  }
  cloud.init(env)
  const reply = await cloud.callHarness('/api/v1/chat', { data: { message: '你好', activeBabyId: store.baby().id, familyCode: 'OTHER001' } })
  assert.equal(reply.message, '你好')
  assert.deepEqual(init, [{ env, traceUser: true }])
  assert.deepEqual(refresh, ['refresh_token'])
  assert.deepEqual(calls.map(o => o.header.Authorization), ['Bearer old-jwt', 'Bearer new-jwt'])
  for (const o of calls) {
    assert.deepEqual(o.config, { env })
    assert.equal(o.header['X-WX-SERVICE'], 'anxinya-harness')
    assert.equal(o.header['Content-Type'], 'application/json')
    assert.equal(o.path, '/api/v1/chat')
    assert.equal(o.data.familyCode, code)
  }
  wx.cloud.callContainer = async () => ({ statusCode: 403 })
  await assert.rejects(cloud.callHarness('/api/v1/chat'), /当前家庭/)
  assert.equal(refresh.length, 1)
})

test('the assistant rejects anonymous auth and discards an account change during refresh', async (t) => {
  const h = runtime(t); personal(h)
  const cloud = h.util('cloud'), env = cloud.defaultEnv()
  let sent = 0
  wx.cloud = { init() {}, async callContainer() { sent++; return { statusCode: 401 } } }
  wx.request = () => { throw Error('unexpected request') }
  cloud.init(env)
  await assert.rejects(cloud.callHarness('/api/v1/chat'), /微信登录/)
  assert.equal(sent, 0)
  wx.login = () => {}
  wx.setStorageSync('anxinya.cloud.pg_session.v1.' + env, { sub: 'first', accessToken: 'user-jwt', refreshToken: 'refresh', expiresAt: Date.now() + 3600000 })
  wx.request = (o) => o.success({ statusCode: 200, data: { sub: 'second', access_token: 'other-jwt', refresh_token: 'other-refresh' } })
  cloud.init(env)
  await assert.rejects(cloud.callHarness('/api/v1/chat'), /身份已切换/)
  assert.equal(sent, 1)
})

test('an unavailable native interface uses authenticated HTTPS once, while an ambiguous delivery failure is not replayed', async (t) => {
  const h = runtime(t), journal = personal(h), mock = harness(h)
  const cloud = h.util('cloud'), familyCode = h.util('family').info().familyCode
  const request = { data: { message: '今天的记录', activeBabyId: journal.baby().id } }
  wx.cloud = { callContainer: async () => { throw Error('callContainer not supported') } }
  assert.equal((await cloud.callHarness('/api/v1/chat', request)).message, '已收到')
  assert.equal(mock.calls.length, 1)
  const [call] = mock.calls
  assert.equal(call.header.Authorization, 'Bearer wechat-user-a')
  assert.equal(call.data.familyCode, familyCode)
  assert.equal(call.url.host, '<your-cloudrun-domain>')
  wx.cloud.callContainer = async () => { throw Error('cloud.callContainer:fail Error: errCode: -501000 | errMsg: Invalid host.') }
  assert.equal((await cloud.callHarness('/api/v1/chat', request)).message, '已收到')
  assert.equal(mock.calls.length, 2)
  wx.cloud.callContainer = async () => { throw Error('request timeout') }
  await assert.rejects(cloud.callHarness('/api/v1/chat', request), /稍后再试/)
  assert.equal(mock.calls.length, 2)
})

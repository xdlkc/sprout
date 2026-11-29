import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change } from './runtime.mjs'
import { renderer } from './templates.mjs'

const health = { ok: true, service: 'anxinya-harness', runtime: 'rust' }
function harness(chat = () => ({ message: '已收到', sessionId: 'thread' })) {
  const calls = []
  const profiles = [
    ['kimi', 'Kimi', 'kimi/k3.1-pro'], ['glm', 'GLM', 'glm/glm-5.3'],
    ['minimax', 'MiniMax', 'minimax/MiniMax-M3.1-Flash'], ['deepseek', 'DeepSeek', 'deepseek/deepseek-v4-pro']
  ]
  const config = { defaultProvider: 'kimi', defaultModel: profiles[0][2], providers: profiles.map(([id, name, model]) => ({
    id, name: 'Loom · ' + name, defaultModel: model, enabled: true, models: [{ id: model }]
  })) }
  const ledger = [{ id: 8, target: 'prompts/guidance.md', status: 'applied', reason: '家长更正', created_at: '2026-06-14' }]
  async function respond(path, o) {
    switch (o.method + ' ' + path) {
      case 'GET /health': return health
      case 'GET /api/v1/providers': return config
      case 'PUT /api/v1/providers/config': return Object.assign(config, o.data)
      case 'POST /api/v1/providers/sync-loom':
        config.providers[1].models.push({ id: 'glm/glm-5.3-flash' })
        return config
      case 'POST /api/v1/providers/ping': return { ok: true, latencyMs: 17 }
      case 'GET /api/v1/skills': return [{ name: 'infant-care-routines', version: '1.1', description: '照护记录' }]
      case 'GET /api/v1/skills/infant-care-routines': return { name: 'infant-care-routines', content: '# 乳儿日常照护' }
      case 'GET /api/v1/memory': return { 'USER.md': '照护偏好', 'MEMORY.md': '家庭记录' }
      case 'GET /api/v1/memory/search': return [{ role: 'user', summary: '昨晚吸奶' }]
      case 'GET /api/v1/evolution': return ledger
      case 'POST /api/v1/evolution/8/rollback':
        ledger.unshift({ id: 9, target: ledger[0].target, status: 'rolled_back', rollback_of: 8 })
        return ledger[0]
      case 'POST /api/v1/chat': return chat(o.data)
      default: throw Error('unexpected request ' + path)
    }
  }
  wx.request = (o) => {
    const url = new URL(o.url)
    calls.push({ url, method: o.method, header: { ...o.header }, data: structuredClone(o.data) })
    respond(url.pathname, o).then((data) => o.success({ statusCode: 200, data: structuredClone(data) }),
      (e) => o.success({ statusCode: 502, data: { error: e.message } }))
  }
  return { calls, config, profiles }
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
  await p.connect()
  assert.equal(p.data.connected, true)
  return p
}

test('native settings switch all Loom profiles and models, ping, read skills and memory, and roll back a revision', async (t) => {
  const h = runtime(t)
  personal(h)
  const mock = harness()
  const p = await enter(h, 'home', '芽芽AI'), ui = controls(h, p)
  assert.equal(p.data.providerLabel, 'Loom · Kimi (k3.1-pro)')
  ui.by((n) => n.props['aria-label'] === '模型与 Harness 配置').fire()
  ui.by((n) => n.dataset.field === 'endpointDraft').fire('input', { value: 'http://192.168.1.12:4399/' })
  ui.by((n) => n.dataset.field === 'tokenDraft').fire('input', { value: 'local-test-token' })
  await ui.button('保存并连接').fire()
  for (const [id, name, model] of mock.profiles) {
    await ui.button(name).fire()
    assert.deepEqual([p.data.provider, p.data.model], [id, model])
    assert.equal(mock.calls.at(-1).method, 'PUT')
  }
  await ui.button('同步 Loom 模型').fire()
  await ui.button('GLM').fire()
  await ui.button('glm-5.3-flash').fire()
  await ui.button('连通测试').fire()
  assert.deepEqual(mock.calls.at(-1).data, { provider: 'glm', model: 'glm/glm-5.3-flash' })
  assert.match(p.data.feedback, /17 ms/)
  await ui.button('Skills').fire()
  await ui.by((n) => n.dataset.name === 'infant-care-routines').fire()
  assert.match(p.data.skillDoc.content, /乳儿日常照护/)
  await ui.button('记忆').fire()
  assert.deepEqual(p.data.memoryDocs.map((d) => d.content), ['照护偏好', '家庭记录'])
  ui.by((n) => n.props.placeholder === '搜索 Hermes 记忆').fire('input', { value: '吸奶 & 饮食' })
  await ui.button('搜索').fire()
  assert.equal(mock.calls.at(-1).url.searchParams.get('q'), '吸奶 & 饮食')
  assert.equal(p.data.hits[0].summary, '昨晚吸奶')
  await ui.button('自进化').fire()
  await ui.button('回滚').fire()
  assert.equal(ui.all().some((n) => n.text === '回滚'), false)
  assert.equal(p.data.revisions.find((r) => r.id === 8).status, '已回滚')
  const LAN = mock.calls.filter((c) => c.url.hostname === '192.168.1.12')
  assert.ok(LAN.length > 12 && LAN.every((c) => c.header.Authorization === 'Bearer local-test-token'))
  assert.ok(LAN.every((c) => !c.url.href.includes('local-test-token')))
  wx.navigateBack()
  const returned = await enter(h, 'trends', 'AI 解读曲线')
  assert.equal(returned.data.draft, '解读宝宝生长曲线')
  assert.equal(returned.data.providerLabel, 'Loom · GLM (glm-5.3-flash)')
  assert.equal(mock.calls.at(-1).header.Authorization, 'Bearer local-test-token')
})

test('meal photo chat sends one baby and the selected day, renders trace and commits each proposed card exactly once', async (t) => {
  const h = runtime(t), store = personal(h), date = h.util('date'), catalog = h.util('food-catalog')
  const day = date.shift(date.dateKey(), -1), babyId = store.baby().id
  store.updateDay(day, (d) => {
    d.meals[2] = { time: '12:15', foods: ['小米粥'], status: ['通畅'], photo: 'cloud://existing-photo' }
  })
  store.saveRecord({ type: 'growth', day: date.shift(day, -20), time: '08:00', length: 55 })
  store.saveRecord({ type: 'growth', day: date.dateKey(), time: '08:00', head: 37 })
  store.saveItem({ brand: '家庭', name: '纸尿裤', cat: '纸尿裤', size: 70, unit: '片', remaining: 10, maxWeight: 7 })
  const trace = [
    { type: 'vision.routed', model: 'kimi/k3.1-pro' },
    ...['baby_context_analyze', 'skill_view', 'memory_search', 'mcp__care__read', 'propose_journal_entry']
      .map((name) => ({ type: 'tool.call', name })),
    { type: 'tool.result', name: 'skill_view', skill: 'postpartum-diet-lactation', isError: false },
    { type: 'tool.call', name: 'baby_context_analyze' }
  ]
  const mock = harness(() => ({ message: '请核对三张记录卡。', sessionId: 'meal-thread', trace,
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
  assert.doesNotMatch(JSON.stringify(ctx), /cloud:\/\/|familyCode|babies|wxfile:|Bearer/)
  assert.ok(!JSON.stringify(p.data).includes(';base64,'))
  assert.deepEqual(p.data.messages[1].badges, ['vision.routed · kimi/k3.1-pro', 'baby_context_analyze',
    'skill_view', 'memory_search', 'mcp__care__read', 'propose_journal_entry', 'Skill · postpartum-diet-lactation'])
  assert.ok(ui.all().some((n) => n.text === 'Skill · postpartum-diet-lactation'))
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
  const mock = harness(() => new Promise((resolve) => { finish = resolve }))
  const p = await enter(h, 'home', '芽芽AI')
  const target = a.journalTarget(), action = a.journalCard({ type: 'growth', fields: { weight: 5.1 } }, target)
  p.editDraft(change('请记体重'))
  const send = p.send()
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
  assert.match(p.data.chatError, /无法连接/)
  assert.equal(p.data.connected, false)
  assert.equal(p.data.sending, false)
  await assert.rejects(a.imagePayload(['1.jpg', '2.jpg', '3.jpg', '4.jpg']), /最多/)
  assert.throws(() => a.saveConnection('ftp://localhost/path', ''), /Harness 地址/)
})

test('three near-limit photos retain their order and fit through the local gateway', async (t) => {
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

import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change } from './runtime.mjs'
import { renderer } from './templates.mjs'
import { service, connectPg, testHarnessUrl as endpoint } from './cloud-runtime.mjs'

const flush = () => new Promise(setImmediate)
const frame = (kind, data) => 'event: ' + kind + '\r\ndata: ' + JSON.stringify(data) + '\r\n\r\n'
const bytes = (s) => new TextEncoder().encode(s)
async function live(h) {
  const family = h.util('family')
  family.setForeground(false)
  connectPg(h, service().client('openid-a'))
  assert.equal(await family.sync(), true)
  const requests = []
  wx.canIUse = () => false // iOS still delivers native chunks.
  wx.request = (o) => {
    if (o.method === 'GET' && o.url === endpoint + '/health') return o.success({ statusCode: 200 })
    assert.ok([endpoint + '/api/v1/chat/stream', endpoint + '/api/v1/chat'].includes(o.url))
    assert.equal(o.header.Authorization, 'Bearer fixture-access')
    const task = { o, aborted: 0, onChunkReceived(cb) { this.onChunk = cb },
      abort() { this.aborted++; o.fail({ errMsg: 'request:fail abort' }) },
      emit(kind, data) { this.onChunk({ data: bytes(frame(kind, data)).buffer }) },
      finish(data) { this.emit('done', data); o.success({ statusCode: 200, data: new ArrayBuffer(0) }) } }
    requests.push(task)
    return task
  }
  return requests
}

test('SSE assembles every UTF-8/CRLF boundary, ignores trace/unsafe statuses and works on JSCore without TextDecoder', (t) => {
  const h = runtime(t), { reader } = h.util('agent-stream'), old = globalThis.TextDecoder
  t.after(() => { globalThis.TextDecoder = old })
  const source = ': keepalive\r\n\r\n' + frame('status', { stage: 'journal' }) +
    frame('status', { stage: 'secret provider' }) + frame('tool.call', { text: 'private' }) +
    frame('status', { stage: 'thinking' }) + frame('reasoning', { text: '看看手记🌱' }) +
    'event: delta\r\ndata: {\r\ndata: "text":"芽🌱奶量"}\r\n\r\n' +
    frame('done', { message: '芽🌱奶量' }).trimEnd()
  const wire = bytes(source)
  for (const decoder of [old, undefined]) {
    globalThis.TextDecoder = decoder
    for (const width of [1, 2, 5, 17, wire.length]) {
      const deltas = [], statuses = [], reasoning = []
      const s = reader({ delta: (v) => deltas.push(v), status: (v) => statuses.push(v), reasoning: (v) => reasoning.push(v) })
      for (let i = 0; i < wire.length; i += width) s.push(wire.subarray(i, i + width))
      assert.deepEqual(s.finish(), { message: '芽🌱奶量' })
      assert.deepEqual(deltas, ['芽🌱奶量'])
      assert.deepEqual(reasoning, ['看看手记🌱'])
      assert.deepEqual(statuses, ['正在结合宝宝手记…', '正在深度思考…'])
    }
  }
  assert.deepEqual(reader().finish(bytes('{"message":"缓冲结果"}')), { message: '缓冲结果' })
  assert.throws(() => reader().finish(frame('delta', { text: '未结束' })), /中断/)
  assert.throws(() => reader().finish(frame('error', { error: 'internal details' })), /中断/)
})

test('optimistic text, coalesced live deltas, scroll anchoring, Stop and retry all use the same bubble', async (t) => {
  const h = runtime(t)
  personal(h)
  const requests = await live(h), p = h.show('agent')
  p.editDraft(change('下一顿怎么安排？'))
  const send = p.send()
  assert.deepEqual([p.data.messages.length, p.data.draft, p.data.messages[0].text, p.data.messages[1].stage],
    [2, '', '下一顿怎么安排？', '正在结合宝宝手记…'])
  const userId = p.data.messages[0].id, replyId = p.data.messages[1].id
  await flush()
  const task = requests[0]
  assert.equal(task.o.enableChunked, true)
  assert.equal(task.o.url, endpoint + '/api/v1/chat/stream')
  task.emit('status', { stage: 'writing' })
  task.emit('delta', { text: '**已' })
  task.emit('delta', { text: '记** 120' })
  assert.deepEqual(p.data.messages[1].blocks, [])
  h.tick(72)
  assert.equal(p.data.messages[1].stage, '正在生成建议…')
  assert.deepEqual(p.data.messages[1].blocks[0].spans[0], { key: 0, text: '已记', bold: true })
  p._viewport = 400
  p.scroll({ detail: { scrollTop: 500, scrollHeight: 900 } })
  p.scroll({ detail: { scrollTop: 150, scrollHeight: 900 } })
  const anchor = p.data.scrollTo
  task.emit('delta', { text: ' ml' })
  h.tick(72)
  assert.equal(p.data.scrollTo, anchor)
  assert.equal(p.data.away, true)
  p.jumpToLatest()
  assert.equal(p.data.away, false)
  p.editDraft(change('给下一轮的草稿'))
  p.stop()
  await send
  assert.equal(task.aborted, 1)
  assert.equal(p.data.messages[1].state, 'stopped')
  assert.equal(p.data.messages[1].text, '**已记** 120 ml')
  const retry = p.retry(tap({ message: 1 }))
  await flush()
  task.emit('delta', { text: '迟到的文本' })
  requests[1].finish({ message: '### 喂养\n- **已记** 120 ml', followUps: ['下一顿呢？', '还有什么记录？'] })
  await retry
  assert.deepEqual(p.data.messages.map((m) => m.id), [userId, replyId])
  assert.deepEqual(requests[1].o.data, task.o.data)
  assert.equal(p.data.draft, '给下一轮的草稿')
  assert.equal(p.data.messages[1].state, 'done')
  p.copyReply(tap({ message: 1 }))
  assert.equal(h.calls.clipboard.at(-1), '喂养\n• 已记 120 ml')
  const view = renderer(h)
  const follow = view.find(p, (n) => n.props.class === 'follow-up' && n.text === '下一顿呢？').fire()
  await flush()
  assert.equal(requests[2].o.data.message, '下一顿呢？')
  requests[2].finish({ message: '新回复' })
  await follow
  assert.equal(view.render(p).filter((n) => n.props.class === 'follow-up').length, 2)
})

test('legacy and buffered runtimes finish once, and partial transport failures stay retryable', async (t) => {
  const h = runtime(t)
  personal(h)
  await live(h)
  const cloud = h.util('cloud'), calls = []
  let response
  wx.request = (o) => { calls.push(o); return response(o) }
  async function chat() {
    const op = cloud.streamHarness({ message: '你好' })
    return op.promise
  }
  wx.canIUse = () => false
  response = (o) => o.success({ statusCode: 200, data: { message: '旧版 JSON' } })
  assert.equal((await chat()).message, '旧版 JSON')
  assert.equal(calls.at(-1).url, endpoint + '/api/v1/chat/stream')
  wx.canIUse = undefined
  response = (o) => o.success({ statusCode: 200, data: bytes(frame('delta', { text: '你好' }) + frame('done', { message: '你好' })).buffer })
  assert.equal((await chat()).message, '你好')
  assert.equal(calls.at(-1).enableChunked, true)
  response = (o) => o.success(o.enableChunked ? { statusCode: 405 } : { statusCode: 200, data: { message: '回退' } })
  assert.equal((await chat()).message, '回退')
  assert.equal(calls.length, 4)
  response = (o) => o.success({ statusCode: 200, data: frame('delta', { text: '一半' }) })
  await assert.rejects(chat(), /中断/)
  assert.equal(calls.length, 5)
  response = (o) => o.enableChunked ? o.fail({ errMsg: 'request:fail enableChunked is not supported' })
    : o.success({ statusCode: 200, data: { message: '旧设备' } })
  assert.equal((await chat()).message, '旧设备')
  assert.equal((await chat()).message, '旧设备')
  assert.deepEqual(calls.slice(5).map((o) => o.url.slice(endpoint.length)),
    ['/api/v1/chat/stream', '/api/v1/chat/jobs', '/api/v1/chat/jobs'])
})

test('cleartext http:// real-device chat streams via /api/v1/chat/jobs, supports stop-cancel and 404 fallback, while DevTools keeps SSE', async (t) => {
  const httpConfig = {
    envId: 'sprout-http-test',
    baseUrl: 'http://127.0.0.1:19080',
    bucket: 'anxinya',
    cloudRunService: 'anxinya-harness',
    wxProviderId: 'wx0000000000000001',
    publishableKey: 'pk_test_sprout_anonymous_client_key'
  }
  const httpEndpoint = httpConfig.baseUrl + '/v1/cloudrun/' + httpConfig.cloudRunService

  // 1. Real iOS/Android device over cleartext http:// streams status, reasoning, delta, and done via HTTP long-poll jobs.
  const hPhone = runtime(t, { cloudConfig: httpConfig })
  personal(hPhone)
  const familyPhone = hPhone.util('family'), cloudPhone = hPhone.util('cloud')
  familyPhone.setForeground(false)
  const client = service().client('openid-a')
  wx.setStorageSync('anxinya.cloud.pg_session.v1.' + httpConfig.envId, {
    accessToken: 'fixture-access', refreshToken: 'fixture-refresh', sub: 'openid-a', expiresAt: Date.now() + 3600000
  })
  wx.login = ({ success }) => success({ code: 'fixture-code' })
  wx.request = (request) => {
    const payload = request.data.payload
    const action = ['getFamilyState', 'saveFamilySnapshot'].includes(payload.action) ? 'syncFamily' : payload.action
    Promise.resolve(client.rpc(action, payload)).then(
      (reply) => request.success({ statusCode: 200, data: { ...reply, mediaFiles: [] } }),
      request.fail
    )
  }
  cloudPhone.init()
  assert.equal(await familyPhone.sync(), true)
  wx.getDeviceInfo = () => ({ platform: 'ios' })

  const page = hPhone.show('agent'), view = renderer(hPhone)
  const babyId = hPhone.util('store').baby().id
  const phoneCalls = []
  let pollResolve = null
  wx.request = (o) => {
    phoneCalls.push(o)
    if (o.url === httpEndpoint + '/health') return o.success({ statusCode: 200, data: { ok: true } })
    if (o.url === httpEndpoint + '/api/v1/chat/jobs' && o.method === 'POST') {
      return o.success({ statusCode: 200, data: { jobId: 'job-http-1' } })
    }
    if (o.url.startsWith(httpEndpoint + '/api/v1/chat/jobs/job-http-1?')) {
      const after = Number(new URL(o.url).searchParams.get('after') || 0)
      if (after === 0) {
        return o.success({
          statusCode: 200,
          data: {
            jobId: 'job-http-1',
            cursor: 2,
            finished: false,
            events: [
              { seq: 1, event: 'status', data: { stage: 'thinking' } },
              { seq: 2, event: 'reasoning', data: { text: '先核对今日瓶喂与尿布记录。' } }
            ]
          }
        })
      }
      pollResolve = () => o.success({
        statusCode: 200,
        data: {
          jobId: 'job-http-1',
          cursor: 4,
          finished: true,
          events: [
            { seq: 3, event: 'delta', data: { text: '已帮你拟好' } },
            {
              seq: 4,
              event: 'done',
              data: {
                sessionId: 'http-ios-session',
                reasoning: '先核对今日瓶喂与尿布记录。',
                message: '已帮你拟好瓶喂记录卡。',
                provider: 'deepseek',
                model: 'deepseek-v4.1-flash',
                proposedActions: [{ type: 'bottle', title: '配方奶 120 ml', fields: { ml: 120, milk: '配方奶' }, babyId }],
                followUps: ['下一觉前看哪些信号？', '今天一共记了多少奶？']
              }
            }
          ]
        }
      })
      return { abort() {} }
    }
    o.fail({ errMsg: 'unexpected request: ' + o.url })
  }
  page.editDraft(change('刚喝了120ml奶粉'))
  const sendPromise = page.send()
  await flush()
  hPhone.tick(72)
  // Live thinking hides raw reasoning text and shows a compact cycling indicator until reply arrives
  const midMsg = page.data.messages.at(-1)
  assert.equal(midMsg.state, 'pending')
  assert.equal(midMsg.reasoning, '先核对今日瓶喂与尿布记录。')
  assert.equal(midMsg.reasoningOpen, false)
  assert.equal(view.find(page, (n) => n.props.class === 'thinking-live-label').text, '思考中')
  assert.equal(Boolean(midMsg.thinkingDots), true)
  assert.equal(view.render(page).some((n) => n.props.class === 'reasoning-text'), false)
  pollResolve()
  await sendPromise
  const doneMsg = page.data.messages.at(-1)
  assert.equal(doneMsg.state, 'done')
  assert.equal(doneMsg.reasoning, '先核对今日瓶喂与尿布记录。')
  assert.equal(doneMsg.reasoningOpen, false)
  assert.equal(doneMsg.text, '已帮你拟好瓶喂记录卡。')
  assert.equal(doneMsg.actions.length, 1)
  assert.equal(doneMsg.actions[0].fields.ml, 120)
  assert.deepEqual(doneMsg.followUps, ['下一觉前看哪些信号？', '今天一共记了多少奶？'])
  assert.equal(doneMsg.badges[0], 'DeepSeek V4.1 Flash')
  assert.equal(view.find(page, (n) => n.props.class === 'reasoning-header').text, '已思考完成 ▾')
  assert.equal(phoneCalls.some((c) => c.enableChunked), false)

  // 1b. Large delta burst over HTTP polls reveals smoothly across 36ms frames and flushes cleanly on stop.
  let burstPoll = null
  const burstText = '宝宝今天上午喝奶很规律，精神也不错，下午记得多留意一下排便和午睡时间哦。'
  wx.request = (o) => {
    if (o.url === httpEndpoint + '/api/v1/chat/jobs' && o.method === 'POST') {
      return o.success({ statusCode: 200, data: { jobId: 'job-burst-1' } })
    }
    if (o.url === httpEndpoint + '/api/v1/chat/jobs/job-burst-1/cancel' && o.method === 'POST') {
      return o.success({ statusCode: 200, data: { canceled: true } })
    }
    if (o.url.startsWith(httpEndpoint + '/api/v1/chat/jobs/job-burst-1?')) {
      const after = Number(new URL(o.url).searchParams.get('after') || 0)
      if (after === 0) {
        return o.success({
          statusCode: 200,
          data: {
            jobId: 'job-burst-1',
            cursor: 1,
            finished: false,
            events: [{ seq: 1, event: 'delta', data: { text: burstText } }]
          }
        })
      }
      burstPoll = { abort() { o.fail({ errMsg: 'request:fail abort' }) } }
      return burstPoll
    }
    o.success({ statusCode: 200, data: { ok: true } })
  }
  page.editDraft(change('今天喝奶怎么样'))
  const burstSend = page.send()
  await flush()
  hPhone.tick(36)
  const frame1 = page.data.messages.at(-1).text
  assert.ok(frame1.length > 0 && frame1.length < burstText.length, 'should reveal partial frame smoothly: ' + frame1)
  hPhone.tick(36)
  const frame2 = page.data.messages.at(-1).text
  assert.ok(frame2.length > frame1.length && frame2.length < burstText.length, 'should continue advancing on next frame')
  assert.equal(burstText.startsWith(frame2), true)
  page.stop()
  await burstSend
  await flush()
  assert.equal(page.data.messages.at(-1).text, burstText)
  assert.equal(page.data.messages.at(-1).state, 'stopped')

  // 2. Stopping mid-poll aborts the request and calls /api/v1/chat/jobs/{id}/cancel.
  const cancelCalls = []
  let pollAborted = false
  wx.request = (o) => {
    cancelCalls.push(o)
    if (o.url === httpEndpoint + '/api/v1/chat/jobs' && o.method === 'POST') {
      return o.success({ statusCode: 200, data: { jobId: 'job-stop-2' } })
    }
    if (o.url === httpEndpoint + '/api/v1/chat/jobs/job-stop-2/cancel' && o.method === 'POST') {
      return o.success({ statusCode: 200, data: { canceled: true } })
    }
    if (o.url.startsWith(httpEndpoint + '/api/v1/chat/jobs/job-stop-2?')) {
      return { abort() { pollAborted = true; o.fail({ errMsg: 'request:fail abort' }) } }
    }
    o.success({ statusCode: 200, data: { ok: true } })
  }
  page.editDraft(change('中途停止'))
  const stopSend = page.send()
  await flush()
  page.stop()
  await stopSend
  await flush()
  assert.equal(pollAborted, true)
  assert.equal(page.data.messages.at(-1).state, 'stopped')
  assert.ok(cancelCalls.some((c) => c.url === httpEndpoint + '/api/v1/chat/jobs/job-stop-2/cancel'))

  // 3. Older server returning 404 for /api/v1/chat/jobs falls back transparently to /api/v1/chat.
  const fallbackCalls = []
  wx.request = (o) => {
    fallbackCalls.push(o)
    if (o.url === httpEndpoint + '/api/v1/chat/jobs') return o.success({ statusCode: 404, data: {} })
    o.success({ statusCode: 200, data: { message: '旧服务直连回复', reasoning: '旧服务思考' } })
  }
  const fallbackReply = await cloudPhone.streamHarness({ message: '你好' }).promise
  assert.equal(fallbackReply.message, '旧服务直连回复')
  assert.equal(fallbackReply.reasoning, '旧服务思考')
  assert.deepEqual(fallbackCalls.map((c) => c.url.slice(httpEndpoint.length)), ['/api/v1/chat/jobs', '/api/v1/chat'])

  // 4. If WeChat Trial debug mode is off on cleartext http://, surface a clear debug-mode hint.
  wx.request = (o) => o.fail({ errMsg: 'request:fail url not in domain list' })
  await assert.rejects(cloudPhone.streamHarness({ message: '你好' }).promise, /打开调试/)

  // 5. WeChat DevTools over http:// still streams SSE chunks.
  wx.getDeviceInfo = () => ({ platform: 'devtools' })
  const devCalls = []
  wx.request = (o) => {
    devCalls.push(o)
    o.success({ statusCode: 200, data: bytes(frame('delta', { text: '开发工具流式' }) + frame('done', { message: '开发工具流式' })).buffer })
  }
  assert.equal((await cloudPhone.streamHarness({ message: '你好' }).promise).message, '开发工具流式')
  assert.equal(devCalls.length, 1)
  assert.equal(devCalls[0].url, httpEndpoint + '/api/v1/chat/stream')
  assert.equal(devCalls[0].enableChunked, true)
})

test('Cronet pre-chunk protocol failures over HTTPS fall back to /api/v1/chat/jobs and then /api/v1/chat on 404', async (t) => {
  const hHttps = runtime(t)
  personal(hHttps)
  await live(hHttps)
  const cloudHttps = hHttps.util('cloud'), httpsCalls = []
  wx.request = (o) => {
    httpsCalls.push(o)
    if (o.enableChunked) return o.fail({ errno: 600001, errMsg: 'request:fail errcode:-101 cronet_error_code:-101 error_msg:net::ERR_CONNECTION_RESET' })
    if (o.url.endsWith('/api/v1/chat/jobs')) return o.success({ statusCode: 404, data: {} })
    o.success({ statusCode: 200, data: { message: 'Cronet 降级成功' } })
  }
  assert.equal((await cloudHttps.streamHarness({ message: '你好' }).promise).message, 'Cronet 降级成功')
  assert.deepEqual(httpsCalls.map((o) => [o.url.slice(endpoint.length), Boolean(o.enableChunked)]), [
    ['/api/v1/chat/stream', true],
    ['/api/v1/chat/jobs', false],
    ['/api/v1/chat', false]
  ])
})

test('model choices and 4-level thinkingEffort persist, migrate legacy booleans and send both thinking fields', async (t) => {
  const h = runtime(t), view = renderer(h), prefsKey = 'anxinya.agent.prefs.v1'
  personal(h)
  const requests = await live(h)
  const wb = h.util('agent-workbench')
  wx.setStorageSync(prefsKey, { modelId: 'glm-5.4', thinking: false })
  assert.equal(wb.preferences().thinkingEffort, 'off')
  assert.equal(wb.preferences().thinking, false)
  wx.setStorageSync(prefsKey, { modelId: 'glm-5.4', thinking: true })
  assert.equal(wb.preferences().thinkingEffort, 'medium')
  assert.equal(wb.preferences().thinking, true)

  wx.setStorageSync(prefsKey, { modelId: 'unknown', thinking: 'invalid' })
  h.show('home')
  wx.navigateTo({ url: '/pages/agent/index' })
  let p = h.current()
  const models = wb.models
  assert.equal(p.data.currentModel.id, 'deepseek-v4.1-flash')
  assert.equal(p.data.thinkingEffort, 'medium')
  assert.equal(p.data.thinking, true)
  const tapClass = (name) => view.find(p, (n) => n.props.class?.split(' ').includes(name)).fire()
  assert.equal(view.find(p, (n) => n.props.class?.split(' ').includes('thinking-pill')).text, '思考 · 中')
  tapClass('model-pill')
  assert.deepEqual(view.render(p).filter((n) => n.props.class === 'model-label').map((n) => n.text),
    ['DeepSeek V4.1 Flash', 'GLM-5.3-Flash', 'GLM-5.4', 'Kimi K3', 'Kimi K3.1 Pro', 'Kimi K3.2 Flash', 'MiniMax M4', 'MiniMax M3.1 Flash'])
  assert.deepEqual(models.filter(m => ['kimi-k3.2-flash', 'minimax-m4'].includes(m.id))
    .map(m => [m.provider, m.model]), [['kimi', 'k3.2-flash'], ['minimax', 'MiniMax-M4']])
  for (const model of models) {
    tapClass('model-pill')
    view.find(p, (n) => n.tag === 'button' && n.dataset.id === model.id).fire()
    assert.equal(p.data.sheet, '')
    assert.equal(p.data.currentModel.model, model.model)
  }
  for (const [effort, short] of [['low', '低'], ['high', '高'], ['off', '关']]) {
    tapClass('thinking-pill')
    assert.equal(p.data.sheet, 'thinking')
    view.find(p, (n) => n.tag === 'button' && n.dataset.effort === effort).fire()
    assert.equal(p.data.sheet, '')
    assert.equal(p.data.thinkingEffort, effort)
    assert.equal(view.find(p, (n) => n.props.class?.split(' ').includes('thinking-pill')).text, '思考 · ' + short)
  }
  assert.deepEqual(wx.getStorageSync(prefsKey), { modelId: 'minimax-m3.1-flash', thinkingEffort: 'off', thinking: false })
  wx.navigateBack()
  wx.navigateTo({ url: '/pages/agent/index' })
  p = h.current()
  assert.equal(p.data.currentModel.id, 'minimax-m3.1-flash')
  assert.equal(p.data.thinkingEffort, 'off')
  assert.equal(p.data.thinking, false)
  p.editDraft(change('你好'))
  const send = p.send()
  tapClass('thinking-pill')
  view.find(p, (n) => n.tag === 'button' && n.dataset.effort === 'high').fire()
  tapClass('model-pill')
  view.find(p, (n) => n.dataset.id === 'glm-5.4').fire()
  await flush()
  const { provider, model, thinking, thinkingEffort } = requests[0].o.data
  assert.deepEqual([provider, model, thinking, thinkingEffort], ['minimax', 'MiniMax-M3.1-Flash', false, 'off'])
  requests[0].emit('reasoning', { text: '不展示' })
  requests[0].finish({ message: '你好', provider: 'kimi', model: 'kimi-k3' })
  await send
  assert.equal(p.data.messages[1].reasoning, '')
  assert.equal(p.data.messages[1].badges[0], 'Kimi K3')

  p.editDraft(change('深度推演这个问题'))
  const second = p.send()
  await flush()
  assert.deepEqual([requests[1].o.data.provider, requests[1].o.data.thinking, requests[1].o.data.thinkingEffort],
    ['glm', true, 'high'])
  requests[1].finish({ message: '深度回复' })
  await second
})

test('thinking hides raw reasoning behind a lively cycling indicator and keeps reasoning collapsed unless tapped', async (t) => {
  const h = runtime(t), view = renderer(h)
  personal(h)
  const requests = await live(h), p = h.show('agent')
  const message = () => p.data.messages.at(-1)
  const card = () => view.find(p, (n) => n.props.class === 'reasoning-header')
  p.editDraft(change('请看看手记'))
  const send = p.send()
  await flush()
  const task = requests[0]
  task.emit('reasoning', { text: '第一行\n' })
  h.tick(72)
  assert.equal(message().stage, '正在深度思考…')
  assert.equal(message().reasoningOpen, false)
  assert.equal(view.render(p).some((n) => n.props.class === 'reasoning-text'), false)
  assert.equal(view.find(p, (n) => n.props.class === 'thinking-live-label').text, '思考中')
  const firstDots = view.find(p, (n) => n.props.class === 'thinking-live-chars').text
  task.emit('reasoning', { text: '第二行' })
  h.tick(420)
  h.tick(72)
  const secondDots = view.find(p, (n) => n.props.class === 'thinking-live-chars').text
  assert.notEqual(secondDots, firstDots)
  assert.equal(message().reasoningOpen, false)
  assert.equal(view.render(p).some((n) => n.props.class === 'reasoning-text'), false)
  task.emit('delta', { text: '建议' })
  h.tick(72)
  assert.equal(view.render(p).some((n) => n.props.class === 'thinking-live'), false)
  assert.equal(card().text, '已思考完成 ▾')
  task.finish({ message: '建议。' })
  await send
  assert.equal(message().reasoningOpen, false)
  card().fire()
  assert.equal(message().reasoningOpen, true)
  assert.equal(view.find(p, (n) => n.props.class === 'reasoning-text').text, '第一行\n第二行')
  const session = h.util('agent-sessions').read(h.util('agent').journalTarget()).threads[0]
  assert.equal(session.messages.at(-1).reasoning, '第一行\n第二行')
  assert.equal(session.messages.at(-1).reasoningOpen, false)

  for (const state of ['stopped', 'failed']) {
    p.editDraft(change('下一条'))
    const next = p.send()
    await flush()
    requests.at(-1).emit('reasoning', { text: '已收到的思考' })
    if (state === 'stopped') p.stop()
    else requests.at(-1).o.fail({ errMsg: 'request:fail timeout' })
    await next
    assert.deepEqual([message().state, message().reasoning, message().reasoningOpen], [state, '已收到的思考', false])
  }
})

test('history restores messages, drafts and selected thread, isolates both scope keys and handles fresh scenes and deletion', async (t) => {
  const h = runtime(t), store = personal(h), requests = await live(h), sessions = h.util('agent-sessions')
  let p = h.show('agent')
  const scope = h.util('agent').journalTarget(), first = p.data.activeId
  p.editDraft(change('宝宝的第一条提问'))
  const send = p.send()
  await flush()
  requests[0].finish({ message: '已记下。' })
  await send
  p.editDraft(change('还想问一件事'))
  p.onUnload()
  p = h.show('agent')
  assert.equal(p.data.activeId, first)
  assert.equal(p.data.draft, '还想问一件事')
  p.resetChat()
  const next = p.data.activeId
  assert.notEqual(next, first)
  p.editDraft(change('新线程草稿'))
  p.openHistory()
  assert.deepEqual(p.data.history.map((r) => r.count).sort(), [0, 2])
  p.chooseThread(tap({ id: first }))
  assert.equal(p.data.messages[0].text, '宝宝的第一条提问')
  assert.equal(p.data.draft, '还想问一件事')
  personal(h, '弟弟')
  p.refreshTarget()
  assert.deepEqual(p.data.messages, [])
  assert.deepEqual(sessions.history({ ...scope, family: scope.family + '2' }), [])
  p.switchBaby(change(p.data.babies.findIndex((b) => b.id === scope.babyId)))
  assert.equal(store.baby().id, scope.babyId)
  assert.equal(p.data.activeId, first)
  wx.navigateTo({ url: '/pages/agent/index?scene=growth' })
  p = h.current()
  assert.deepEqual(p.data.messages, [])
  assert.equal(p.data.scene, 'growth')
  p.openHistory()
  assert.ok(p.data.history.some((s) => s.id === first && s.title === '宝宝的第一条提问' && s.when.includes('今天')))
  wx.showModal = (o) => o.success({ confirm: true })
  p.deleteThread(tap({ id: first }))
  assert.ok(!sessions.history(scope).some((s) => s.id === first))
})

test('history bounds count and bytes, strips binaries and derived blocks, and recovers an interrupted send', (t) => {
  const h = runtime(t)
  personal(h)
  const sessions = h.util('agent-sessions'), target = h.util('agent').journalTarget()
  const ids = []
  for (let i = 0; i < 24; i++) {
    const thread = sessions.blank()
    ids.push(thread.id)
    thread.draft = '草稿' + i
    thread.updated += i
    sessions.save(target, thread)
  }
  assert.equal(sessions.history(target).length, 20)
  assert.ok(!sessions.history(target).some((s) => s.id === ids[0]))
  const heavy = sessions.blank()
  heavy.updated += 50
  for (let n = 0; n < 30; n++) {
    heavy.messages.push({ id: 'ask' + n, role: 'user', text: '图'.repeat(4000), photoCount: 2,
      photos: ['data:image/jpeg;base64,' + 'x'.repeat(20000), '/assets/sample-stool.webp'] },
    { id: 'a' + n, role: 'assistant', text: '答'.repeat(4000), state: 'pending', blocks: ['DERIVED'] })
  }
  sessions.save(target, heavy)
  const book = sessions.read(target), json = JSON.stringify(book), saved = book.threads.find((s) => s.id === heavy.id)
  assert.ok(Buffer.byteLength(json) <= 256 * 1024)
  assert.doesNotMatch(json, /;base64,|DERIVED/)
  assert.ok(saved.messages.length <= 32 && saved.messages.length % 2 === 0)
  assert.equal(saved.messages.at(-1).state, 'stopped')
  assert.deepEqual(saved.messages.at(-2).photos, ['/assets/sample-stool.webp'])
  assert.equal(saved.messages.at(-2).photoCount, 2)
})

test('native Markdown handles headings, mixed spans, numbered lists and conditional warning boxes', (t) => {
  const h = runtime(t), md = h.util('markdown')
  const source = '### 宝宝手记\n1. **奶量** 120 ml\n- __睡眠__\n> [!WARNING]\n> 就医时带上手记\n普通段落'
  const blocks = md.blocks(source)
  assert.deepEqual(blocks.map((b) => b.type), ['heading', 'list', 'list', 'warning', 'paragraph'])
  assert.equal(blocks[1].mark, '1.')
  assert.equal(blocks[1].spans[0].bold, true)
  assert.equal(blocks[3].spans.at(-1).text, '就医时带上手记')
  assert.doesNotMatch(md.plain(source), /###|\*\*|__|\[!WARNING\]/)
  assert.equal(md.blocks('> 普通提示')[0].type, 'quote')
  assert.deepEqual(md.blocks('**正在生成')[0].spans, [{ key: 0, text: '正在生成', bold: true }])
})

test('calendar ages handle 28 days and month ends, and starters combine each scene with the baby’s stage', (t) => {
  const h = runtime(t), w = h.util('agent-workbench'), baby = personal(h).baby()
  assert.deepEqual(w.age('2024-01-31', '2024-02-29'), { label: '1个月', stage: 1 })
  assert.equal(w.age('2026-01-01', '2026-01-29').stage, 0)
  assert.equal(w.age('2026-01-01', '2026-01-30').stage, 1)
  assert.deepEqual(w.age('2026-01-31', '2026-08-01'), { label: '6个月1天', stage: 2 })
  for (const scene of Object.keys(w.scenes)) {
    const b = { ...baby, birth: '2026-01-01' }
    const a = w.context(b, scene, '2026-01-28'), older = w.context(b, scene, '2026-07-01')
    assert.deepEqual(a.prompts.slice(0, 2), w.scenes[scene])
    assert.match(a.prompts.join(''), /新生儿/)
    assert.match(older.prompts.join(''), /辅食/)
  }
})

test('photo scenarios preserve cancellation and retry expired media, and batch saves only outstanding journal cards', async (t) => {
  const h = runtime(t), store = personal(h), requests = await live(h), p = h.show('agent'), ui = renderer(h)
  wx.chooseMedia = (o) => o.fail({ errMsg: 'chooseMedia:fail cancel' })
  p.editDraft(change('我的草稿'))
  await p.scenario(tap({ id: 'poop' }))
  assert.deepEqual([p.data.draft, p.data.messages.length, requests.length], ['我的草稿', 0, 0])
  let photo = 'wxfile://stool.jpg'
  wx.chooseMedia = (o) => o.success({ tempFiles: [{ tempFilePath: photo }] })
  wx.getFileSystemManager = () => ({ readFileSync() { throw Error('missing') } })
  await p.scenario(tap({ id: 'poop' }))
  assert.equal(p.data.messages[1].needsPhotos, true)
  assert.equal(p.data.messages[0].text.includes('颜色'), true)
  assert.deepEqual(p.data.messages[0].photos, [photo])
  photo = '/assets/sample-stool.webp'
  wx.getFileSystemManager = () => ({ readFileSync: () => 'UklGRg==' })
  const send = p.retry(tap({ message: 1 }))
  await flush()
  assert.equal(requests[0].o.data.images.length, 1)
  requests[0].finish({ message: '核对后记入。', proposedActions: [
    { type: 'bottle', fields: { ml: 120 } }, { type: 'pee', fields: { urine: '清亮' } }, { type: 'poop', fields: { color: '黄金色' } }] })
  await send
  for (const i of [0,1,2]) ui.find(p, n => n.dataset.card === i && n.dataset.field === 'review').fire()
  ui.find(p, (n) => n.dataset.card === 0 && n.text === '一键记入手记').fire()
  const all = ui.find(p, (n) => n.text === '全部记入手记')
  all.fire(); all.fire()
  assert.equal(store.baby().records.length, 3)
  assert.equal(p.data.messages[1].remaining, 0)
  assert.deepEqual(p.data.summary, ['瓶喂 120 mL', '便 / 尿 1 / 1 次'])
  assert.equal(ui.render(p).filter((n) => n.text === '已记入 ✓').length, 3)
  assert.doesNotMatch(JSON.stringify(h.util('agent-sessions').read(h.util('agent').journalTarget())), /data:image|UklGRg/)
})

test('stopping before authentication and switching sessions during a photo turn discard all late events', async (t) => {
  const h = runtime(t)
  personal(h)
  const requests = await live(h), p = h.show('agent')
  p.editDraft(change('还没发送到网络'))
  const preparing = p.send()
  p.stop()
  await preparing
  assert.equal(requests.length, 0)
  const active = p.retry(tap({ message: 1 }))
  await flush()
  requests[0].emit('delta', { text: '部分' })
  p.resetChat()
  requests[0].emit('delta', { text: '旧内容' })
  h.tick(100)
  await active
  assert.equal(requests[0].aborted, 1)
  assert.deepEqual(p.data.messages, [])
})

test('an interrupted batch or history quota error never duplicates records or consumes stock on replay', async (t) => {
  const h = runtime(t), store = personal(h), requests = await live(h), p = h.show('agent')
  const itemId = store.saveItem({ cat: '奶粉', brand: '样品', name: '配方奶', qty: 1, size: 100, unit: 'g', remaining: 100, ratio: 30, scoop: 5 })
  p.editDraft(change('帮我一起记下'))
  const send = p.send()
  await flush()
  requests[0].finish({ message: '请核对卡片。', proposedActions: [
    { type: 'bottle', fields: { time: '05:10', ml: 60, milk: '配方奶', itemId } },
    { type: 'bottle', fields: { time: '08:10', ml: 120, milk: '配方奶' } },
    { type: 'inventory', fields: { cat: '纸尿裤', name: '小包', brand: '样品', qty: 1, size: 10, unit: '片' } }] })
  await send
  const saved = wx.setStorageSync
  wx.setStorageSync = (key, value) => {
    if (key.startsWith('anxinya.agent.v2.')) throw Error('quota')
    return saved(key, value)
  }
  p.commitAll(tap({ message: 1 }))
  assert.match(p.data.chatError, /本机空间/)
  assert.equal(store.baby().items.find((i) => i.id === itemId).remaining, 90)
  const reboot = h.reboot(), resumed = reboot.show('agent')
  assert.equal(resumed.data.messages[1].remaining, 3)
  resumed.commitAll(tap({ message: 1 }))
  const b = reboot.util('store').baby()
  assert.equal(b.records.length, 2)
  assert.equal(b.items.length, 2)
  assert.equal(b.items.find((i) => i.id === itemId).remaining, 90)
  assert.equal(resumed.data.messages[1].remaining, 0)
})

test('aborting the cold-start backoff settles immediately and does not dispatch the turn again', async (t) => {
  const h = runtime(t)
  personal(h)
  await live(h)
  let calls = 0
  wx.request = (o) => { calls++; o.success({ statusCode: 503 }) }
  const request = h.util('cloud').streamHarness({ message: '我的问题' })
  await flush()
  request.abort()
  await assert.rejects(request.promise, /已停止/)
  h.tick(1300)
  await flush()
  assert.equal(calls, 1)
})

test('a valid completion wins over an empty transport body and an oversized single turn is still bounded', (t) => {
  const h = runtime(t), reader = h.util('agent-stream').reader()
  reader.push(bytes(frame('done', { message: '完整回答' })))
  assert.deepEqual(reader.finish({}), { message: '完整回答' })
  personal(h)
  const target = h.util('agent').journalTarget(), s = h.util('agent-sessions'), thread = s.blank()
  thread.messages = [{ id: 'u', role: 'user', text: '我的问题', photos: [], photoCount: 0 },
    { id: 'a', role: 'assistant', state: 'done', text: '答'.repeat(30000), reasoning: '思'.repeat(30000),
      actions: Array.from({ length: 50 }, () => ({ fields: { text: '问'.repeat(4000) } })) }]
  s.save(target, thread)
  const book = s.read(target)
  assert.ok(Buffer.byteLength(JSON.stringify(book)) <= 256 * 1024)
  assert.equal(book.threads[0].messages[0].text, '我的问题')
  assert.match(book.threads[0].messages[1].notice, /部分/)
})

test('agent textarea disables iOS viewport push-up, tracks keyboardHeight smoothly, scrolls to msg-bottom and dismisses on conversation tap', async (t) => {
  const h = runtime(t), view = renderer(h)
  personal(h)
  const requests = await live(h)
  let hiddenCount = 0
  wx.hideKeyboard = () => { hiddenCount++ }
  const p = h.show('agent')
  p.editDraft(change('第一条提问'))
  const send = p.send()
  await flush()
  requests[0].finish({ message: '第一条回复' })
  await send

  const textarea = () => view.find(p, (n) => n.tag === 'textarea' && n.props.class === 'question')
  assert.equal(textarea().props['adjust-position'], false)
  assert.equal(textarea().props['show-confirm-bar'], false)
  assert.equal(textarea().props['hold-keyboard'], false)
  assert.equal(textarea().props['cursor-spacing'], '16')

  const composer = () => view.find(p, (n) => n.props.class === 'composer')
  assert.equal(composer().props.style, 'padding-bottom:calc(16rpx + env(safe-area-inset-bottom))')

  p.setData({ scrollTo: 'thread-end-a', away: true })
  p._follow = false
  p.focusInput()
  assert.equal(p.data.inputFocused, true)
  assert.ok(view.find(p, (n) => n.props.class?.includes('composer-box-focused')))

  p.onKeyboardHeightChange({ detail: { height: 312 } })
  assert.equal(p.data.keyboardHeight, 312)
  assert.equal(composer().props.style, 'padding-bottom:calc(312px + 12rpx)')
  assert.equal(p.data.scrollTo, 'msg-bottom')
  assert.equal(p.data.away, false)

  // Tapping the conversation area hides the keyboard cleanly.
  view.find(p, (n) => n.props.class === 'conversation').fire('tap')
  assert.equal(hiddenCount, 1)
  assert.equal(p.data.keyboardHeight, 0)
  assert.equal(p.data.inputFocused, false)
  assert.equal(composer().props.style, 'padding-bottom:calc(16rpx + env(safe-area-inset-bottom))')

  // Global wx.onKeyboardHeightChange listener also updates and cleans up on hide.
  p.onHide()
  p.onShow()
  h.keyboard(286)
  assert.equal(p.data.keyboardHeight, 286)
  p.blurDraft()
  assert.equal(p.data.keyboardHeight, 0)
  p.onKeyboardHeightChange({ detail: { height: 240 } })
  p.onHide()
  assert.equal(p.data.keyboardHeight, 0)
  h.keyboard(300)
  assert.equal(p.data.keyboardHeight, 0)
})

test('voice input transcribes via /api/v1/speech/asr to draft or send, and reply TTS caches local mp3, honors autoSpeak and stops cleanly', async (t) => {
  const writtenFiles = new Map()
  const audioInstances = []
  const h = runtime(t)
  personal(h)
  const family = h.util('family')
  family.setForeground(false)
  connectPg(h, service().client('openid-a'))
  assert.equal(await family.sync(), true)

  const baseFs = wx.getFileSystemManager()
  wx.getFileSystemManager = () => ({
    ...baseFs,
    readFile(opts) {
      if (opts.filePath === 'wxfile://tmp/speech.mp3' && opts.encoding === 'base64') {
        return opts.success?.({ data: 'U1BST1VUX0FVRElPX0JZVEVT' })
      }
      opts.fail?.(Error('ENOENT'))
    },
    writeFile(opts) {
      writtenFiles.set(opts.filePath, opts.data)
      opts.success?.({})
    },
    unlinkSync(filePath) {
      writtenFiles.delete(filePath)
    }
  })
  wx.createInnerAudioContext = () => {
    const ctx = {
      src: '',
      playing: false,
      destroyed: false,
      obeyMuteSwitch: true,
      onEnded(fn) { this._ended = fn },
      onStop(fn) { this._stopped = fn },
      onError(fn) { this._errored = fn },
      play() { this.playing = true },
      stop() { this.playing = false; this._stopped?.() },
      destroy() { this.playing = false; this.destroyed = true }
    }
    audioInstances.push(ctx)
    return ctx
  }

  const streamTasks = []
  let asrCalls = 0, ttsCalls = 0
  let nextAsrText = '刚喝了120ml奶粉'
  wx.request = (o) => {
    if (o.method === 'GET' && o.url === endpoint + '/health') return o.success({ statusCode: 200 })
    if (o.url === endpoint + '/api/v1/speech/asr') {
      asrCalls++
      assert.equal(o.header.Authorization, 'Bearer fixture-access')
      assert.equal(o.data.format, 'mp3')
      assert.equal(o.data.audio, 'U1BST1VUX0FVRElPX0JZVEVT')
      return o.success({ statusCode: 200, data: { text: nextAsrText, provider: 'minimax', model: 'asr-1.0' } })
    }
    if (o.url === endpoint + '/api/v1/speech/tts') {
      ttsCalls++
      assert.equal(o.header.Authorization, 'Bearer fixture-access')
      assert.ok(!o.data.text.includes('**'))
      return o.success({ statusCode: 200, data: { audio: 'SUQzAwAAAAAPVFRTX01QMw==', format: 'mp3', provider: 'minimax' } })
    }
    assert.equal(o.url, endpoint + '/api/v1/chat/stream')
    const task = {
      o,
      onChunkReceived(cb) { this.onChunk = cb },
      abort() { o.fail({ errMsg: 'request:fail abort' }) },
      finish(data) {
        this.onChunk({ data: bytes(frame('done', data)).buffer })
        o.success({ statusCode: 200, data: new ArrayBuffer(0) })
      }
    }
    streamTasks.push(task)
    return task
  }

  const view = renderer(h)
  const p = h.show('agent')
  assert.equal(p.data.autoSpeak, false)
  assert.equal(p.data.voiceMode, false)

  // 1. Switch to voice mode, start recording, and convert speech to editable draft ("转文字")
  p.toggleVoiceMode()
  assert.equal(p.data.voiceMode, true)
  await p.tapVoiceTalk()
  assert.equal(p.data.recording, true)
  h.tick(2000)
  assert.equal(p.data.recordingLabel, '00:02')
  p.voiceToDraft()
  await flush()
  await flush()
  assert.equal(asrCalls, 1)
  assert.equal(p.data.voiceMode, false)
  assert.equal(p.data.draft, '刚喝了120ml奶粉')

  // 2. Enable autoSpeak preference (persists in storage) & hold-to-talk sends voice turn directly
  p.setData({ draft: '' })
  p.toggleAutoSpeak()
  assert.equal(p.data.autoSpeak, true)
  assert.equal(wx.getStorageSync('anxinya.agent.prefs.v1').autoSpeak, true)

  nextAsrText = '今天睡得怎么样？'
  p.toggleVoiceMode()
  p.holdVoiceStart()
  await flush()
  assert.equal(p.data.recording, true)
  h.tick(600)
  p.holdVoiceEnd()
  await flush()
  await flush()
  await flush()
  assert.equal(asrCalls, 2)
  assert.equal(p.data.messages[0].text, '今天睡得怎么样？')
  assert.equal(streamTasks.length, 1)

  streamTasks[0].finish({ message: '**今天小睡很安稳**，累计 3.5 小时。' })
  await flush()
  await flush()
  await flush()

  // AutoSpeak synthesized MP3 once, cached it under USER_DATA_PATH, and started playing
  const replyId = p.data.messages[1].id
  assert.equal(ttsCalls, 1)
  assert.equal(p.data.speakingId, replyId)
  assert.equal(audioInstances.length, 1)
  assert.equal(audioInstances[0].obeyMuteSwitch, false)
  assert.equal(audioInstances[0].playing, true)
  assert.match(audioInstances[0].src, /^wxfile:\/\/usr\/yaya-tts-/)
  assert.equal(writtenFiles.size, 1)

  // 3. Tapping speakReply while playing stops playback; tapping again replays from cached local MP3 without a second TTS call
  const speakBtn = () => view.find(p, (n) => n.props.class?.includes('speak-reply'))
  assert.ok(speakBtn())
  p.speakReply(tap({ message: 1 }))
  assert.equal(p.data.speakingId, '')
  assert.equal(audioInstances[0].destroyed, true)

  await p.speakReply(tap({ message: 1 }))
  assert.equal(ttsCalls, 1)
  assert.equal(p.data.speakingId, replyId)
  assert.equal(audioInstances.length, 2)
  assert.equal(audioInstances[1].playing, true)

  // 4. Page hide stops active speech & destroys audio context cleanly
  p.onHide()
  assert.equal(p.data.speakingId, '')
  assert.equal(audioInstances[1].destroyed, true)
})

test('real-device iOS/Android TTS configures wx.setInnerAudioOption, writes binary ArrayBuffer MP3, retries on quota, starts via onCanplay and recovers from decode errors', async (t) => {
  const written = new Map()
  const audioOptions = []
  const audioInstances = []
  let failNextWriteOnce = false

  const h = runtime(t)
  personal(h)
  const family = h.util('family')
  family.setForeground(false)
  connectPg(h, service().client('openid-a'))
  assert.equal(await family.sync(), true)

  wx.base64ToArrayBuffer = (b64) => {
    const buf = Buffer.from(b64, 'base64')
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  }
  wx.setInnerAudioOption = (opts) => {
    audioOptions.push(opts)
  }
  const baseFs = wx.getFileSystemManager()
  wx.getFileSystemManager = () => ({
    ...baseFs,
    accessSync(filePath) {
      if (!written.has(filePath)) throw Error('ENOENT')
    },
    writeFile(opts) {
      if (failNextWriteOnce) {
        failNextWriteOnce = false
        return opts.fail?.({ errMsg: 'writeFile:fail the maximum size of the file storage limit is exceeded' })
      }
      written.set(opts.filePath, opts)
      opts.success?.({})
    },
    unlinkSync(filePath) {
      written.delete(filePath)
    }
  })

  // Simulate Android/iOS InnerAudioContext where synchronous play() before canplay waits for decoder readiness
  let deferInitialPlay = true
  wx.createInnerAudioContext = () => {
    const ctx = {
      src: '',
      playCalls: 0,
      playing: false,
      destroyed: false,
      obeyMuteSwitch: true,
      onPlay(fn) { this._onPlay = fn },
      onCanplay(fn) { this._onCanplay = fn },
      onEnded(fn) { this._onEnded = fn },
      onStop(fn) { this._onStop = fn },
      onError(fn) { this._onError = fn },
      play() {
        this.playCalls++
        if (deferInitialPlay && this.playCalls === 1) return
        this.playing = true
        this._onPlay?.()
      },
      stop() { this.playing = false; this._onStop?.() },
      destroy() { this.playing = false; this.destroyed = true }
    }
    audioInstances.push(ctx)
    return ctx
  }

  let ttsCalls = 0
  wx.request = (o) => {
    if (o.method === 'GET' && o.url === endpoint + '/health') return o.success({ statusCode: 200 })
    if (o.url === endpoint + '/api/v1/speech/tts') {
      ttsCalls++
      // Return stringified JSON on first call to also verify defensive JSON parsing in cloud.js
      const payload = { audio: 'data:audio/mpeg;base64,SUQzBAAAAAAPVFRTX0JJTg==\n', format: 'mp3', provider: 'builtin-tts' }
      return o.success({ statusCode: 200, data: ttsCalls === 1 ? JSON.stringify(payload) : payload })
    }
    assert.equal(o.url, endpoint + '/api/v1/chat/stream')
    const task = {
      o,
      onChunkReceived(cb) { this.onChunk = cb },
      abort() { o.fail({ errMsg: 'request:fail abort' }) },
      finish(data) {
        this.onChunk({ data: bytes(frame('done', data)).buffer })
        o.success({ statusCode: 200, data: new ArrayBuffer(0) })
      }
    }
    queueMicrotask(() => task.finish({ message: '今天已喝 **520 ml** 配方奶。' }))
    return task
  }

  const p = h.show('agent')
  p.editDraft(change('帮我总结今天奶量'))
  await p.send()

  // Seed an old TTS cache file & simulate storage quota exceeded on first write -> purges old file and succeeds
  written.set('wxfile://usr/yaya-tts-stale.mp3', { data: new ArrayBuffer(8) })
  failNextWriteOnce = true

  await p.speakReply(tap({ message: 1 }))
  assert.equal(ttsCalls, 1)
  assert.equal(audioOptions.length, 1)
  assert.equal(audioOptions[0].obeyMuteSwitch, false)
  assert.equal(audioOptions[0].speakerOn, true)

  const clipPath = audioInstances[0].src
  assert.match(clipPath, /^wxfile:\/\/usr\/yaya-tts-/)
  const savedWrite = written.get(clipPath)
  assert.ok(savedWrite.data instanceof ArrayBuffer)
  assert.equal(savedWrite.encoding, undefined)
  assert.equal(Buffer.from(savedWrite.data).subarray(0, 3).toString('ascii'), 'ID3')

  // Initial synchronous play() waited for decoder -> onCanplay triggers play() cleanly once
  assert.equal(audioInstances[0].playing, false)
  audioInstances[0]._onCanplay?.()
  assert.equal(audioInstances[0].playing, true)
  assert.equal(audioInstances[0].playCalls, 2)
  // Subsequent onCanplay events do not re-trigger play()
  audioInstances[0]._onCanplay?.()
  assert.equal(audioInstances[0].playCalls, 2)

  // Simulate decode/file error -> evicts & unlinks bad local file, toasts friendly hint, and next tap re-synthesizes
  audioInstances[0]._onError?.({ errCode: 10004, errMsg: 'innerAudioContext:fail format error' })
  assert.equal(p.data.speakingId, '')
  assert.equal(written.has(clipPath), false)
  assert.match(h.calls.toast.at(-1), /重新合成/)

  deferInitialPlay = false
  await p.speakReply(tap({ message: 1 }))
  assert.equal(ttsCalls, 2)
  assert.equal(audioInstances[1].playing, true)
  assert.equal(audioInstances[1].playCalls, 1)
})

test('agent journal cards and babyContext preserve optional side on bottle-fed breast milk', (t) => {
  const h = runtime(t), store = personal(h), journal = h.util('agent-journal')
  const today = h.util('date').dateKey()
  store.saveRecord({ type: 'bottle', milk: '瓶喂母乳', side: '左侧', ml: 95, day: today, time: '09:00', flags: [] })
  const ctx = journal.babyContext(store.baby(), today)
  assert.equal(ctx.records[0].side, '左侧')

  const card = journal.journalCard(
    { type: 'bottle', fields: { milk: '瓶喂母乳', side: '右侧', ml: 110 } },
    journal.journalTarget()
  )
  assert.equal(card.detail, '瓶喂母乳 · 右侧 · 110 ml')
  journal.commitAction(card)
  const saved = store.baby().records.at(-1)
  assert.equal(saved.milk, '瓶喂母乳')
  assert.equal(saved.side, '右侧')
  assert.equal(saved.ml, 110)
})

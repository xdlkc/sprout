const ws = require('./workspace')
const { uid } = require('./seed')
const { dateKey } = require('./date')
const jd = require('./jd-html')
const stream = require('./agent-stream')

const { getConfig, hasCloudConfig } = require('../config')

const CLIENT_TOKEN_KEY = 'anxinya.cloud.client_token.v1'
const DEVICE_ID_KEY = 'anxinya.cloud.device_id.v1'
const PG_SESSION_PREFIX = 'anxinya.cloud.pg_session.v1.'
const MEDIA_URL_TTL_SECONDS = 3600
const MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav'
}

let pgConfig = null
let configOverride
let nextHarnessWarmAt = 0
let observedChunking

function configure(overrides) {
  // Explicit settings replace the local file, including any per-channel overrides.
  configOverride = overrides
  pgConfig = null
  nextHarnessWarmAt = 0
  observedChunking = undefined
}

function init(env) {
  const requested = String(env || '').trim()
  const config = getConfig(configOverride)
  pgConfig = null
  if (!hasCloudConfig(config) || (requested && requested !== config.envId)) return
  if (typeof wx === 'undefined' || typeof wx.request !== 'function') return
  const sessionKey = PG_SESSION_PREFIX + config.envId
  const harnessUrl = config.baseUrl + '/v1/cloudrun/' + encodeURIComponent(config.cloudRunService)
  pgConfig = { ...config, harnessUrl, sessionKey, session: wx.getStorageSync(sessionKey) || null, authPending: null }
}

function clientToken() {
  let token = wx.getStorageSync(CLIENT_TOKEN_KEY)
  if (typeof token !== 'string' || token.length < 24 || !/^[A-Za-z0-9._-]+$/.test(token)) {
    token = 'ax_' + uid() + '_' + uid()
    wx.setStorageSync(CLIENT_TOKEN_KEY, token)
  }
  return token
}

function deviceId() {
  let id = wx.getStorageSync(DEVICE_ID_KEY)
  if (!id) {
    id = uid()
    wx.setStorageSync(DEVICE_ID_KEY, id)
  }
  return id
}

function httpRequest(options, timeoutMs = 12000, watch) {
  return new Promise((resolve, reject) => {
    if (typeof wx.request !== 'function') return reject(Error('云服务暂未连接'))
    let task, settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn(value)
    }
    const cancel = (error) => {
      finish(reject, error || Error('已停止回复'))
      task?.abort?.()
    }
    const timer = setTimeout(() => cancel(Error('云服务连接超时')), timeoutMs)
    try {
      task = wx.request({ ...options, timeout: timeoutMs,
        success: (v) => finish(resolve, v), fail: (e) => finish(reject, e) })
      if (!settled) watch?.(task, cancel)
    } catch (e) { finish(reject, e) }
  })
}

function checkPgEnvironment(config) {
  if (config !== pgConfig) throw Error('云环境已切换，请重试')
}

async function pgAuthRequest(config, path, data) {
  checkPgEnvironment(config)
  let res
  try {
    res = await httpRequest({
      url: config.baseUrl + '/auth/v1/' + path,
      method: 'POST',
      header: {
        Authorization: 'Bearer ' + config.publishableKey,
        'x-device-id': deviceId(),
        'Content-Type': 'application/json'
      },
      data
    })
  } catch (e) {
    const reason = e?.errMsg || e?.message || ''
    if (config.baseUrl?.startsWith('http://') && /url not in domain list|合法域名/i.test(reason)) {
      throw Error('当前为 HTTP 测试服，请先在右上角「…」开启「打开调试」后再试')
    }
    throw e
  }
  if (res.statusCode !== 200 || !res.data) throw Error('微信登录暂不可用')
  return res.data
}

function pgSession(tokens) {
  if (!tokens.access_token || !tokens.refresh_token || !tokens.sub) throw Error('微信登录暂不可用')
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + Math.max(300, Number(tokens.expires_in || 7200)) * 1000,
    sub: tokens.sub
  }
}

async function renewPgSession(config) {
  const refreshToken = config.session?.refreshToken
  if (refreshToken) {
    try {
      return pgSession(await pgAuthRequest(config, 'token', {
        client_id: config.envId,
        grant_type: 'refresh_token',
        refresh_token: refreshToken
      }))
    } catch (_) {
      checkPgEnvironment(config)
      // A rejected refresh token needs a fresh, single-use WeChat login code.
    }
  }
  const { code } = await new Promise((resolve, reject) => wx.login({ timeout: 10000, success: resolve, fail: reject }))
  if (!code) throw Error('微信登录暂不可用')
  const { provider_token } = await pgAuthRequest(config, 'provider/token', {
    provider_id: config.wxProviderId,
    provider_code: code
  })
  if (!provider_token) throw Error('微信登录暂不可用')
  return pgSession(await pgAuthRequest(config, 'signin/with/provider', {
    provider_token,
    force_disable_sign_up: false,
    sync_profile: false
  }))
}

function savePgSession(config, session) {
  checkPgEnvironment(config)
  wx.setStorageSync(config.sessionKey, session)
  config.session = session
}

async function ensurePgBearer(force = false) {
  const config = pgConfig
  if (typeof wx.login !== 'function') return config.publishableKey
  if (config.authPending) return config.authPending
  const session = config.session
  if (!force && session?.accessToken && Date.now() + 120000 < session.expiresAt) return session.accessToken
  config.authPending = renewPgSession(config).then((fresh) => {
    savePgSession(config, fresh)
    return fresh.accessToken
  }, (error) => {
    if (session?.sub || config !== pgConfig || /打开调试/.test(error?.message || '')) throw error
    return config.publishableKey
  }).finally(() => { config.authPending = null })
  return config.authPending
}

async function pgRequest(options, expectedOpenid, timeoutMs, transport = httpRequest, requireWechat = false) {
  const config = pgConfig
  let force = false
  for (let attempt = 0; ; attempt++) {
    const bearer = await ensurePgBearer(force)
    checkPgEnvironment(config)
    if (requireWechat && bearer === config.publishableKey) throw Error('请先完成微信登录验证')
    if (requireWechat && !expectedOpenid) expectedOpenid = config.session.sub
    // A fresh wx.login can select a different caregiver mid-sync, even within a shared family.
    const sameAccount = !expectedOpenid || (bearer === config.publishableKey
      ? expectedOpenid.startsWith('tcb_')
      : expectedOpenid === config.session.sub)
    if (!sameAccount) {
      const error = Error('微信身份已切换')
      error.reason = 'IDENTITY_CHANGED'
      throw error
    }
    const res = await transport({
      ...options,
      header: { 'Content-Type': 'application/json', ...options.header, Authorization: 'Bearer ' + bearer }
    }, timeoutMs)
    checkPgEnvironment(config)
    if (res.statusCode !== 401 || bearer === config.publishableKey) return res
    // A late 401 for an older bearer must not discard a concurrently rotated token.
    force = config.session?.accessToken === bearer
    if (force) savePgSession(config, { ...config.session, accessToken: '', expiresAt: 0 })
    if (attempt === 1) return res
  }
}

function warmHarness() {
  const now = Date.now()
  if (!pgConfig || now < nextHarnessWarmAt) return
  nextHarnessWarmAt = now + 45000
  pgRequest({ url: pgConfig.harnessUrl + '/health', method: 'GET' },
    undefined, 15000, httpRequest, false).catch(() => {})
}

function isDevtoolsRuntime() {
  try {
    const platform = (typeof wx !== 'undefined' &&
      (wx.getDeviceInfo?.()?.platform || wx.getSystemInfoSync?.()?.platform)) || ''
    return platform === 'devtools'
  } catch (_) {
    return false
  }
}

function canStreamHarness(config) {
  if (!config?.harnessUrl || observedChunking === false) return false
  if (!config.harnessUrl.startsWith('http://')) return true
  // Real iOS/Android WeChat Cronet rejects or resets cleartext http:// / bare-IP enableChunked streams.
  return isDevtoolsRuntime()
}

const HARNESS_PATHS = [
  '/api/v1/chat',
  '/api/v1/chat/stream',
  '/api/v1/chat/jobs',
  '/api/v1/inventory/jd-page',
  '/api/v1/speech/asr',
  '/api/v1/speech/tts'
]

async function prepareHarnessCall(operation, assistant = true) {
  // family.js also uses the journal gateway; resolve it after module initialization.
  const family = require('./family'), config = pgConfig
  const initial = family.info()
  const target = require('./care').current()
  if (!initial.connected) {
    const knownSubject = family.wechatSubject()
    await family.sync()
    checkPgEnvironment(config)
    if (knownSubject && knownSubject !== family.wechatSubject()) throw Error('微信身份已切换')
  }
  const selected = family.info(), subject = family.wechatSubject()
  if (selected.familyCode !== initial.familyCode) throw Error('家庭已切换，请重新发送')
  const checkFamily = () => {
    if (operation?.stopped) throw Error('已停止回复')
    if (family.wechatSubject() !== subject || family.info().familyCode !== selected.familyCode) throw Error('家庭已切换，请重新发送')
    const current = require('./care').current()
    if (target.id !== current.id || target.stage !== current.stage || target.prefs.scope !== current.prefs.scope ||
      (assistant && (current.prefs.ai === false || !family.isAiEnabled())) || (current.actor !== target.actor && !target.actor.startsWith('local-'))) throw Error('档案或授权已更改')
    checkPgEnvironment(config)
  }
  return { family, config, selected, subject, checkFamily }
}

function normalizeChatPayload(path, data, familyCode) {
  let payloadData = { ...data, familyCode }
  if ((path === '/api/v1/chat' || path === '/api/v1/chat/stream' || path === '/api/v1/chat/jobs') &&
      (data.thinkingEffort !== undefined || data.thinking !== undefined)) {
    const effort = ['off', 'none', 'disabled'].includes(data.thinkingEffort) ||
      (data.thinkingEffort === undefined && data.thinking === false)
      ? 'off'
      : ['low', 'medium', 'high'].includes(data.thinkingEffort) ? data.thinkingEffort : 'medium'
    payloadData = { ...payloadData, thinking: effort !== 'off', thinkingEffort: effort }
  }
  return payloadData
}

function mapHarnessNetworkError(e, config) {
  const reason = e?.errMsg || e?.message || ''
  if (config.harnessUrl?.startsWith('http://') && /url not in domain list|合法域名/i.test(reason)) {
    throw Error('当前为 HTTP 测试服，请先在右上角「…」开启「打开调试」后再试')
  }
  throw Error('智能助手服务暂未连接，请稍后再试')
}

function mapHarnessStatusError(reply, path, family, familyCode) {
  if (reply.statusCode === 401) throw Error('请先完成微信登录验证')
  const aiDenied = reply.data?.code === 'AI_NOT_ENABLED' ||
    (reply.statusCode === 403 && typeof reply.data?.error === 'string' &&
      /AI_NOT_ENABLED|尚未开通.*AI|尚未开启.*AI/.test(reply.data.error))
  if (aiDenied) {
    family.setAiEnabled?.(false, familyCode)
    const err = Error(reply.data?.error || '当前家庭尚未开启芽芽 AI 助手，请联系管理员在后台开启')
    err.code = 'AI_NOT_ENABLED'
    throw err
  }
  if (reply.statusCode === 403) throw Error('请确认已加入当前家庭')
  if (reply.statusCode !== 200) {
    if (path.startsWith('/api/v1/speech/')) {
      const msg = typeof reply.data?.error === 'string' && /[\u4e00-\u9fa5]/.test(reply.data.error)
        ? reply.data.error
        : '语音服务暂未就绪，请稍后再试'
      throw Error(msg)
    }
    throw Error('芽芽暂时没能回复，请稍后再试')
  }
}

async function callHarness(path, { method = 'POST', data = {}, operation } = {}) {
  if (!pgConfig || !HARNESS_PATHS.includes(path)) throw Error('智能助手服务暂未连接，请稍后再试')
  const { family, config, selected, subject, checkFamily } = await prepareHarnessCall(operation, !path.startsWith('/api/v1/inventory/'))
  let retriedColdStart = false
  let chunked = Boolean(operation && path.endsWith('/stream') && canStreamHarness(config))
  async function send(options, timeout) {
    for (;;) {
      checkFamily()
      const events = stream.reader(operation?.handlers)
      let chunkSeen = false
      const request = { ...options }
      if (operation && !chunked) request.url = config.harnessUrl + '/api/v1/chat'
      if (chunked) Object.assign(request, { enableChunked: true, dataType: 'text', responseType: 'arraybuffer',
        header: { ...request.header, Accept: 'text/event-stream, application/json' } })
      let reply
      try {
        reply = await httpRequest(request, timeout, (task, cancel) => {
          if (!operation) return
          operation.cancel = cancel
          if (operation.stopped) return cancel()
          if (chunked) task?.onChunkReceived?.(({ data }) => {
            if (operation.stopped) return
            chunkSeen = true
            try { checkFamily(); events.push(data) } catch (e) { cancel(e) }
          })
        })
      } catch (e) {
        checkFamily()
        if (e?.message === '回复中断，请重试') throw e
        const reason = e?.errMsg || e?.message || ''
        const unsupportedChunk = (/chunk/i.test(reason) && /not support|unsupported|不支持/i.test(reason)) ||
          /cronet|cleartext|err_http2|err_quic|err_spdy|protocol_error/i.test(reason)
        if (chunked && !chunkSeen && unsupportedChunk) {
          observedChunking = false
          if (path.endsWith('/stream')) {
            const err = Error('CHUNK_UNSUPPORTED')
            err.reason = 'CHUNK_UNSUPPORTED'
            throw err
          }
          chunked = false
          continue
        }
        mapHarnessNetworkError(e, config)
      } finally {
        if (operation) operation.cancel = null
      }
      checkFamily()
      if (chunked && [404, 405, 501].includes(reply.statusCode)) {
        chunked = false
        continue
      }
      if (chunked && reply.statusCode === 200) {
        try { return { ...reply, data: events.finish(reply.data) } } catch (_) { throw Error('回复中断，请重试') }
      }
      if (chunked && !reply.data?.code) {
        try { reply.data = events.finish(reply.data) } catch (_) {}
      }
      if (reply.statusCode !== 503 && reply.data?.code !== 'SERVICE_NOT_READY') return reply
      // Both an auth refresh and a cold container can race cancellation.
      if (retriedColdStart) throw Error('芽芽暂时没能回复，请稍后再试')
      retriedColdStart = true
      await new Promise((resolve) => setTimeout(resolve, 1200))
    }
  }
  const payloadData = normalizeChatPayload(path, data, selected.familyCode)
  const reply = await pgRequest({
    url: config.harnessUrl + path, method, data: payloadData
  }, subject || undefined, 120000, send, true)
  checkFamily()
  if (path.startsWith('/api/v1/speech/') && typeof reply.data === 'string') {
    try { reply.data = JSON.parse(reply.data) } catch (_) {}
  }
  mapHarnessStatusError(reply, path, family, selected.familyCode)
  return reply.data
}

async function streamHarnessViaJobs(data, operation) {
  if (!pgConfig) throw Error('智能助手服务暂未连接，请稍后再试')
  const { family, config, selected, subject, checkFamily } = await prepareHarnessCall(operation)
  const payloadData = normalizeChatPayload('/api/v1/chat/jobs', data, selected.familyCode)
  const sendPlain = async (options, timeout) => {
    checkFamily()
    try {
      return await httpRequest(options, timeout, (_task, cancel) => {
        operation.cancel = cancel
        if (operation.stopped) cancel()
      })
    } catch (e) {
      checkFamily()
      mapHarnessNetworkError(e, config)
    } finally {
      operation.cancel = null
    }
  }
  let retriedColdStart = false
  let createdReply
  for (;;) {
    createdReply = await pgRequest({
      url: config.harnessUrl + '/api/v1/chat/jobs',
      method: 'POST',
      data: payloadData
    }, subject || undefined, 30000, sendPlain, true)
    checkFamily()
    if ([404, 405, 501].includes(createdReply.statusCode)) {
      return callHarness('/api/v1/chat', { data, operation })
    }
    if (createdReply.statusCode !== 503 && createdReply.data?.code !== 'SERVICE_NOT_READY') break
    if (retriedColdStart) throw Error('芽芽暂时没能回复，请稍后再试')
    retriedColdStart = true
    await new Promise((resolve) => setTimeout(resolve, 1200))
  }
  mapHarnessStatusError(createdReply, '/api/v1/chat/jobs', family, selected.familyCode)
  if (typeof createdReply.data?.message === 'string' && !createdReply.data?.jobId) {
    return createdReply.data
  }
  const jobId = createdReply.data?.jobId
  if (typeof jobId !== 'string' || !jobId) {
    throw Error('芽芽暂时没能回复，请稍后再试')
  }

  let activeCancel = null
  let cancelSent = false
  const sendCancel = () => {
    if (cancelSent) return
    cancelSent = true
    pgRequest({
      url: `${config.harnessUrl}/api/v1/chat/jobs/${encodeURIComponent(jobId)}/cancel`,
      method: 'POST',
      data: { familyCode: selected.familyCode }
    }, subject || undefined, 5000, httpRequest, true).catch(() => {})
  }
  operation.cancel = () => {
    activeCancel?.()
    sendCancel()
  }
  if (operation.stopped) {
    sendCancel()
    throw Error('已停止回复')
  }

  const sendPoll = async (options, timeout) => {
    checkFamily()
    try {
      return await httpRequest(options, timeout, (_task, cancel) => {
        activeCancel = cancel
        if (operation.stopped) cancel()
      })
    } finally {
      activeCancel = null
    }
  }

  let cursor = 0
  let finalReply = null
  let transientRetries = 0
  const deadline = Date.now() + 120000
  try {
    while (Date.now() < deadline) {
      checkFamily()
      const pollUrl = `${config.harnessUrl}/api/v1/chat/jobs/${encodeURIComponent(jobId)}?after=${cursor}&waitMs=1500&familyCode=${encodeURIComponent(selected.familyCode)}`
      let pollReply
      try {
        pollReply = await pgRequest({
          url: pollUrl,
          method: 'GET',
          header: { 'x-family-code': selected.familyCode }
        }, subject || undefined, 20000, sendPoll, true)
        transientRetries = 0
      } catch (e) {
        if (operation.stopped) {
          sendCancel()
          throw Error('已停止回复')
        }
        try {
          checkFamily()
        } catch (familyErr) {
          sendCancel()
          throw familyErr
        }
        if (e?.reason === 'IDENTITY_CHANGED' || /微信身份已切换|家庭已切换|云环境已切换|微信登录/.test(e?.message || '')) {
          sendCancel()
          throw e
        }
        if (transientRetries < 1) {
          transientRetries += 1
          await new Promise((resolve) => setTimeout(resolve, 250))
          continue
        }
        sendCancel()
        throw Error('回复中断，请重试')
      }
      try {
        checkFamily()
      } catch (familyErr) {
        sendCancel()
        throw familyErr
      }
      if (pollReply.statusCode === 401) throw Error('请先完成微信登录验证')
      if (pollReply.statusCode === 403) {
        mapHarnessStatusError(pollReply, '/api/v1/chat/jobs', family, selected.familyCode)
      }
      if (pollReply.statusCode !== 200 || !pollReply.data || typeof pollReply.data !== 'object') {
        throw Error('回复中断，请重试')
      }
      const list = Array.isArray(pollReply.data.events) ? pollReply.data.events : []
      for (const item of list) {
        const seq = Number(item?.seq) || 0
        if (seq > cursor) cursor = seq
        const name = item?.event
        if (name === 'done') {
          finalReply = item.data
          continue
        }
        try {
          stream.dispatchEvent(name, item?.data, operation?.handlers)
        } catch (err) {
          if (err?.code === 'AI_NOT_ENABLED') family.setAiEnabled?.(false, selected.familyCode)
          throw err
        }
      }
      const nextCursor = Number(pollReply.data.cursor) || 0
      if (nextCursor > cursor) cursor = nextCursor
      if (finalReply) {
        if (typeof finalReply?.message !== 'string') throw Error('芽芽暂时没能回复，请重试')
        return finalReply
      }
      if (pollReply.data.finished) {
        throw Error('回复中断，请重试')
      }
    }
    sendCancel()
    throw Error('回复中断，请重试')
  } finally {
    operation.cancel = null
  }
}

function streamHarness(data, handlers = {}) {
  const operation = { stopped: false, cancel: null, handlers }
  let cancelWait
  // Real iOS devices can deliver chunks over HTTPS even when both canIUse probes return false,
  // while cleartext http:// on real devices uses non-chunked HTTP long-poll jobs for live streaming.
  const run = async () => {
    if (canStreamHarness(pgConfig)) {
      try {
        return await callHarness('/api/v1/chat/stream', { data, operation })
      } catch (e) {
        if (e?.reason === 'CHUNK_UNSUPPORTED' && !operation.stopped) {
          return streamHarnessViaJobs(data, operation)
        }
        throw e
      }
    }
    return streamHarnessViaJobs(data, operation)
  }
  const promise = new Promise((resolve, reject) => {
    cancelWait = reject
    run().then(resolve, reject)
  })
  return { promise, abort() {
    if (operation.stopped) return
    operation.stopped = true
    operation.cancel?.()
    cancelWait(Error('已停止回复'))
  } }
}

async function cacheCleartextMedia(fileID, fullUrl) {
  if (!fullUrl || !fullUrl.startsWith('http://')) return fullUrl
  const fs = typeof wx !== 'undefined' && wx.getFileSystemManager?.()
  const dir = typeof wx !== 'undefined' && wx.env?.USER_DATA_PATH
  const name = String(fileID || '').split('/').pop()
  if (!fs || !dir || !name || !/^anxinya-[a-z0-9-]+\.[a-z0-9]+$/i.test(name)) return fullUrl
  const dest = dir + '/' + name
  try {
    if (typeof fs.accessSync === 'function') {
      fs.accessSync(dest)
      return dest
    }
  } catch (_) {
    /* Not cached locally yet; download over wx.request so iOS WKWebView ATS never blocks http:// <image>. */
  }
  try {
    const dl = await httpRequest({ url: fullUrl, method: 'GET', responseType: 'arraybuffer' }, 20000)
    const size = dl?.data?.byteLength ?? dl?.data?.length ?? 0
    if (dl.statusCode === 200 && size > 0 && typeof fs.writeFileSync === 'function') {
      fs.writeFileSync(dest, dl.data)
      return dest
    }
    if (dl.statusCode === 404 || dl.statusCode === 403) return ''
  } catch (_) {
    return ''
  }
  return fullUrl
}

async function pgSignMedia(mediaFiles, openid) {
  const urls = {}
  if (!Array.isArray(mediaFiles) || !mediaFiles.length || !pgConfig) return urls
  for (let offset = 0; offset < mediaFiles.length; offset += 50) {
    const batch = mediaFiles.slice(offset, offset + 50)
    const paths = batch.map((fileID) => {
      const parts = String(fileID).split('/')
      return parts[4] + '/' + parts[5]
    })
    try {
      const res = await pgRequest({
        url: `${pgConfig.baseUrl}/v1/storages/object/sign/${pgConfig.bucket}`,
        method: 'POST',
        data: { expiresIn: MEDIA_URL_TTL_SECONDS, paths }
      }, openid)
      if (res.statusCode === 200 && Array.isArray(res.data)) {
        await Promise.all(res.data.map(async (item, index) => {
          const signed = item && (item.fullSignedURL || item.signedURL)
          if (!signed) return
          const full = signed.startsWith('http') ? signed : pgConfig.baseUrl + signed
          const resolved = await cacheCleartextMedia(batch[index], full)
          if (resolved) urls[batch[index]] = resolved
        }))
      }
    } catch (_) {
      /* A temporarily unavailable file must not block the journal. */
    }
  }
  return urls
}

async function pgRpc(action, payload = {}, openid) {
  const res = await pgRequest({
    url: `${pgConfig.baseUrl}/v1/rdb/rest/rpc/anxinya_rpc`,
    method: 'POST',
    data: {
      payload: {
        ...payload,
        action,
        careVersion: 1,
        clientToken: clientToken()
      }
    }
  }, openid, undefined, httpRequest, Boolean(payload.careOps?.length || action.endsWith('Original') || action === 'readWeRun'))
  if (res.statusCode === 403) throw Object.assign(Error('无权访问该家庭或档案'), { reason:'FAMILY_FORBIDDEN' })
  if (res.statusCode < 200 || res.statusCode >= 300 || !res.data || typeof res.data !== 'object') {
    throw Error('云服务暂未连接')
  }
  if (res.data.error) {
    const e = Error(res.data.error.message || '请求失败')
    e.reason = res.data.error.code
    throw e
  }
  return res.data
}

function defaultSnapshot() {
  return {
    babies: [
      {
        id: uid(),
        name: '宝宝',
        sex: 'girls',
        birth: dateKey(),
        gest: 40,
        delivery: '顺产',
        stage: 0
      }
    ]
  }
}

async function withMediaUrls(result) {
  if (!result || typeof result !== 'object') return result
  const mediaUrlsExpireAt = Date.now() + MEDIA_URL_TTL_SECONDS * 1000
  const mediaUrls = await pgSignMedia(result.mediaFiles, result.openid)
  const out = { ...result, mediaUrls, mediaUrlsExpireAt }
  delete out.mediaFiles
  return out
}

async function originals(familyCode, rows, openid) {
  const result = []
  for (const r of rows) {
    if (!r.photo || r.photo.startsWith('cloud://')) { result.push(r); continue }
    const path = 'cloud://private/anxinya/' + familyCode + '/' + r.photo.split('/').pop()
    const bytes = wx.getFileSystemManager().readFileSync(r.photo,'base64')
    if (!bytes || bytes.length > 6990508) throw Error('请重新选择 5 MiB 以内的原件')
    const reply = await pgRpc('uploadOriginal',{ familyCode,path,bytes },openid)
    if (!reply.ok) throw Error('原件待上传')
    result.push({ ...r, photo:path })
  }
  return result
}
async function readOriginal(id,path) {
  const family = require('./family')
  const who = family.wechatSubject()
  if (!who) throw Error('需要本人的微信身份')
  const data = { familyCode:family.code(),id,path }
  const { ticket } = await pgRpc('signOriginal',data,who)
  const { bytes } = await pgRpc('readOriginal',{ ...data,ticket },who)
  if (!bytes || who !== family.wechatSubject() || data.familyCode !== family.code()) throw Error('请重新打开')
  const local = wx.env.USER_DATA_PATH + '/private-' + uid() + '.' + path.split('.').pop()
  const fs = wx.getFileSystemManager()
  fs.writeFileSync(local,bytes,'base64')
  setTimeout(() => { try { fs.unlinkSync(local) } catch (_) {} },60000)
  return local
}

async function callPg(action, data = {}, openid) {
  if (action === 'resolveJdProduct') {
    return jd.resolve(data.url, (url) => callHarness('/api/v1/inventory/jd-page', { data: { url } }))
  }

  if (action === 'createFamily') {
    const snapshot = ws.merge({}, (data.snapshot?.babies?.length || data.snapshot?.resources?.length) ? data.snapshot : defaultSnapshot())
    const created = await pgRpc('createFamily', { ...data, snapshot }, openid)
    return withMediaUrls(created)
  }

  if (action === 'syncFamily') {
    if (!data.snapshot) {
      const state = await pgRpc('getFamilyState', { familyCode: data.familyCode }, openid)
      return withMediaUrls(state)
    }
    let state = await pgRpc('getFamilyState', { familyCode: data.familyCode }, openid)
    if (data.careOps?.length && !Array.isArray(state.care)) throw Error('需要支持个人档案的云端与本人身份')
    const ops = await originals(data.familyCode,data.careOps || [],openid)
    for (let attempt = 0; attempt < 8; attempt++) {
      // A previously visible shared task may have been withdrawn while offline.
      const careOps = ops.filter(r => !r.rev || state.care.some(v => v.id === r.id))
      const merged = ws.mergeFamily(state.snapshot, data.snapshot)
      const saved = await pgRpc('saveFamilySnapshot', {
        familyCode: data.familyCode,
        expectedRevision: state.revision,
        ...(careOps.length ? { careOps } : {}),
        snapshot: merged
      }, openid)
      if (!saved.conflict) return withMediaUrls(saved)
      state = ops.length ? await pgRpc('getFamilyState', { familyCode:data.familyCode },openid) : saved
    }
    throw Error('云端同步繁忙，请稍后重试')
  }

  const reply = await pgRpc(action, data, openid)
  return reply.snapshot ? withMediaUrls(reply) : reply
}

async function call(action, data = {}, openid) {
  if (!pgConfig) throw Error('云服务暂未连接')
  return callPg(action, data, openid)
}

async function resolveJdProduct(url) {
  try {
    return await call('resolveJdProduct', { url })
  } catch (_) {
    return {}
  }
}

async function uploadSingleFile(code, name, path, openid) {
  const fs = wx.getFileSystemManager && wx.getFileSystemManager()
  if (!fs || typeof fs.readFileSync !== 'function') throw Error('文件系统不可用')
  const bytes = fs.readFileSync(path)
  const ext = name.split('.').pop().toLowerCase()
  const res = await pgRequest(
    {
      url: `${pgConfig.baseUrl}/v1/storages/object/${pgConfig.bucket}/${code}/${name}`,
      method: 'POST',
      header: {
        'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
        'x-upsert': 'true'
      },
      data: bytes
    },
    openid, 30000
  )
  if (res.statusCode < 200 || res.statusCode >= 300) throw Error('待上传')
  // The journal's SQL validator uses this logical namespace for every storage bucket.
  return { fileID: `cloud://${pgConfig.envId}/anxinya/${code}/${name}` }
}

function findLocalMedia(cloudPath, localFiles) {
  const fs = typeof wx !== 'undefined' && wx.getFileSystemManager?.()
  if (!fs || typeof fs.readFileSync !== 'function') return ''
  const check = (candidate) => {
    if (!candidate || typeof candidate !== 'string') return ''
    try {
      if (typeof fs.accessSync === 'function') fs.accessSync(candidate)
      else fs.readFileSync(candidate)
      return candidate
    } catch (_) {
      return ''
    }
  }
  const mapped = check(localFiles?.[cloudPath])
  if (mapped) return mapped
  const name = String(cloudPath || '').split('/').pop()
  if (name && /^anxinya-[a-z0-9-]+\.[a-z0-9]+$/i.test(name) && wx.env?.USER_DATA_PATH) {
    return check(wx.env.USER_DATA_PATH + '/' + name)
  }
  return ''
}

async function uploadMedia(code, snapshot, openid, localFiles) {
  const copy = JSON.parse(JSON.stringify(snapshot))
  const uploaded = new Map(),
    files = {}
  let incomplete = false
  async function upload(path) {
    if (path.startsWith('/assets/')) return path
    if (path.startsWith('cloud://')) {
      const envOfPath = path.split('/')[2]
      if (!pgConfig?.envId || envOfPath === pgConfig.envId) return path
      const localPath = findLocalMedia(path, localFiles)
      if (!localPath) return path
      path = localPath
    }
    if (!uploaded.has(path)) {
      const name = path.split('/').pop()
      try {
        if (!/^anxinya-[a-z0-9-]+\.[a-z0-9]+$/i.test(name)) throw Error('无本机媒体文件')
        const file = await uploadSingleFile(code, name, path, openid)
        if (!file.fileID) throw Error('待上传')
        uploaded.set(path, file.fileID)
        files[file.fileID] = path
      } catch (_) {
        // Sync the care entry now; keep the local attachment queued for the next successful upload.
        incomplete = true
        uploaded.set(path, '')
      }
    }
    return uploaded.get(path)
  }
  for (const b of [...copy.babies, ...(copy.resources || [])]) {
    const ready = []
    for (const r of b.records) {
      if (r.photo) r.photo = await upload(r.photo)
      if (r.audio) r.audio = await upload(r.audio)
      if (Array.isArray(r.photos)) {
        const photos = []
        for (const path of r.photos) photos.push(await upload(path))
        // A gallery is one revision. Publish it only once all of its photos are available.
        if (photos.includes('')) continue
        r.photos = photos
      }
      ready.push(r)
    }
    b.records = ready
    for (const d of Object.values(b.days)) for (const m of d.meals) if (m.photo) m.photo = await upload(m.photo)
    if (b.comments) {
      for (const [id, c] of Object.entries(b.comments)) {
        if (!c?.audio) continue
        c.audio = await upload(c.audio)
        // A voice comment is only its recording. Publish it once the audio is available.
        if (!c.audio) delete b.comments[id]
      }
      if (!Object.keys(b.comments).length) delete b.comments
    }
  }
  return { snapshot: copy, files, incomplete }
}

function askFamilyAgent(data = {}) {
  const effort = data.thinkingEffort !== undefined || data.thinking !== undefined
    ? data
    : { ...data, thinkingEffort: 'medium', thinking: true }
  return callHarness('/api/v1/chat', { data: effort })
}

function askFamilyAgentStream(data = {}, handlers = {}) {
  const effort = data.thinkingEffort !== undefined || data.thinking !== undefined
    ? data
    : { ...data, thinkingEffort: 'medium', thinking: true }
  return streamHarness(effort, handlers)
}

module.exports = {
  configure,
  init,
  available: () => Boolean(pgConfig),
  isPg: () => Boolean(pgConfig),
  defaultEnv: () => pgConfig?.envId || getConfig(configOverride).envId,
  activeEnv: () => pgConfig?.envId || '',
  cleartext: () => /^http:\/\//i.test((pgConfig || getConfig(configOverride)).baseUrl),
  call,
  callHarness,
  streamHarness,
  askFamilyAgent,
  askFamilyAgentStream,
  warmHarness,
  resolveJdProduct,
  readOriginal,
  uploadMedia
}

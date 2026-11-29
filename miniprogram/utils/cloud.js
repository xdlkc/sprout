const ws = require('./workspace')
const { uid } = require('./seed')
const { dateKey } = require('./date')
const jd = require('./jd-html')

const DEFAULT_PG_ENV = '<your-env-id>'
const PG_ENVIRONMENTS = {
  [DEFAULT_PG_ENV]: {
    envId: DEFAULT_PG_ENV,
    wxProviderId: '<your-wechat-appid>',
    baseUrl: 'https://<your-env-id>.api.tcloudbasegateway.com',
    bucket: 'anxinya',
    publishableKey:
      '<your-publishable-key>'
  }
}
const CLIENT_TOKEN_KEY = 'anxinya.cloud.client_token.v1'
const DEVICE_ID_KEY = 'anxinya.cloud.device_id.v1'
const PG_SESSION_PREFIX = 'anxinya.cloud.pg_session.v1.'
const MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav'
}

let ready = false,
  mode = '',
  environment = '',
  pgConfig = null

function init(env) {
  const requested = String(env || '').trim()
  environment = requested
  ready = false
  mode = ''
  pgConfig = null

  const targetPg = PG_ENVIRONMENTS[requested || DEFAULT_PG_ENV]
  if (typeof wx !== 'undefined' && typeof wx.request === 'function' && (!requested || PG_ENVIRONMENTS[requested])) {
    const sessionKey = PG_SESSION_PREFIX + targetPg.envId
    pgConfig = { ...targetPg, sessionKey, session: wx.getStorageSync(sessionKey) || null, authPending: null }
    environment = targetPg.envId
    mode = 'pg'
    ready = true
    return
  }

  if (!wx.cloud || !wx.cloud.init) return
  try {
    wx.cloud.init({ env: requested || undefined, traceUser: true })
    mode = 'wx'
    ready = true
  } catch (_) {
    /* Local journals are always available. */
  }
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

function httpRequest(options, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    if (typeof wx.request !== 'function') return reject(Error('云服务暂未连接'))
    const timer = setTimeout(() => reject(Error('云服务连接超时')), timeoutMs)
    const done = (fn) => (val) => {
      clearTimeout(timer)
      fn(val)
    }
    try {
      const request = wx.request({
        ...options,
        timeout: timeoutMs,
        success: done(resolve),
        fail: done(reject)
      })
      if (options.redirect === 'manual' && request?.onHeadersReceived) {
        request.onHeadersReceived(({ header, statusCode }) => {
          if ((!statusCode || (statusCode >= 300 && statusCode < 400)) && (header?.Location || header?.location))
            done(resolve)({ statusCode: statusCode || 302, header })
        })
      }
    } catch (e) {
      clearTimeout(timer)
      reject(e)
    }
  })
}

function checkPgEnvironment(config) {
  if (config !== pgConfig) throw Error('云环境已切换，请重试')
}

async function pgAuthRequest(config, path, data) {
  checkPgEnvironment(config)
  const res = await httpRequest({
    url: config.baseUrl + '/auth/v1/' + path,
    method: 'POST',
    header: {
      Authorization: 'Bearer ' + config.publishableKey,
      'x-device-id': deviceId(),
      'Content-Type': 'application/json'
    },
    data
  })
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
    if (session?.sub || config !== pgConfig) throw error
    return config.publishableKey
  }).finally(() => { config.authPending = null })
  return config.authPending
}

async function pgRequest(options, expectedOpenid, timeoutMs) {
  const config = pgConfig
  let force = false
  for (let attempt = 0; ; attempt++) {
    const bearer = await ensurePgBearer(force)
    checkPgEnvironment(config)
    // A fresh wx.login can select a different caregiver mid-sync, even within a shared family.
    const sameAccount = !expectedOpenid || (bearer === config.publishableKey
      ? expectedOpenid.startsWith('tcb_')
      : expectedOpenid === config.session.sub)
    if (!sameAccount) {
      const error = Error('微信身份已切换')
      error.reason = 'IDENTITY_CHANGED'
      throw error
    }
    const res = await httpRequest({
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

async function pgSignMedia(mediaFiles, openid) {
  const urls = {}
  if (!Array.isArray(mediaFiles) || !mediaFiles.length || !pgConfig) return urls
  const paths = mediaFiles.map((fileID) => {
    const parts = String(fileID).split('/')
    return parts[4] + '/' + parts[5]
  })
  try {
    const res = await pgRequest({
      url: `${pgConfig.baseUrl}/v1/storages/object/sign/${pgConfig.bucket}`,
      method: 'POST',
      data: { expiresIn: 3600, paths }
    }, openid)
    if (res.statusCode === 200 && Array.isArray(res.data)) {
      res.data.forEach((item, index) => {
        const signed = item && (item.fullSignedURL || item.signedURL)
        if (signed) {
          urls[mediaFiles[index]] = signed.startsWith('http') ? signed : pgConfig.baseUrl + signed
        }
      })
    }
  } catch (_) {
    /* A temporarily unavailable file must not block the journal. */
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
        clientToken: clientToken()
      }
    }
  }, openid)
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
  const mediaUrls = await pgSignMedia(result.mediaFiles, result.openid)
  const out = { ...result, mediaUrls }
  delete out.mediaFiles
  return out
}

async function callPg(action, data = {}, openid) {
  if (action === 'resolveJdProduct') {
    return jd.resolve(data.url, async (url) => {
      const res = await httpRequest({
        url, method: 'GET', header: { Accept: 'text/html' }, redirect: 'manual', dataType: 'text'
      }, 4000)
      return {
        location: res.header?.Location || res.header?.location,
        body: !res.statusCode || res.statusCode === 200 ? res.data : ''
      }
    })
  }

  if (action === 'createFamily') {
    const snapshot = ws.merge({}, data.snapshot && data.snapshot.babies?.length ? data.snapshot : defaultSnapshot())
    const created = await pgRpc('createFamily', { ...data, snapshot }, openid)
    return withMediaUrls(created)
  }

  if (action === 'syncFamily') {
    if (!data.snapshot) {
      const state = await pgRpc('getFamilyState', { familyCode: data.familyCode }, openid)
      return withMediaUrls(state)
    }
    let state = await pgRpc('getFamilyState', { familyCode: data.familyCode }, openid)
    for (let attempt = 0; attempt < 8; attempt++) {
      const merged = ws.mergeFamily(state.snapshot, data.snapshot)
      const saved = await pgRpc('saveFamilySnapshot', {
        familyCode: data.familyCode,
        expectedRevision: state.revision,
        snapshot: merged
      }, openid)
      if (!saved.conflict) return withMediaUrls(saved)
      state = saved
    }
    throw Error('云端同步繁忙，请稍后重试')
  }

  const reply = await pgRpc(action, data, openid)
  return reply.snapshot ? withMediaUrls(reply) : reply
}

function invokeWx(method, options) {
  return new Promise((resolve, reject) => {
    if (!ready || mode !== 'wx' || typeof wx.cloud?.[method] !== 'function') return reject(Error('云服务暂未连接'))
    const timer = setTimeout(() => reject(Error('云服务连接超时')), method === 'uploadFile' ? 30000 : 10000)
    const success = (value) => {
      clearTimeout(timer)
      resolve(value)
    }
    const fail = (e) => {
      clearTimeout(timer)
      reject(e)
    }
    try {
      const request = wx.cloud[method]({
        ...options,
        ...(environment ? { config: { env: environment } } : {}),
        success,
        fail
      })
      if (request && request.then) request.then(success, fail)
    } catch (e) {
      fail(e)
    }
  })
}

async function call(action, data = {}, openid) {
  if (!ready) throw Error('云服务暂未连接')
  if (mode === 'pg') return callPg(action, data, openid)
  const reply = await invokeWx('callFunction', { name: 'anxinya-sync', data: { ...data, action } })
  const result = reply && reply.result
  if (!result) throw Error('云服务暂未连接')
  if (result.error) {
    const e = Error(result.error.message)
    e.reason = result.error.code
    throw e
  }
  return result
}

async function resolveJdProduct(url) {
  try {
    return await call('resolveJdProduct', { url })
  } catch (_) {
    return {}
  }
}

async function uploadSingleFile(code, name, path, openid) {
  if (mode === 'pg') {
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
    return { fileID: `cloud://${pgConfig.envId}/anxinya/${code}/${name}` }
  }
  return invokeWx('uploadFile', {
    cloudPath: 'anxinya/' + code + '/' + name,
    filePath: path
  })
}

async function uploadMedia(code, snapshot, openid) {
  const copy = JSON.parse(JSON.stringify(snapshot))
  const uploaded = new Map(),
    files = {}
  let incomplete = false
  async function replace(row, field) {
    const path = row[field]
    if (!path || path.startsWith('/assets/') || path.startsWith('cloud://')) return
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
    row[field] = uploaded.get(path)
  }
  for (const b of copy.babies) {
    for (const r of b.records) {
      await replace(r, 'photo')
      await replace(r, 'audio')
    }
    for (const d of Object.values(b.days)) for (const m of d.meals) await replace(m, 'photo')
  }
  return { snapshot: copy, files, incomplete }
}

module.exports = {
  init,
  available: () => ready,
  isPg: () => mode === 'pg',
  defaultEnv: () => DEFAULT_PG_ENV,
  activeEnv: () => environment,
  call,
  resolveJdProduct,
  uploadMedia
}

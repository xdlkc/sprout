const ws = require('./workspace')
const { uid } = require('./seed')
const { dateKey } = require('./date')
const jd = require('./jd-html')

const DEFAULT_PG_ENV = '<your-env-id>'
const PG_ENVIRONMENTS = {
  [DEFAULT_PG_ENV]: {
    envId: DEFAULT_PG_ENV,
    baseUrl: 'https://<your-env-id>.api.tcloudbasegateway.com',
    bucket: 'anxinya',
    publishableKey:
      '<your-publishable-key>'
  }
}
const CLIENT_TOKEN_KEY = 'anxinya.cloud.client_token.v1'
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
    pgConfig = targetPg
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

async function pgSignMedia(mediaFiles) {
  const urls = {}
  if (!Array.isArray(mediaFiles) || !mediaFiles.length || !pgConfig) return urls
  const paths = mediaFiles.map((fileID) => {
    const parts = String(fileID).split('/')
    return parts[4] + '/' + parts[5]
  })
  try {
    const res = await httpRequest({
      url: `${pgConfig.baseUrl}/v1/storages/object/sign/${pgConfig.bucket}`,
      method: 'POST',
      header: {
        Authorization: 'Bearer ' + pgConfig.publishableKey,
        'Content-Type': 'application/json'
      },
      data: { expiresIn: 3600, paths }
    })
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

async function pgRpc(action, payload = {}) {
  const res = await httpRequest({
    url: `${pgConfig.baseUrl}/v1/rdb/rest/rpc/anxinya_rpc`,
    method: 'POST',
    header: {
      Authorization: 'Bearer ' + pgConfig.publishableKey,
      'Content-Type': 'application/json'
    },
    data: {
      payload: {
        ...payload,
        action,
        clientToken: clientToken()
      }
    }
  })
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
  const mediaUrls = await pgSignMedia(result.mediaFiles)
  const out = { ...result, mediaUrls }
  delete out.mediaFiles
  return out
}

async function callPg(action, data = {}) {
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
    const created = await pgRpc('createFamily', { ...data, snapshot })
    return withMediaUrls(created)
  }

  if (action === 'syncFamily') {
    if (!data.snapshot) {
      const state = await pgRpc('getFamilyState', { familyCode: data.familyCode })
      return withMediaUrls(state)
    }
    let state = await pgRpc('getFamilyState', { familyCode: data.familyCode })
    for (let attempt = 0; attempt < 8; attempt++) {
      const merged = ws.mergeFamily(state.snapshot, data.snapshot)
      const saved = await pgRpc('saveFamilySnapshot', {
        familyCode: data.familyCode,
        expectedRevision: state.revision,
        snapshot: merged
      })
      if (!saved.conflict) return withMediaUrls(saved)
      state = saved
    }
    throw Error('云端同步繁忙，请稍后重试')
  }

  const reply = await pgRpc(action, data)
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

async function call(action, data = {}) {
  if (!ready) throw Error('云服务暂未连接')
  if (mode === 'pg') return callPg(action, data)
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

async function uploadSingleFile(code, name, path) {
  if (mode === 'pg') {
    const fs = wx.getFileSystemManager && wx.getFileSystemManager()
    if (!fs || typeof fs.readFileSync !== 'function') throw Error('文件系统不可用')
    const bytes = fs.readFileSync(path)
    const ext = name.split('.').pop().toLowerCase()
    const res = await httpRequest(
      {
        url: `${pgConfig.baseUrl}/v1/storages/object/${pgConfig.bucket}/${code}/${name}`,
        method: 'POST',
        header: {
          Authorization: 'Bearer ' + pgConfig.publishableKey,
          'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
          'x-upsert': 'true'
        },
        data: bytes
      },
      30000
    )
    if (res.statusCode < 200 || res.statusCode >= 300) throw Error('待上传')
    return { fileID: `cloud://${pgConfig.envId}/anxinya/${code}/${name}` }
  }
  return invokeWx('uploadFile', {
    cloudPath: 'anxinya/' + code + '/' + name,
    filePath: path
  })
}

async function uploadMedia(code, snapshot) {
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
        const file = await uploadSingleFile(code, name, path)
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

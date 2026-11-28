let ready = false,
  environment = ''
function init(env) {
  environment = env || ''
  ready = false
  if (!wx.cloud || !wx.cloud.init) return
  try {
    wx.cloud.init({ env: env || undefined, traceUser: true })
    ready = true
  } catch (_) {
    /* Local journals are always available. */
  }
}
function invoke(method, options) {
  return new Promise((resolve, reject) => {
    if (!ready || typeof wx.cloud[method] !== 'function') return reject(Error('云服务暂未连接'))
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
  const reply = await invoke('callFunction', { name: 'anxinya-sync', data: { ...data, action } })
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
        const file = await invoke('uploadFile', {
          cloudPath: 'anxinya/' + code + '/' + name,
          filePath: path
        })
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
module.exports = { init, available: () => ready, call, resolveJdProduct, uploadMedia }

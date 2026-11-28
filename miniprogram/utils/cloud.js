let ready = false
function init(env) {
  ready = false
  if (!wx.cloud || !wx.cloud.init) return
  try {
    wx.cloud.init({ env: env || undefined, traceUser: true })
    ready = true
  } catch (_) { /* Local journals are always available. */ }
}
function invoke(method, options) {
  return new Promise((resolve, reject) => {
    if (!ready || typeof wx.cloud[method] !== 'function') return reject(Error('云服务暂未连接'))
    const request = wx.cloud[method]({ ...options, success: resolve, fail: reject })
    if (request && request.then) request.then(resolve, reject)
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
  try { return await call('resolveJdProduct', { url }) } catch (_) { return {} }
}
async function uploadMedia(code, snapshot) {
  const copy = JSON.parse(JSON.stringify(snapshot))
  const uploaded = new Map()
  async function replace(row, field) {
    const path = row[field]
    if (!path || path.startsWith('/assets/') || path.startsWith('cloud://')) return
    const name = path.split('/').pop()
    if (!/^anxinya-[a-z0-9-]+\.[a-z0-9]+$/i.test(name)) throw Error('媒体文件暂未保存')
    if (!uploaded.has(path)) {
      const file = await invoke('uploadFile', { cloudPath: 'anxinya/' + code + '/' + name, filePath: path })
      if (!file.fileID) throw Error('媒体文件上传未完成')
      uploaded.set(path, file.fileID)
    }
    row[field] = uploaded.get(path)
  }
  for (const b of copy.babies) {
    for (const r of b.records) {
      await replace(r, 'photo')
      await replace(r, 'audio')
    }
    for (const d of Object.values(b.days))
      for (const m of d.meals) await replace(m, 'photo')
  }
  return copy
}
module.exports = { init, available: () => ready, call, resolveJdProduct, uploadMedia }

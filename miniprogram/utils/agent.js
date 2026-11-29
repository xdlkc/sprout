const media = require('./media')
const journal = require('./agent-journal')
const DEFAULT_ENDPOINT = 'http://127.0.0.1:4399'
const connectionKey = 'anxinya.agent.connection.v1'
const providerIds = ['kimi', 'glm', 'minimax', 'deepseek']
const imageLimit = 5 * 1024 * 1024
// Loom accepts 20 MiB per request. Leave room for its prompts, tools and journal context.
const encodedImageBudget = 18 * 1024 * 1024
const api = '/api/v1/'

function connection(endpoint, token) {
  const base = (endpoint || DEFAULT_ENDPOINT).trim().replace(/\/+$/, '')
  const match = /^https?:\/\/(?:[a-z\d.-]+|\[[\da-f:]+\])(?::(\d{1,5}))?$/i.exec(base)
  if (!match || (match[1] && (+match[1] < 1 || +match[1] > 65535)))
    throw Error('请输入完整的 Harness 地址，例如 ' + DEFAULT_ENDPOINT)
  return { endpoint: base, token: (token || '').trim() }
}
function loadConnection() {
  const saved = wx.getStorageSync(connectionKey) || {}
  return connection(saved.endpoint, saved.token)
}
function saveConnection(endpoint, token) {
  const config = connection(endpoint, token)
  wx.setStorageSync(connectionKey, config)
  return config
}
function request(config, path, method = 'GET', data) {
  const header = { Accept: 'application/json' }
  if (config.token) header.Authorization = 'Bearer ' + config.token
  if (data != null) header['Content-Type'] = 'application/json'
  return new Promise((resolve, reject) => wx.request({
    url: config.endpoint + path, method, data, header, dataType: 'json',
    timeout: path === api + 'chat' ? 300000 : path === api + 'providers/ping' ? 105000 : 15000,
    success(res) {
      const body = res.data
      if (res.statusCode >= 200 && res.statusCode < 300 && body && typeof body === 'object') return resolve(body)
      const message = res.statusCode === 403 ? '访问被拒绝，请核对 Harness 地址与 LAN 令牌' :
        body?.error || 'Harness 返回异常（HTTP ' + res.statusCode + '）'
      reject(Object.assign(Error(message), { disconnected: res.statusCode === 401 || res.statusCode === 403 }))
    },
    fail() { reject(Object.assign(Error('无法连接 Harness，请检查服务、地址和网络后重试'), { disconnected: true })) }
  }))
}
function providerView(config) {
  const active = config.providers.find((p) => p.id === config.defaultProvider)
  if (!active || !config.defaultModel) throw Error('Harness 模型配置不完整')
  return {
    provider: active.id, model: config.defaultModel,
    providerLabel: active.name + ' (' + config.defaultModel.replace(active.id + '/', '') + ')',
    providers: config.providers.filter((p) => providerIds.includes(p.id)).map((p) => ({
      id: p.id, name: p.name.replace(/^Loom · /, ''), enabled: p.enabled,
      model: p.models.find((m) => m.id === p.defaultModel && m.available !== false)?.id ||
        p.models.find((m) => m.available !== false)?.id || ''
    })),
    models: active.models.map((m) => ({ id: m.id, name: m.id.replace(active.id + '/', ''), available: m.available !== false }))
  }
}
async function choosePhotos(count) {
  if (!count) return []
  await media.permission()
  const options = { count, sourceType: ['album', 'camera'], sizeType: ['compressed'] }
  let files
  if (wx.chooseMedia) {
    const result = await media.call((o) => wx.chooseMedia(o), { ...options, mediaType: ['image'] })
    files = result.tempFiles.map((f) => ({ path: f.tempFilePath, size: f.size }))
  } else {
    const result = await media.call((o) => wx.chooseImage(o), options)
    files = result.tempFilePaths.map((path, i) => ({ path, size: result.tempFiles?.[i]?.size }))
  }
  return Promise.all(files.slice(0, count).map((f) => f.size > imageLimit ? compressPhoto(f.path) : f.path))
}
async function compressPhoto(path) {
  if (!wx.compressImage) throw Error('照片过大，请选择较小的图片')
  const result = await media.call((o) => wx.compressImage(o), { src: path, quality: 65 })
  return result.tempFilePath
}
function readImage(path) {
  const data = wx.getFileSystemManager().readFileSync(path, 'base64')
  if (!data || data.length > Math.ceil(imageLimit / 3) * 4) throw Error('照片为空或超过 5 MiB')
  const ext = (path.match(/\.([a-z]+)$/i) || [])[1]?.toLowerCase()
  const mime = data.startsWith('/9j/') ? 'jpeg' : data.startsWith('iVBOR') ? 'png' :
    data.startsWith('R0lGOD') ? 'gif' : data.startsWith('UklGR') ? 'webp' : ext === 'jpg' ? 'jpeg' : ext
  if (!['jpeg', 'png', 'gif', 'webp'].includes(mime)) throw Error('请选择 JPEG、PNG、GIF 或 WebP 照片')
  return { dataUrl: 'data:image/' + mime + ';base64,' + data }
}
async function imagePayload(paths) {
  if (paths.length > 3) throw Error('每次最多添加 3 张照片')
  const images = paths.map(readImage)
  const largest = images.map((image, index) => ({ index, size: image.dataUrl.length }))
    .sort((a, b) => b.size - a.size)
  let total = largest.reduce((sum, file) => sum + file.size, 0)
  for (const { index, size } of largest) {
    if (total <= encodedImageBudget) break
    const smaller = readImage(await compressPhoto(paths[index]))
    if (smaller.dataUrl.length < size) {
      images[index] = smaller
      total -= size - smaller.dataUrl.length
    }
  }
  if (total > encodedImageBudget) throw Error('照片总量过大，请更换较小的照片后发送')
  return images
}
function traceBadges(trace = []) {
  const badges = new Set()
  for (const e of trace) {
    if (e.type === 'tool.call' && e.name) badges.add(e.name)
    if (e.type === 'tool.result' && e.skill && !e.isError) badges.add('Skill · ' + e.skill)
    if (e.type === 'vision.routed') badges.add('vision.routed · ' + e.model)
  }
  return [...badges]
}
function revisions(rows) {
  const undone = new Set(rows.map((r) => r.rollback_of))
  const active = new Set()
  return rows.map((r) => {
    const canRollback = r.status === 'applied' && !undone.has(r.id) && !active.has(r.target)
    if (canRollback) active.add(r.target)
    const status = undone.has(r.id) ? '已回滚' :
      ({ applied: '已应用', rejected: '已拒绝', rolled_back: '回滚记录' }[r.status] || r.status)
    return { id: r.id, target: r.target, reason: r.reason, status, date: r.created_at, canRollback }
  })
}
module.exports = {
  api, DEFAULT_ENDPOINT, loadConnection, saveConnection, request, providerView, choosePhotos,
  imagePayload, traceBadges, revisions, ...journal
}

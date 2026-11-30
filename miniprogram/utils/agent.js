const media = require('./media')
const journal = require('./agent-journal')
const cloud = require('./cloud')
const { normalizeThinkingEffort } = require('./agent-workbench')
const imageLimit = 5 * 1024 * 1024
const encodedImageBudget = 18 * 1024 * 1024

function withThinkingPayload(data = {}) {
  if (data.thinkingEffort === undefined && data.thinking === undefined) return data
  const effort = normalizeThinkingEffort(data)
  return { ...data, thinking: effort !== 'off', thinkingEffort: effort }
}

async function chat(data) {
  const reply = await cloud.callHarness('/api/v1/chat', { data: withThinkingPayload(data) })
  if (typeof reply?.message !== 'string') throw Error('芽芽暂时没能回复，请稍后再试')
  return reply
}
function startChat(data, handlers) {
  return cloud.streamHarness(withThinkingPayload(data), handlers)
}
async function choosePhotos(count) {
  const files = await media.choosePhotoFiles(count)
  return Promise.all(files.map((f) => f.size > imageLimit ? compressPhoto(f.path) : f.path))
}
async function compressPhoto(path) {
  if (!wx.compressImage) throw Error('照片过大，请选择较小的图片')
  const result = await media.call((o) => wx.compressImage(o), { src: path, quality: 65 })
  return result.tempFilePath
}
async function readImage(path) {
  let data
  try {
    const fs = wx.getFileSystemManager()
    data = fs.readFile
      ? (await media.call((options) => fs.readFile(options), { filePath: path, encoding: 'base64' })).data
      : fs.readFileSync(path, 'base64')
  } catch (_) {
    const error = Error('照片已失效，重试时可重新选择')
    error.needsPhotos = true
    throw error
  }
  if (!data || data.length > Math.ceil(imageLimit / 3) * 4) throw Error('照片为空或超过 5 MiB')
  const ext = (path.match(/\.([a-z]+)$/i) || [])[1]?.toLowerCase()
  const mime = data.startsWith('/9j/') ? 'jpeg' : data.startsWith('iVBOR') ? 'png' :
    data.startsWith('R0lGOD') ? 'gif' : data.startsWith('UklGR') ? 'webp' : ext === 'jpg' ? 'jpeg' : ext
  if (!['jpeg', 'png', 'gif', 'webp'].includes(mime)) throw Error('请选择 JPEG、PNG、GIF 或 WebP 照片')
  return { dataUrl: 'data:image/' + mime + ';base64,' + data }
}
async function imagePayload(paths) {
  if (paths.length > 3) throw Error('每次最多添加 3 张照片')
  const images = await Promise.all(paths.map(readImage))
  const largest = images.map((image, index) => ({ index, size: image.dataUrl.length }))
    .sort((a, b) => b.size - a.size)
  let total = largest.reduce((sum, file) => sum + file.size, 0)
  for (const { index, size } of largest) {
    if (total <= encodedImageBudget) break
    const smaller = await readImage(await compressPhoto(paths[index]))
    if (smaller.dataUrl.length < size) {
      images[index] = smaller
      total -= size - smaller.dataUrl.length
    }
  }
  if (total > encodedImageBudget) throw Error('照片总量过大，请更换较小的照片后发送')
  return images
}
module.exports = { chat, startChat, warm: cloud.warmHarness, choosePhotos, imagePayload, ...journal }

const media = require('./media')
const journal = require('./agent-journal')
const cloud = require('./cloud')
const imageLimit = 5 * 1024 * 1024
const encodedImageBudget = 18 * 1024 * 1024

async function chat(data) {
  const reply = await cloud.callHarness('/api/v1/chat', { data })
  if (typeof reply?.message !== 'string') throw Error('芽芽暂时没能回复，请稍后再试')
  return reply
}
async function choosePhotos(count) {
  if (!count) return []
  const options = { count, sourceType: ['album', 'camera'], sizeType: ['compressed'] }
  let files
  if (wx.chooseMedia) {
    const result = await media.permission((o) => wx.chooseMedia(o), { ...options, mediaType: ['image'] })
    files = result.tempFiles.map((f) => ({ path: f.tempFilePath, size: f.size }))
  } else {
    const result = await media.permission((o) => wx.chooseImage(o), options)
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
module.exports = { chat, choosePhotos, imagePayload, ...journal }

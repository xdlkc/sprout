const privacy = require('./privacy')
privacy.init()
const family = require('./family')
const { uid } = require('./seed')
function toast(title) {
  wx.showToast({ title, icon: 'none' })
}
function tactile() {
  try {
    if (family.info().member.prefs.haptic && wx.vibrateShort) wx.vibrateShort({ type: 'light', fail() {} })
  } catch (_) {}
}
function call(api, opts = {}) {
  return new Promise((resolve, reject) => api({ ...opts, success: resolve, fail: reject }))
}
async function permission(api, options) {
  // Start gated APIs in the tap. WeChat resumes the original call after consent.
  if ((!api || !wx.onNeedPrivacyAuthorization) && wx.requirePrivacyAuthorize)
    await call((opts) => wx.requirePrivacyAuthorize(opts))
  if (api) return call(api, options)
}
async function choosePhotoFiles(maxCount) {
  const count = Math.min(9, Math.floor(maxCount))
  if (!(count > 0)) return []
  const options = { count, sourceType: ['album', 'camera'], sizeType: ['compressed'] }
  if (wx.chooseMedia) {
    const result = await permission((opts) => wx.chooseMedia(opts), { ...options, mediaType: ['image'] })
    return result.tempFiles.slice(0, count).map((file) => ({ path: file.tempFilePath, size: file.size }))
  }
  const result = await permission((opts) => wx.chooseImage(opts), options)
  return result.tempFilePaths.slice(0, count).map((path, i) => ({ path, size: result.tempFiles?.[i]?.size }))
}
async function choosePhotos(maxCount = 9) {
  return (await choosePhotoFiles(maxCount)).map((file) => file.path)
}
async function choosePhoto() {
  return (await choosePhotos(1))[0]
}
function prefix() {
  return wx.env.USER_DATA_PATH + '/anxinya-'
}
function keep(path, kind = 'image') {
  if (!path || path.startsWith('/assets/') || path.startsWith('cloud://') || path.startsWith(prefix())) return path || ''
  const ext = (path.match(/\.(png|jpe?g|webp|gif|heic|heif|mp3|m4a|aac)$/i) || [
    null,
    kind === 'audio' ? 'mp3' : 'jpg'
  ])[1]
  const dest = prefix() + uid() + '.' + ext
  try {
    wx.getFileSystemManager().copyFileSync(path, dest)
  } catch (_) {
    discard(dest)
    throw Error('文件保存失败，请检查存储空间后重试')
  }
  return dest
}
function discard(path) {
  if (path && path.startsWith(prefix())) {
    try {
      wx.getFileSystemManager().unlinkSync(path)
    } catch (_) {}
  }
}
function attachments(row) {
  return [row.photo, row.audio, ...(row.photos || [])].filter(Boolean)
}
function localAttachments(row) {
  return row ? attachments(row).map(family.mediaSource).filter((path) => path.startsWith(prefix())) : []
}
function discardRemoved(previous, next) {
  const removed = new Set(previous)
  for (const path of localAttachments(next)) removed.delete(path)
  if (!removed.size) return
  // A synced ID and a local path can still refer to the same file in another entry.
  family.visitMedia(family.load(), (row, field) => removed.delete(family.mediaSource(row[field])))
  removed.forEach(discard)
}
// File copies and the journal commit form one user action. Failed writes can be retried.
function commitMedia(draft, old, commit) {
  const next = { ...draft }, added = new Map(), previous = localAttachments(old)
  const copy = (path, kind) => {
    if (added.has(path)) return added.get(path)
    const saved = keep(path, kind)
    if (saved !== path) added.set(path, saved)
    return saved
  }
  let result
  try {
    for (const key of ['photo', 'audio']) {
      if (draft[key]) next[key] = copy(draft[key], key)
    }
    if (draft.photos) {
      if (draft.photos.length > 9) throw Error('每次最多添加 9 张照片')
      next.photos = draft.photos.map((path) => copy(path, 'image'))
    }
    result = commit(next)
  } catch (e) {
    added.forEach(discard)
    throw e
  }
  discardRemoved(previous, next)
  return result
}
function play(owner, src, onEnd) {
  stop(owner)
  if (!wx.createInnerAudioContext) return toast('此环境无法播放录音')
  const audio = wx.createInnerAudioContext()
  owner._audio = audio
  owner._audioEnd = typeof onEnd === 'function' ? onEnd : null
  audio.obeyMuteSwitch = false
  audio.src = family.mediaSource(src)
  audio.onEnded(() => stop(owner))
  audio.onError(() => {
    stop(owner)
    toast('录音无法播放')
  })
  audio.play()
  return audio
}
function stop(owner) {
  const done = owner._audioEnd
  owner._audioEnd = null
  if (owner._audio) {
    owner._audio.destroy()
    owner._audio = null
  }
  if (done) done()
}
function copy(data, message) {
  const text = String(data ?? '')
  wx.setClipboardData({
    data: text,
    success: () => toast(message || '已复制'),
    fail(err) {
      if (/disagree|cancel|104|privacy permission is not authorized/i.test((err?.errMsg || '') + ' ' + (err?.errno || '')))
        return toast('请先同意隐私保护指引后再复制')
      wx.showModal?.({ title: '请长按下方内容复制', content: text, showCancel: false, confirmText: '知道了' })
      toast('复制失败，请长按文字复制')
    }
  })
}
function photoError(e) {
  if (!/cancel/i.test(e.errMsg || '')) toast('未能选择照片，请检查微信隐私授权')
}
function previewPhotos(rows, { id, index }) {
  const urls = rows.find((r) => r.id === id)?.photos
  if (urls?.[index] === '') {
    toast('正在重新加载照片')
    return family.sync()
  }
  if (urls?.[index]) wx.previewImage({ current: urls[index], urls: urls.filter(Boolean) })
}
module.exports = {
  toast,
  tactile,
  call,
  permission,
  choosePhotoFiles,
  choosePhotos,
  previewPhotos,
  choosePhoto,
  commitMedia,
  discard,
  localAttachments,
  discardRemoved,
  play,
  stop,
  copy,
  photoError
}

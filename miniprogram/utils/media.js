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
async function permission() {
  if (wx.requirePrivacyAuthorize) await call((opts) => wx.requirePrivacyAuthorize(opts))
}
async function choosePhoto() {
  await permission()
  const result = await call((opts) => wx.chooseMedia(opts), {
    count: 1,
    mediaType: ['image'],
    sourceType: ['album', 'camera'],
    sizeType: ['compressed']
  })
  return result.tempFiles[0].tempFilePath
}
function prefix() {
  return wx.env.USER_DATA_PATH + '/anxinya-'
}
function keep(path, kind = 'image') {
  if (!path || path.startsWith('/assets/') || path.startsWith('cloud://') || path.startsWith(prefix())) return path || ''
  const ext = (path.match(/\.(png|jpe?g|webp|heic|mp3|m4a|aac)$/i) || [
    null,
    kind === 'audio' ? 'mp3' : 'jpg'
  ])[1]
  const dest = prefix() + uid() + '.' + ext
  try {
    wx.getFileSystemManager().copyFileSync(path, dest)
  } catch (_) {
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
// File copies and the journal commit form one user action. Failed writes can be retried.
function commitMedia(draft, old, commit) {
  const next = { ...draft },
    added = []
  try {
    for (const key of ['photo', 'audio']) {
      if (!draft[key]) continue
      next[key] = keep(draft[key], key)
      if (next[key] !== draft[key]) added.push(next[key])
    }
    commit(next)
  } catch (e) {
    added.forEach(discard)
    throw e
  }
  if (old) for (const key of ['photo', 'audio']) if (old[key] !== next[key]) discard(old[key])
}
function play(owner, src) {
  stop(owner)
  if (!wx.createInnerAudioContext) return toast('此环境无法播放录音')
  const audio = wx.createInnerAudioContext()
  owner._audio = audio
  audio.src = family.mediaSource(src)
  audio.onEnded(() => stop(owner))
  audio.onError(() => {
    stop(owner)
    toast('录音无法播放')
  })
  audio.play()
}
function stop(owner) {
  if (owner._audio) {
    owner._audio.destroy()
    owner._audio = null
  }
}
function copy(data, message) {
  wx.setClipboardData({
    data,
    success: () => toast(message || '已复制'),
    fail: () => toast('复制失败，请长按文字复制')
  })
}
function photoError(e) {
  if (!/cancel/i.test(e.errMsg || '')) toast('未能选择照片，请检查微信隐私授权')
}
module.exports = {
  toast,
  tactile,
  call,
  permission,
  choosePhoto,
  commitMedia,
  discard,
  play,
  stop,
  copy,
  photoError
}

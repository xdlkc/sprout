// RecorderManager is a process-wide singleton in WeChat Mini-Programs, and older
// base libraries register onStop/onError without reliable offStop removal.
let manager
let activeSession = null

function ensureManager() {
  if (!wx.getRecorderManager) return null
  if (!manager) {
    manager = wx.getRecorderManager()
    manager.onStop((res) => {
      const session = activeSession
      activeSession = null
      if (session && !session.cancelled) session.onStop?.(res?.tempFilePath || '', res)
    })
    manager.onError((err) => {
      const session = activeSession
      activeSession = null
      if (session && !session.cancelled) session.onError?.(err)
    })
  }
  return manager
}

function start(options = {}) {
  if (activeSession) throw Error('录音正在结束')
  const rec = ensureManager()
  if (!rec) throw Error('当前环境不支持录音')
  const session = {
    cancelled: false,
    onStop: options.onStop,
    onError: options.onError,
    stop() {
      if (activeSession === session) rec.stop()
    },
    cancel() {
      if (activeSession !== session) return
      session.cancelled = true
      activeSession = null
      try { rec.stop() } catch (_) {}
    },
    isActive: () => activeSession === session
  }
  activeSession = session
  try {
    const startOpts = {
      duration: options.duration || 30000,
      format: options.format || 'mp3'
    }
    if (options.sampleRate) startOpts.sampleRate = options.sampleRate
    if (options.numberOfChannels) startOpts.numberOfChannels = options.numberOfChannels
    if (options.encodeBitRate) startOpts.encodeBitRate = options.encodeBitRate
    rec.start(startOpts)
  } catch (err) {
    if (activeSession === session) activeSession = null
    throw err
  }
  return session
}

module.exports = { start }

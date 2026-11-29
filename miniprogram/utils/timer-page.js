const store = require('./store')
const { oppositeSide } = require('./timers')
const { tactile, toast } = require('./media')

function openNursing({ audio, ...params } = {}, onOpen) {
  const query = Object.entries(params)
    .filter(([, value]) => value != null && value !== '')
    .map(([key, value]) => key + '=' + encodeURIComponent(value))
    .join('&')
  wx.navigateTo({
    url: '/pages/nursing/index' + (query ? '?' + query : ''),
    success(res) {
      if (audio) res.eventChannel.emit('voiceNote', audio)
      if (onOpen) onOpen()
    },
    fail: () => toast('亲喂页面暂时无法打开')
  })
}

function runTimer(type, action, values = {}) {
  try {
    const before = store.baby().timers[type]
    const fields = action === 'finish' && before?.way === '吸奶器'
      ? { way: before.way, pumpedMl: before.pumpedMl, ...values } : values
    const saved = store.timer(type, action, fields)
    tactile()
    if (action === 'switch') {
      const side = values.side || oppositeSide(before.side)
      toast((saved ? '已记' + before.side + ' · ' : '') + '开始' + side + '计时')
    } else if (action === 'pause') toast(before.anchor == null ? '已继续计时' : '已暂停')
    else if (action === 'finish') toast('计时已保存')
    else if (action === 'reset') toast('本侧已重新计时')
    else if (action === 'cancel') toast('已放弃本次计时')
  } catch (e) {
    toast(e.message)
  }
}
module.exports = { openNursing, runTimer }

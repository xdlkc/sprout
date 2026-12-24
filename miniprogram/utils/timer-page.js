const store = require('./store')
const care = require('./care')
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
// Direct nursing saves the completed side on switch. A pump switch discards its time.
const timerConfirmation = {
  requestTimerChange(action) {
    const timer = store.baby()?.timers.breast
    if (!timer) return this.refresh()
    const pump = timer.way === '吸奶器'
    const name = timer.side + (pump ? '吸奶' : '亲喂')
    const switching = action === 'switch'
    const discard = action === 'cancel'
    const target = switching ? oppositeSide(timer.side) : timer.side
    const title = discard ? '放弃这次' + name + '？' : switching ? '换到' + target + '重新计时？' : '重新计时？'
    const warning = {
      detail: discard
        ? '本次时长' + (pump ? '和奶量' : '') + '不会保存。已记入手记的记录不受影响。'
        : name + '的时长将清零，' + target + '从 00:00 开始计时。' + (pump ? '保留已填奶量。' : ''),
      confirm: discard ? '确认放弃' : switching ? '确认换侧' : '确认重计'
    }
    this._timerChange = { action, key: care.current().key, snapshot: JSON.stringify(timer) }
    this.showSheet('timerChange', title, { warning })
  },
  confirmTimerChange() {
    const pending = this._timerChange
    if (!pending || this.data.sheet !== 'timerChange') return
    this._timerChange = null
    this.closeSheet()
    if (pending.key !== care.current().key || JSON.stringify(store.baby()?.timers.breast) !== pending.snapshot) {
      toast('计时已变化，请重新核对')
    } else runTimer('breast', pending.action)
    this.refresh()
  }
}
module.exports = { openNursing, runTimer, timerConfirmation }

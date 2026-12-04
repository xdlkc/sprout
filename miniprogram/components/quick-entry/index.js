const { tiles, ui } = require('../../utils/icons')
const { dateKey, prettyDay, validDay } = require('../../utils/date')
const media = require('../../utils/media')
const recorder = require('../../utils/recorder')
const { parse } = require('../../utils/voice-parser')
const fallback = '可用键盘语音输入，或点选示例'

function startRecording(owner) {
  owner._recordSession = recorder.start({
    duration: 30000,
    format: 'mp3',
    onStop(tempFilePath) {
      owner._recordSession = null
      if (owner._alive) owner.recorded(tempFilePath)
    },
    onError() {
      owner._recordSession = null
      if (owner._alive) {
        owner._nextType = ''
        owner.setData({ recording: false, status: fallback })
      }
    }
  })
}
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    day: String,
    today: String,
    birth: String,
    preferToday: Boolean
  },
  data: {
    tiles,
    ui,
    phrase: '',
    recording: false,
    voice: '',
    status: '',
    reviewHint: '',
    actualToday: '',
    otherDay: '',
    targetDay: '',
    todayLabel: '',
    otherLabel: '',
    examples: ['奶粉120ml', '左边亲喂15分钟', '黄金软糊便', '睡了40分钟']
  },
  observers: {
    'day,today,preferToday'() {
      this.syncTargetDay()
    }
  },
  lifetimes: {
    attached() {
      this._alive = true
      this.syncTargetDay()
    },
    detached() {
      this._alive = false
      this._recordSession?.cancel()
      this._recordSession = null
    }
  },
  methods: {
    updateReview(result) {
      if (result === undefined) {
        const day = this.data.targetDay || this.data.day || dateKey()
        result = parse(this.data.phrase, day, this.data.birth)
      }
      this.setData({ reviewHint: result && result.needsReview ? result.reviewHint : '' })
    },
    syncTargetDay() {
      const actualToday = validDay(this.data.today) ? this.data.today : dateKey()
      const pageDay = validDay(this.data.day) ? this.data.day : actualToday
      const otherDay = pageDay !== actualToday ? pageDay : ''
      const defaultDay = otherDay && !this.data.preferToday ? otherDay : actualToday
      const targetDay = this._manualTarget && [actualToday, otherDay].includes(this._manualTarget)
        ? this._manualTarget
        : defaultDay
      this.setData({
        actualToday,
        otherDay,
        targetDay,
        todayLabel: prettyDay(actualToday),
        otherLabel: otherDay ? prettyDay(otherDay) : ''
      })
      this.updateReview()
    },
    selectTargetDay(e) {
      const day = e.currentTarget.dataset.day
      if (!validDay(day)) return
      this._manualTarget = day
      this.setData({ targetDay: day })
      this.updateReview()
    },
    askAgent() {
      if (this.data.recording) return
      this.triggerEvent('agent')
    },
    writeMoment() {
      const targetDay = this.data.targetDay || this.data.day || dateKey()
      this.triggerEvent('select', { type: 'moment', day: targetDay })
    },
    input(e) {
      this.setData({ phrase: e.detail.value })
      this.updateReview()
    },
    example(e) {
      this.setData({ phrase: e.currentTarget.dataset.v })
      this.updateReview()
    },
    pick(e) {
      const type = e.currentTarget.dataset.type
      if (this.data.recording) {
        this._nextType = type
        this._recordSession?.stop()
        return
      }
      const targetDay = this.data.targetDay || this.data.day || dateKey()
      const parsed = this.data.phrase.trim() ? parse(this.data.phrase, targetDay, this.data.birth) : null
      this.updateReview(parsed)
      const extra = parsed && parsed.type === type ? parsed : {}
      this.triggerEvent('select', { day: targetDay, ...extra, type, audio: this.data.voice })
    },
    parse() {
      const targetDay = this.data.targetDay || this.data.day || dateKey()
      const result = parse(this.data.phrase, targetDay, this.data.birth)
      this.updateReview(result)
      if (!result) {
        const msg = this.data.voice ? '请点选下方记录项目以保存这段语音' : '请输入一条记录，或选择下面的项目'
        this.setData({ status: msg })
        media.toast(msg)
        return
      }
      this.triggerEvent('select', { day: targetDay, ...result, audio: this.data.voice })
    },
    recorded(path) {
      this.setData({ recording: false, voice: path, status: '语音已附上，可用键盘语音填写速记' })
      if (this._nextType) {
        const type = this._nextType
        this._nextType = ''
        const targetDay = this.data.targetDay || this.data.day || dateKey()
        this.triggerEvent('select', { type, day: targetDay, audio: path })
      }
    },
    async listen() {
      if (this.data.recording) {
        this._recordSession?.stop()
        return
      }
      if (this._starting) return
      if (!wx.getRecorderManager) {
        this.setData({ status: fallback })
        return
      }
      this._starting = true
      try {
        await media.permission()
        if (wx.authorize) await media.call((opts) => wx.authorize(opts), { scope: 'scope.record' })
        if (!this._alive) return
        this.setData({ recording: true, status: '录音中，点麦克风结束' })
        startRecording(this)
      } catch (_) {
        if (this._alive) this.setData({ recording: false, status: fallback })
      } finally {
        this._starting = false
      }
    }
  }
})

const { tiles, ui } = require('../../utils/icons')
const media = require('../../utils/media')
const { parse } = require('../../utils/voice-parser')
const fallback = '可用键盘语音输入，或点选示例'
let recorder
let recordingOwner
// RecorderManager is a singleton. Some base libraries offer onStop without offStop.
function startRecording(owner) {
  if (recordingOwner) throw Error('录音正在结束')
  if (!recorder) {
    recorder = wx.getRecorderManager()
    recorder.onStop((e) => {
      const previous = recordingOwner
      recordingOwner = null
      if (previous && previous._alive) previous.recorded(e.tempFilePath)
    })
    recorder.onError(() => {
      const previous = recordingOwner
      recordingOwner = null
      if (previous && previous._alive) {
        previous._nextType = ''
        previous.setData({ recording: false, status: fallback })
      }
    })
  }
  recordingOwner = owner
  try {
    recorder.start({ duration: 30000, format: 'mp3' })
  } catch (error) {
    recordingOwner = null
    throw error
  }
}
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { day: String },
  data: {
    tiles,
    ui,
    phrase: '',
    recording: false,
    voice: '',
    status: '',
    examples: ['奶粉120ml', '左边亲喂15分钟', '黄金软糊便', '睡了40分钟']
  },
  lifetimes: {
    attached() {
      this._alive = true
    },
    detached() {
      this._alive = false
      if (recordingOwner === this) recorder.stop()
    }
  },
  methods: {
    writeMoment() {
      this.triggerEvent('select', { type: 'moment' })
    },
    input(e) {
      this.setData({ phrase: e.detail.value })
    },
    example(e) {
      this.setData({ phrase: e.currentTarget.dataset.v })
    },
    pick(e) {
      const type = e.currentTarget.dataset.type
      if (this.data.recording) {
        this._nextType = type
        recorder.stop()
        return
      }
      this.triggerEvent('select', { type, audio: this.data.voice })
    },
    parse() {
      const result = parse(this.data.phrase, this.data.day)
      if (!result) {
        this.setData({ status: '请输入一条记录，或选择下面的项目' })
        return
      }
      this.triggerEvent('select', { ...result, audio: this.data.voice })
    },
    recorded(path) {
      this.setData({ recording: false, voice: path, status: '语音已附上，可用键盘语音填写速记' })
      if (this._nextType) {
        const type = this._nextType
        this._nextType = ''
        this.triggerEvent('select', { type, audio: path })
      }
    },
    async listen() {
      if (this.data.recording) {
        recorder.stop()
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

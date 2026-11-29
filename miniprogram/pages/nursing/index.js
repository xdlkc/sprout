const store = require('../../utils/store')
const family = require('../../utils/family')
const records = require('../../utils/records')
const timers = require('../../utils/timers')
const media = require('../../utils/media')
const { dateKey, validDay, clamp } = require('../../utils/date')
const { options } = require('../../utils/catalog')
const { headerTop } = require('../../utils/layout')
const { openNursing, runTimer } = require('../../utils/timer-page')

function daily(b, today) {
  const rows = records.onDay(b, today).filter((r) => r.type === 'breast')
  let left = 0, right = 0
  const todayRows = rows.map((r) => {
    left += r.left ?? (r.side === '左侧' ? r.duration : 0)
    right += r.right ?? (r.side === '右侧' ? r.duration : 0)
    return {
      ...records.describe(r), side: r.side, title: (r.left && r.right ? '双侧' : r.side) + ' ·',
      tags: [(r.drained || r.side) + '吸空', r.by].filter(Boolean).join(' · ')
    }
  })
  return {
    todayRows,
    todaySummary: { count: rows.length, left: records.nursingDuration(left), right: records.nursingDuration(right) }
  }
}

Page({
  data: {
    top: 0, large: false, editing: false, mode: 'live', day: '', today: '', birth: '',
    sides: options.sides, presets: [5, 10, 15, 20], draft: {}, draftSide: '左侧', timer: null,
    todayRows: [], todaySummary: {}, lastSummary: '', deleteId: '', error: ''
  },
  onLoad(query = {}) {
    this._query = query
    const channel = this.getOpenerEventChannel?.()
    if (channel?.on) channel.on('voiceNote', (audio) => this.setData({ 'draft.audio': audio }))
    this.setData({ top: headerTop() })
  },
  onShow() {
    this.refresh()
    if (!this._unsubscribe) this._unsubscribe = family.subscribe(() => this.refresh())
  },
  onHide() {
    clearTimeout(this._tick)
    if (this._unsubscribe) this._unsubscribe()
    this._unsubscribe = null
    media.stop(this)
  },
  onUnload() {
    this.onHide()
  },
  scheduleTick(t, now) {
    const midnight = new Date(now)
    midnight.setHours(24, 0, 0, 0)
    let delay = midnight.getTime() - now
    if (this.data.mode === 'live' && t && t.anchor != null)
      delay = Math.min(delay, 1000 - timers.elapsed(t, now) % 1000)
    this._tick = setTimeout(() => {
      const time = Date.now()
      if (dateKey(time) !== this.data.today) return this.refresh()
      const active = store.baby().timers.breast
      this.setData({ timer: timers.display(active, time) })
      this.scheduleTick(active, time)
    }, delay)
  },
  refresh() {
    clearTimeout(this._tick)
    try {
      const state = store.load(), b = store.baby(state), now = Date.now(), today = dateKey(now)
      if (this._babyId && this._babyId !== b.id) throw Error('宝宝档案已切换，请返回重新打开')
      const query = this._query
      const row = query.id && b.records.find((r) => r.type === 'breast' && r.id === query.id)
      if (query.id && !row) throw Error('这条亲喂记录已不存在')
      const last = records.lastBreastSide(b), draftSide = timers.oppositeSide(last)
      const view = {
        today, birth: b.birth, large: state.large, draftSide, error: '',
        lastSummary: last ? '上次' + last + ' · 建议' + draftSide : '暂无历史记录',
        timer: timers.display(b.timers.breast, now), ...daily(b, today)
      }
      if (!this._babyId) {
        const day = validDay(query.day) && query.day >= b.birth && query.day <= today ? query.day : today
        const draft = row ? records.editable(b, row) : records.draft(b, 'breast', day)
        if (!row) {
          draft.side = options.sides.find((s) => query.side === s || query.side === encodeURIComponent(s)) || draftSide
          draft.drained = draft.side
          if (query.minutes && Number.isFinite(Number(query.minutes)))
            draft.minutes = clamp(Math.round(Number(query.minutes)), 1, 45)
          if (this.data.draft.audio) draft.audio = this.data.draft.audio
        }
        this._babyId = b.id
        this._original = row
        const exact = row && (row.duration % 60000 !== 0 || row.duration > 45 * 60000)
        Object.assign(view, {
          draft, day: draft.day, editing: Boolean(row),
          mode: row || draft.day !== today || query.mode === 'manual' ? 'manual' : 'live',
          exactDuration: exact ? records.nursingDuration(row.duration) : '',
          controlMinutes: Math.round(draft.minutes)
        })
      } else if (this.data.mode === 'live' && today !== this.data.today) {
        view.day = today
        view['draft.day'] = today
      }
      this.setData(view)
      this.scheduleTick(b.timers.breast, now)
    } catch (e) {
      this.setData({ error: e.message, deleteId: '' })
    }
  },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else wx.switchTab({ url: '/pages/home/index' })
  },
  selectMode(e) {
    if (!this.data.editing && this.data.day === this.data.today) {
      this.setData({ mode: e.currentTarget.dataset.mode })
      this.refresh()
    }
  },
  timerAction(e) {
    const { action, side } = e.currentTarget.dataset
    const t = this.data.timer
    let command = action
    if (side) command = !t ? 'start' : side === t.side ? 'pause' : 'switch'
    runTimer('breast', command, { day: this.data.day, side })
    this.refresh()
  },
  field(e) {
    const field = e.detail.field || e.currentTarget.dataset.field
    const value = e.detail.value ?? e.currentTarget.dataset.value
    const patch = { ['draft.' + field]: value }
    if (field === 'side') patch['draft.drained'] = value
    if (field === 'day') patch.day = value
    if (field === 'minutes') Object.assign(patch, { controlMinutes: value, exactDuration: '' })
    this.setData(patch)
  },
  play() {
    media.play(this, this.data.draft.audio)
  },
  save() {
    if (this._saved) return
    try {
      if (store.baby().id !== this._babyId) throw Error('宝宝档案已切换，请返回重新打开')
      media.commitMedia(this.data.draft, this._original, (d) => store.saveRecord(d, this._query.id))
      this._saved = true
      media.tactile()
      this.back()
      media.toast('记录已保存')
    } catch (e) { media.toast(e.message) }
  },
  recordAction(e) {
    const { id, action } = e.detail
    if (action === 'edit') return openNursing({ id })
    const row = this.data.todayRows.find((r) => r.id === id)
    if (action === 'delete' && row)
      this.setData({ deleteId: id, deleteLabel: row.side + ' · ' + row.value })
  },
  closeDelete() {
    this.setData({ deleteId: '' })
  },
  deleteRecord() {
    try {
      const row = store.baby().records.find((r) => r.id === this.data.deleteId && r.type === 'breast')
      if (row) {
        store.removeRecord(row.id)
        media.discard(row.audio)
        media.tactile()
        media.toast('记录已删除')
      }
      this.closeDelete()
      this.refresh()
    } catch (e) { media.toast(e.message) }
  }
})

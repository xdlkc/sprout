const appearance = require('../../utils/appearance')
const store = require('../../utils/store')
const family = require('../../utils/family')
const records = require('../../utils/records')
const timers = require('../../utils/timers')
const media = require('../../utils/media')
const { dateKey, timeKey, prettyDay, validDay, clamp } = require('../../utils/date')
const { options } = require('../../utils/catalog')
const { icon } = require('../../utils/icons')
const { headerTop } = require('../../utils/layout')
const { openNursing, runTimer, timerConfirmation } = require('../../utils/timer-page')

function daily(b, today, way) {
  const rows = records.onDay(b, today).filter((r) => r.type === 'breast')
  let left = 0, right = 0, pumpedMl = 0, pumpedMs = 0
  const todayRows = rows.map((r) => {
    const duration = r.duration || 0
    left += r.left ?? (r.side === '左侧' ? duration : 0)
    right += r.right ?? (r.side === '右侧' ? duration : 0)
    const row = { ...records.describe(r), way: r.way || '亲喂', side: r.side }
    if (r.way === '吸奶器') {
      pumpedMl += r.pumpedMl
      pumpedMs += duration
      return row
    }
    return {
      ...row, title: (r.left && r.right ? '双侧' : r.side) + ' ·',
      tags: [(r.drained || r.side) + '吸空', r.by].filter(Boolean).join(' · ')
    }
  })
  return {
    todayRows,
    todaySummary: {
      count: rows.length, left: records.nursingDuration(left), right: records.nursingDuration(right),
      ...(pumpedMl || way === '吸奶器'
        ? { pumpedMl, pumpedDuration: pumpedMs > 0 ? records.nursingDuration(pumpedMs) : '' }
        : {})
    }
  }
}

function queryChoice(choices, value) {
  return choices.find((s) => value === s || value === encodeURIComponent(s))
}
function defaultMode(way, day, today, active) {
  if (day !== today) return 'manual'
  if (active) return way === (active.way || '亲喂') ? 'live' : 'manual'
  return way === '吸奶器' ? 'manual' : 'live'
}
function newDraft(b, day, now, way, query) {
  const d = records.draft(b, 'breast', day, now, way)
  const pumping = way === '吸奶器'
  const side = queryChoice(pumping ? options.pumpSides : options.sides, query.side)
  if (side) {
    d.side = side
    if (!pumping) d.drained = side
  }
  if (query.minutes != null && Number.isFinite(Number(query.minutes)))
    d.minutes = clamp(Math.round(Number(query.minutes)), pumping ? 0 : 1, pumping ? 60 : 45)
  if (pumping && query.pumpedMl != null && Number.isFinite(Number(query.pumpedMl)))
    d.pumpedMl = clamp(Number(query.pumpedMl), 5, 500)
  return d
}

Page({
  ...timerConfirmation,
  toggleNight: appearance.toggle,
  data: {
    night: appearance.read(),
    sun: icon('sun'), moon: icon('moon'),
    top: 0, large: false, editing: false, pumping: false, mode: 'live', day: '', dayLabel: '', today: '', birth: '',
    downIcon: icon('down', '#617168'),
    ways: options.breastWays, sides: options.sides, pumpSides: options.pumpSides, volumes: options.volumes,
    nursingModes: [{ id: 'live', label: '实时计时' }, { id: 'manual', label: '手动补记' }],
    pumpModes: [{ id: 'manual', label: '手动记录' }, { id: 'live', label: '吸奶计时' }],
    presets: [5, 10, 15, 20], pumpMinutes: [0, 10, 15, 20], draft: {}, draftSide: '左侧', timer: null,
    todayRows: [], todaySummary: {}, lastSummary: '', deleteId: '', deleteTitle: '删除这条亲喂记录？', error: '', sheet: ''
  },
  onLoad(query = {}) {
    const mode = queryChoice(options.modes, query.mode)
    this._query = { ...query, way: queryChoice(options.breastWays, query.way),
      mode: mode === '手动补记' ? 'manual' : mode === '实时计时' ? 'live' : query.mode }
    const channel = this.getOpenerEventChannel?.()
    if (channel?.on) channel.on('voiceNote', (audio) => this.setData({ 'draft.audio': audio }))
    this.setData({ top: headerTop() })
  },
  onShow() {
    appearance.apply(this)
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
      const active = store.baby()?.timers.breast
      this.setData({ timer: timers.display(active, time) })
      this.scheduleTick(active, time)
    }, delay)
  },
  refresh() {
    clearTimeout(this._tick)
    try {
      const state = store.load(), b = store.baby(state), now = Date.now(), today = dateKey(now)
      if (!b || this._babyId && this._babyId !== b.id) throw Error('宝宝档案已切换，请返回重新打开')
      const query = this._query
      const row = query.id && b.records.find((r) => r.type === 'breast' && r.id === query.id)
      if (query.id && !row) throw Error('这条亲喂记录已不存在')
      const last = records.lastBreastSide(b), draftSide = timers.oppositeSide(last), active = b.timers.breast
      const view = {
        today, birth: b.birth, large: state.large, draftSide, error: '',
        lastSummary: last ? '上次' + last + '，这次可从' + draftSide + '开始' : '选择一侧开始计时'
      }
      let { draft, mode } = this.data
      if (!this._babyId) {
        const day = validDay(query.day) && query.day >= b.birth && query.day <= today ? query.day : today
        const way = query.way || (day === today && active?.way) || '亲喂'
        draft = row ? records.editable(b, row) : newDraft(b, day, now, way, query)
        if (!row && this.data.draft.audio) draft.audio = this.data.draft.audio
        mode = defaultMode(draft.way, draft.day, today, active)
        if (row || query.mode === 'manual') mode = 'manual'
        else if (query.mode === 'live' && day === today) mode = 'live'
        this._babyId = b.id
        const duration = row?.duration || 0
        const exact = duration % 60000 !== 0 || duration > 45 * 60000
        Object.assign(view, {
          editing: Boolean(row),
          exactDuration: exact ? records.nursingDuration(duration) : '',
          controlMinutes: Math.round(draft.minutes)
        })
      } else if (this.data.mode === 'live' && today !== this.data.today) {
        draft = { ...draft, day: today }
      }
      const activeWay = active && (active.way || '亲喂')
      const otherTimerWay = activeWay && activeWay !== draft.way ? activeWay : ''
      if (otherTimerWay) mode = 'manual'
      if (mode === 'live' && activeWay === '吸奶器')
        draft = { ...draft, side: active.side, pumpedMl: active.pumpedMl }
      this.setData({
        ...view, ...daily(b, today, draft.way), draft, day: draft.day, dayLabel: prettyDay(draft.day), mode, otherTimerWay,
        pumping: draft.way === '吸奶器', timer: otherTimerWay ? null : timers.display(active, now)
      })
      this.scheduleTick(active, now)
    } catch (e) {
      this.setData({ error: e.message, deleteId: '', sheet: '' })
    }
  },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack()
    else wx.switchTab({ url: '/pages/home/index' })
  },
  selectMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (!this.data.editing && this.data.day === this.data.today && !(mode === 'live' && this.data.otherTimerWay)) {
      this.setData({ mode })
      this.refresh()
    }
  },
  selectWay(way) {
    const { draft, editing, day, today } = this.data
    if (editing || way === draft.way || !options.breastWays.includes(way)) return
    const b = store.baby()
    const next = records.draft(b, 'breast', day, Date.now(), way)
    next.time = draft.time
    if (draft.audio) next.audio = draft.audio
    this.setData({ draft: next, mode: defaultMode(way, day, today, b.timers.breast),
      controlMinutes: next.minutes, exactDuration: '' })
    this.refresh()
  },
  showSheet(sheet, sheetTitle, data) {
    this.setData({ sheet, sheetTitle, ...data })
  },
  closeSheet() {
    this.setData({ sheet: '' })
  },
  timerAction(e) {
    const { action, side } = e.currentTarget.dataset
    const { timer: t, day, draft, mode } = this.data
    if (mode !== 'live' || this.data.error || this.data.sheet) return
    if (store.baby()?.id !== this._babyId) return this.refresh()
    let command = action
    if (action === 'start' && t) return
    if (!action && side) command = !t ? 'start' : side === t.side ? 'pause' : 'switch'
    if (command === 'reset' || command === 'cancel' || (command === 'switch' && this.data.pumping))
      return this.requestTimerChange(command)
    const fields = { way: draft.way, day, side }
    if (draft.way === '吸奶器') {
      fields.pumpedMl = draft.pumpedMl
      if (command === 'start') fields.side = draft.side
    }
    runTimer('breast', command, fields)
    this.refresh()
  },
  enterVolume() {
    wx.showModal({
      title: '吸出奶量（ml）', editable: true, content: String(this.data.draft.pumpedMl), placeholderText: '5–500 ml',
      success: ({ confirm, content }) => { if (confirm) this.setVolume(content) }
    })
  },
  setVolume(value) {
    try {
      if (this.data.error || store.baby().id !== this._babyId) return this.refresh()
      const pumpedMl = timers.pumpVolume(value)
      if (this.data.mode === 'live' && this.data.timer) {
        store.timer('breast', 'volume', { way: '吸奶器', pumpedMl })
        this.refresh()
      } else this.setData({ 'draft.pumpedMl': pumpedMl })
    } catch (e) { media.toast(e.message) }
  },
  field(e) {
    const detail = e.detail || {}
    const field = detail.field || e.currentTarget.dataset.field
    const value = detail.value ?? e.currentTarget.dataset.value
    if (field === 'way') return this.selectWay(value)
    if (field === 'pumpedMl') return this.setVolume(value)
    const patch = { ['draft.' + field]: value }
    if (field === 'side' && this.data.draft.way !== '吸奶器') patch['draft.drained'] = value
    if (field === 'day') {
      patch.day = value
      patch.dayLabel = prettyDay(value)
    }
    if (field === 'minutes') Object.assign(patch, { controlMinutes: value, exactDuration: '' })
    this.setData(patch)
  },
  switchToToday() {
    if (this.data.editing) return
    const today = dateKey(), b = store.baby()
    const next = { ...this.data.draft, day: today, time: timeKey() }
    getApp().globalData.day = today
    this.setData({
      draft: next,
      day: today,
      dayLabel: prettyDay(today),
      today,
      mode: defaultMode(next.way, today, today, b.timers.breast)
    })
    this.refresh()
  },
  play() {
    media.play(this, this.data.draft.audio)
  },
  save() {
    if (this._saved) return
    try {
      if (store.baby().id !== this._babyId) throw Error('宝宝档案已切换，请返回重新打开')
      store.saveRecord(this.data.draft, this._query.id)
      if (!this.data.editing && this.data.draft.day === this.data.today && getApp().globalData.day !== this.data.today) {
        getApp().globalData.day = this.data.today
      }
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
      this.setData({ deleteId: id, deleteTitle: row.way === '吸奶器' ? '删除这条吸奶记录？' : '删除这条亲喂记录？',
        deleteLabel: row.side + ' · ' + row.value })
  },
  closeDelete() {
    this.setData({ deleteId: '' })
  },
  deleteRecord() {
    try {
      const row = store.baby().records.find((r) => r.id === this.data.deleteId && r.type === 'breast')
      if (row) {
        store.deleteRecord(row.id)
        media.tactile()
        media.toast('记录已删除')
      }
      this.closeDelete()
      this.refresh()
    } catch (e) { media.toast(e.message) }
  }
})

const { create } = require('../../utils/page')
const { feedSummary } = require('../../utils/journey')
const store = require('../../utils/store')
const care = require('../../utils/care')
const family = require('../../utils/family')
const rec = require('../../utils/records')
const forecast = require('../../utils/forecast')
const viewer = require('../../utils/viewer')
const agent = require('../../utils/agent')
const { previewPhotos, toast } = require('../../utils/media')
const timers = require('../../utils/timers')
const { openNursing, runTimer, timerConfirmation } = require('../../utils/timer-page')
const { dateKey, prettyDay } = require('../../utils/date')
const { headerTop } = require('../../utils/layout')
const { tiles, icon, art } = require('../../utils/icons')
const { filters, labels, groups, tones } = require('../../utils/catalog')
const { askHint } = require('../../utils/ask-hint')
function resolveOnboardingInset() {
  try {
    const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync?.()
    const capsule = wx.getMenuButtonBoundingClientRect?.()
    const top = capsule?.top || Math.max(0, headerTop() - 32)
    const rightPad =
      capsule?.left && win?.windowWidth
        ? Math.min(132, Math.max(96, Math.ceil(win.windowWidth - capsule.left + 8)))
        : 100
    return { top, rightPad }
  } catch (_) {
    return { top: Math.max(0, headerTop() - 32), rightPad: 100 }
  }
}
const TIMELINE_PREVIEW_LIMIT = 5
const BOTTLE_UNDO_MS = 6000
const primaryTiles = [
  ['breast', '亲喂', true],
  ['bottle', '瓶喂', true],
  ['diaper', '换尿布', false],
  ['sleep', '睡眠', true]
].map(([type, label, micro]) => ({
  type,
  label,
  micro,
  art: type === 'diaper' ? icon('diaper', '#886630') : art(type)
}))
const diaperChoices = [
  ['poop', '大便'],
  ['pee', '小便']
].map(([type, label]) => ({ type, label, art: art(type), tone: tones[type] }))
const metricIcons = [
  icon('bottle', '#b16543'), icon('heart', '#557e65'),
  icon('diaper', '#4a7b96'), icon('moon', '#856394')
]
Page(
  create(0, {
    data: {
      tiles,
      primaryTiles,
      nightDiaper: icon('diaper', '#efbd98'),
      quickPlus: icon('plus', '#28634f'),
      nightPlus: icon('plus', '#a5dcbc'),
      diaperChoices,
      filters,
      homeFilters: filters.slice(0, 4),
      momentArt: art('moment'),
      babyFace: icon('baby', '#995632'),
      filter: 0,
      statIndex: 0,
      timers: [],
      bottleReceipt: null,
      rows: [],
      previewRows: [],
      timelineExpanded: false,
      timelineHasMore: false,
      forecast: { isToday: false },
      viewerSummary: null,
      viewerOpen: {},
      briefLoading: false,
      briefSpeaking: false,
      onboardingInset: resolveOnboardingInset()
    },
    view(b, day) {
      this._forecastAt = Date.now()
      const briefScope = b.id + ':' + day
      if (this._briefScope && this._briefScope !== briefScope) this.stopBrief()
      this._briefScope = briefScope
      const s = rec.stats(b, day)
      const receipt = this._bottleUndo
      if (receipt && (receipt.context !== this._context || receipt.day !== day || receipt.expires <= Date.now() ||
        !b.records.some(r => r.id === receipt.id && JSON.stringify(r) === receipt.snapshot))) this.clearBottleUndo()
      const rows = rec.filterDay(b, day, this.data.filter)
      const timelineScope = b.id + ':' + day + ':' + this.data.filter
      const timelineHasMore = rows.length > TIMELINE_PREVIEW_LIMIT
      const timelineExpanded =
        this._timelineScope === timelineScope && Boolean(this.data.timelineExpanded) && timelineHasMore
      this._timelineScope = timelineScope
      return {
        ...rec.momentCounts(rec.recentMoments(b.records)),
        askHint: askHint(b, { viewer: store.load().viewMode === 'viewer' }),
        dateFull: prettyDay(day, true),
        count: s.count,
        bottleMl: s.ml,
        bottleCount: s.bottleCount,
        pumpedMl: s.pumpedMl,
        pumpedCount: s.pumpedCount,
        pumpedMinutes: s.pumpedMinutes,
        pumpedDuration: s.pumpedDuration,
        defaultBottleMl: family.info().member.prefs.defaultBottleMl,
        bottleMilk: rec.draft(b, 'bottle', day).milk,
        quickSide: timers.oppositeSide(rec.lastBreastSide(b)),
        activeTimers: { breast: !!b.timers.breast, sleep: !!b.timers.sleep },
        stats: rec.dailyMetrics(s).map((metric, i) => ({
          ...metric,
          image: metricIcons[i],
          sub: i === 0 && s.pumpedMl > 0 ? '吸 ' + s.pumpedMl + ' ml' : ''
        })),
        timers: Object.values(b.timers).map((t) => timers.display(t)),
        forecast: forecast.predict(b, day),
        viewerSummary: viewer.buildViewerSummary(b, day),
        onboardingInset: resolveOnboardingInset(),
        rows,
        previewRows: rows.slice(0, TIMELINE_PREVIEW_LIMIT),
        timelineHasMore,
        timelineExpanded
      }
    },
    toggleOnboardingLarge() {
      this.run(() => store.large(!this.data.large), '', false)
    },
    shown() {
      clearInterval(this._interval)
      const briefScope = (this.data.babyId || '') + ':' + (this.data.day || '')
      if (this._briefScope && this._briefScope !== briefScope) {
        this.stopBrief()
        this._briefScope = briefScope
      }
      if (family.needsMediaSync()) family.sync()
      this._forecastAt = Date.now()
      this._interval = setInterval(() => {
        const now = dateKey()
        if (this.data.pregnant) {
          if (now !== this.data.today && !this.data.sheet) { this.setData({ day:now }); this.refresh() }
          return
        }
        if (now !== this.data.today) {
          this._forecastAt = Date.now()
          if (!this.data.sheet) {
            if (this.data.day === this.data.today) {
              getApp().globalData.day = now
              this.setData({ day: now })
            }
            this.refresh()
          } else {
            this.setData({ today: now, forecast: forecast.predict(store.baby(), this.data.day) })
          }
          return
        }
        const patch = {}
        if (this.data.timers.length) {
          patch.timers = Object.values(store.baby().timers).map((t) => timers.display(t))
        }
        if (Date.now() - this._forecastAt >= 60000) {
          this._forecastAt = Date.now()
          if (this.data.day === now) {
            const baby = store.baby()
            patch.forecast = forecast.predict(baby, now)
            patch.feed = feedSummary(baby.records, now)
          }
        }
        if (Object.keys(patch).length) this.setData(patch)
      }, 1000)
    },
    hidden() {
      clearInterval(this._interval)
      this.clearBottleUndo()
      this.stopBrief()
    },
    stopBrief() {
      this._briefToken = (this._briefToken || 0) + 1
      const audio = this._briefAudio
      this._briefAudio = null
      if (audio) {
        try { audio.offCanplay?.() } catch (_) {}
        try { audio.offPlay?.() } catch (_) {}
        try { audio.offEnded?.() } catch (_) {}
        try { audio.offStop?.() } catch (_) {}
        try { audio.offError?.() } catch (_) {}
        try { audio.stop?.() } catch (_) {}
        try { audio.destroy?.() } catch (_) {}
      }
      if (this.data.briefLoading || this.data.briefSpeaking) {
        this.setData({ briefLoading: false, briefSpeaking: false })
      }
    },
    async toggleDailyBrief() {
      if (this.data.briefSpeaking || this.data.briefLoading) {
        this.stopBrief()
        return
      }
      const text = this.data.viewerSummary?.speechText
      if (!text) {
        toast('暂无可播报内容')
        return
      }
      if (!wx.createInnerAudioContext) {
        toast('当前环境暂不支持语音播报')
        return
      }
      this.stopBrief()
      const token = this._briefToken
      const babyId = this.data.babyId || ''
      const day = this.data.day || ''
      const cacheKey = `${babyId}:${day}:${text}`
      if (!this._briefClips) this._briefClips = new Map()
      let src = this._briefClips.get(cacheKey) || ''
      if (src && agent.hasCachedSpeech && !agent.hasCachedSpeech(src)) {
        this._briefClips.delete(cacheKey)
        src = ''
      }
      if (!src) {
        this.setData({ briefLoading: true })
        try {
          src = await agent.synthesizeSpeech(text, 'brief-' + babyId + '-' + day)
          if (token !== this._briefToken) return
          this._briefClips.set(cacheKey, src)
        } catch (err) {
          if (token !== this._briefToken) return
          this.setData({ briefLoading: false, briefSpeaking: false })
          const msg = err?.message && /[\u4e00-\u9fff]/.test(err.message)
            ? err.message
            : '语音播报暂不可用，请检查网络或配置'
          toast(msg)
          return
        }
      }
      if (token !== this._briefToken) return
      try {
        wx.setInnerAudioOption?.({ obeyMuteSwitch: false, speakerOn: true, fail() {} })
      } catch (_) {}
      const audio = wx.createInnerAudioContext()
      audio.obeyMuteSwitch = false
      audio.speakerOn = true
      this._briefAudio = audio
      let started = false
      const finish = (failed = false, err = null) => {
        if (this._briefAudio !== audio) return
        this._briefAudio = null
        try { audio.offCanplay?.() } catch (_) {}
        try { audio.offPlay?.() } catch (_) {}
        try { audio.offEnded?.() } catch (_) {}
        try { audio.offStop?.() } catch (_) {}
        try { audio.offError?.() } catch (_) {}
        try { audio.destroy?.() } catch (_) {}
        if (token === this._briefToken && (this.data.briefLoading || this.data.briefSpeaking)) {
          this.setData({ briefLoading: false, briefSpeaking: false })
        }
        if (failed) {
          this._briefClips?.delete(cacheKey)
          agent.dropCachedSpeech?.(src)
          const detail = err?.errMsg || err?.message || ''
          toast(/10003|10004|file|format|decode/i.test(detail)
            ? '语音文件异常，请再点一次重试'
            : '语音播报暂不可用，请检查网络或配置')
        }
      }
      audio.onPlay?.(() => {
        if (token !== this._briefToken || this._briefAudio !== audio) return
        started = true
        if (this.data.briefLoading || !this.data.briefSpeaking) {
          this.setData({ briefLoading: false, briefSpeaking: true })
        }
      })
      audio.onCanplay?.(() => {
        if (!started && token === this._briefToken && this._briefAudio === audio) {
          started = true
          try { audio.play?.() } catch (_) {}
        }
      })
      audio.onEnded?.(() => finish(false))
      audio.onStop?.(() => finish(false))
      audio.onError?.((err) => finish(true, err))
      this.setData({ briefLoading: false, briefSpeaking: true })
      audio.src = src
      try {
        audio.play()
      } catch (err) {
        finish(true, err)
      }
    },
    openForecast() {
      this._forecastAt = Date.now()
      this.showSheet('forecast', '今日智能预测', {
        forecast: forecast.predict(store.baby(), this.data.day)
      })
    },
    openMoments(e) {
      const app = getApp()
      app.globalData.momentsReturnTab = 'home'
      if (e?.currentTarget?.dataset?.compose) app.globalData.momentsIntent = { compose: true }
      wx.switchTab({ url: '/pages/moments/index' })
    },
    previewHomeMoment(e) {
      const target = e.currentTarget.dataset || {}
      const row = store.baby().records.find((r) => r.id === target.id && r.type === 'moment')
      if (!row) return
      const described = rec.describe(row)
      const index = Number(target.index)
      if (described.unresolved?.[index]) {
        if (this.data.isViewer) {
          toast('该照片暂未同步完成')
          return
        }
        const app = getApp()
        app.globalData.momentsIntent = { edit: row.id }
        app.globalData.momentsReturnTab = 'home'
        wx.switchTab({ url: '/pages/moments/index' })
        return
      }
      if (String(target.album) === '1') {
        const urls = this.data.viewerSummary?.album?.allPhotoUrls || []
        const src = described.photos?.[index] || target.src
        if (src && urls.length) {
          wx.previewImage({ current: src, urls })
          return
        }
      }
      previewPhotos([described], target)
    },
    toggleViewerPanel(e) {
      const panel = e.currentTarget.dataset.panel
      if (!panel) return
      this.setData({ ['viewerOpen.' + panel]: !this.data.viewerOpen?.[panel] })
    },
    toggleTimeline() {
      this.setData({ timelineExpanded: !this.data.timelineExpanded })
    },
    filterTap(e) {
      this.setData({ filter: Number(e.currentTarget.dataset.index) })
      this.refresh()
    },
    clearBottleUndo() {
      clearTimeout(this._undoTimeout)
      this._bottleUndo = null
      if (this.data.bottleReceipt) this.setData({ bottleReceipt: null })
    },
    undoBottle() {
      const undo = this._bottleUndo
      if (!undo) return
      const row = store.baby()?.records.find(r => r.id === undo.id)
      if (care.current().key !== undo.context || this.data.isViewer || this.data.day !== undo.day ||
          dateKey() !== undo.day || Date.now() >= undo.expires || JSON.stringify(row) !== undo.snapshot) {
        this.clearBottleUndo()
        return toast('记录已变更，请在时间线核对')
      }
      if (this.run(() => store.deleteRecord(undo.id), '已撤销瓶喂')) this.clearBottleUndo()
    },
    quickLog(e) {
      if (this.data.isViewer || care.current().key !== this._context) return this.refresh()
      const type = e.currentTarget.dataset.type,
        b = store.baby(),
        day = this.data.day
      if (['breast', 'sleep'].includes(type)) {
        if (b.timers[type] || day !== dateKey()) this.openLog(type)
        else this.run(() => store.timer(type, 'start', { day }), '已开始' + labels[type] + '计时')
        return
      }
      if (['growth', 'health'].includes(type)) { this.openLog(type); return }
      if (type === 'bottle') {
        if (day !== dateKey()) return this.openLog(type)
        if (this._bottleUndo && Date.now() < this._bottleUndo.expires) return
      }
      const d = rec.draft(b, type, day)
      if (type === 'bottle') d.ml = family.info().member.prefs.defaultBottleMl
      if (this.data.filter > 0 && !groups[this.data.filter].includes(type)) {
        this.setData({ filter: 0 })
      }
      if (type !== 'bottle') {
        const label = (day !== dateKey() ? '已补记 ' + prettyDay(day) : '已记') + ' · ' + labels[type]
        return this.run(() => store.saveRecord(d), label)
      }
      let id
      if (!this.run(() => { id = store.saveRecord(d) })) return
      const row = store.baby().records.find(r => r.id === id)
      if (!row) return
      this.clearBottleUndo()
      this._bottleUndo = { id, day, context: this._context, snapshot: JSON.stringify(row), expires: Date.now() + BOTTLE_UNDO_MS }
      this.setData({ bottleReceipt: { time: d.time, milk: d.milk, ml: d.ml } })
      this._undoTimeout = setTimeout(() => this.clearBottleUndo(), BOTTLE_UNDO_MS)
    },
    primaryTap(e) {
      const type = e.currentTarget.dataset.type
      if (type === 'diaper') this.openDiaper()
      else this.openLog(type)
    },
    openDiaper() {
      this.showSheet('diaper', '换尿布 · 记哪一项？')
    },
    diaperPick(e) {
      this.openLog(e.currentTarget.dataset.type)
    },
    openTimer(e) {
      if (e.currentTarget.dataset.type === 'breast') openNursing()
      else this.openLog('sleep', {}, '', dateKey())
    },
    ...timerConfirmation,
    timerTap(e) {
      const { type, action } = e.currentTarget.dataset
      if (type === 'breast' && action === 'switch' && store.baby().timers.breast?.way === '吸奶器')
        return this.requestTimerChange(action)
      runTimer(type, action)
      this.refresh()
    },
    statTap(e) {
      const idx = Number(e.currentTarget.dataset.index)
      this.showSheet('stat', ['奶量与吸奶', '亲喂与吸奶', '便尿记录', '睡眠记录'][idx], { statIndex: idx })
      this.statRows()
    },
    logPump() {
      this.openLog('breast', { way: '吸奶器' })
    },
    statRows() {
      const b = store.baby(),
        idx = this.data.statIndex,
        day = this.data.day
      const rows =
        idx === 3
          ? b.records
              .filter((r) => r.type === 'sleep' && rec.slices(r, day).length)
              .sort((a, c) => c.at - a.at)
          : rec
              .onDay(b, day)
              .filter((r) =>
                idx === 0
                  ? r.type === 'bottle' || (r.type === 'breast' && r.way === '吸奶器')
                  : (idx === 2 ? groups[2] : ['breast']).includes(r.type)
              )
      this.setData({
        detailRows: rows.map(rec.describe),
        detailType: ['bottle', 'breast', 'pee', 'sleep'][idx]
      })
    }
  })
)

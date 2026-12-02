const { create } = require('../../utils/page')
const store = require('../../utils/store')
const family = require('../../utils/family')
const rec = require('../../utils/records')
const forecast = require('../../utils/forecast')
const { previewPhotos } = require('../../utils/media')
const timers = require('../../utils/timers')
const { openNursing, runTimer } = require('../../utils/timer-page')
const { dateKey, days, prettyDay } = require('../../utils/date')
const { tiles, icon, art } = require('../../utils/icons')
const { filters, labels, groups } = require('../../utils/catalog')
const metrics = [
  ['奶量', 'ml', 'bottle', '#c98764'],
  ['亲喂', '分钟', 'heart', '#709478'],
  ['便 / 尿', '次', 'diaper', '#82a6b6'],
  ['睡眠', '小时', 'moon', '#a38fae']
]
Page(
  create(0, {
    data: {
      tiles,
      filters,
      momentArt: art('moment'),
      filter: 0,
      statIndex: 0,
      timers: [],
      rows: [],
      forecast: { isToday: false }
    },
    view(b, day) {
      this._forecastAt = Date.now()
      const s = rec.stats(b, day)
      const values = [s.ml, s.breast, s.poop + ' / ' + s.pee, s.sleep]
      const moments = rec.recentMoments(b.records), latest = moments[0]
      const momentThumbs = []
      for (const moment of moments) {
        const photos = moment.photos || []
        for (let i = 0; i < photos.length && momentThumbs.length < 4; i++) {
          const src = family.mediaSource(photos[i])
          momentThumbs.push({
            key: moment.id + '/' + i,
            id: moment.id,
            index: i,
            src,
            unresolved: Boolean(src && src.startsWith('cloud://'))
          })
        }
        if (momentThumbs.length === 4) break
      }
      return {
        ...rec.momentCounts(moments),
        latestMoment: latest ? { text: latest.text || '', day: dateKey(latest.at), tag: latest.tags?.[0] || '' } : null,
        momentThumbs,
        age: Math.max(0, days(b.birth, day)),
        dateFull: prettyDay(day, true),
        count: s.count,
        pumpedMl: s.pumpedMl,
        milkPercent: Math.min(100, s.ml / 6),
        stats: metrics.map(([label, unit, name, color], i) => ({
          label,
          unit,
          image: icon(name, color),
          value: values[i]
        })),
        timers: Object.values(b.timers).map((t) => timers.display(t)),
        forecast: forecast.predict(b, day),
        rows: rec.filterDay(b, day, this.data.filter)
      }
    },
    shown() {
      this.hidden()
      if (family.needsMediaSync()) family.sync()
      this._forecastAt = Date.now()
      this._interval = setInterval(() => {
        const now = dateKey()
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
          if (this.data.day === now) patch.forecast = forecast.predict(store.baby(), this.data.day)
        }
        if (Object.keys(patch).length) this.setData(patch)
      }, 1000)
    },
    hidden() {
      clearInterval(this._interval)
    },
    openForecast() {
      this._forecastAt = Date.now()
      this.showSheet('forecast', '今日智能预测', {
        forecast: forecast.predict(store.baby(), this.data.day)
      })
    },
    openMoments(e) {
      wx.navigateTo({ url: '/pages/moments/index' + (e.currentTarget.dataset.compose ? '?compose=1' : '') })
    },
    previewHomeMoment(e) {
      const target = e.currentTarget.dataset
      const row = store.baby().records.find((r) => r.id === target.id && r.type === 'moment')
      if (!row) return
      const described = rec.describe(row)
      if (described.unresolved?.[Number(target.index)]) {
        wx.navigateTo({ url: '/pages/moments/index?edit=' + encodeURIComponent(row.id) })
        return
      }
      previewPhotos([described], target)
    },
    filterTap(e) {
      this.setData({ filter: Number(e.currentTarget.dataset.index) })
      this.refresh()
    },
    quickLog(e) {
      const type = e.currentTarget.dataset.type,
        b = store.baby(),
        day = this.data.day
      if (['breast', 'sleep'].includes(type)) {
        if (b.timers[type] || day !== dateKey()) this.openLog(type)
        else this.run(() => store.timer(type, 'start', { day }), '已开始' + labels[type] + '计时')
        return
      }
      const d = rec.draft(b, type, day)
      if (type === 'bottle') d.ml = family.info().member.prefs.defaultBottleMl
      if (type === 'health') d.sub = '喂补剂/药'
      if (type === 'growth') {
        const last = rec.latest(b, type, d.at) || {}
        d.growthKeys = rec.growthKeys.filter((key) => Number.isFinite(last[key]))
        if (!d.growthKeys.length) return this.openLog(type)
      }
      if (this.data.filter > 0 && !groups[this.data.filter].includes(type)) {
        this.setData({ filter: 0 })
      }
      const label = (day !== dateKey() ? '已补记 ' + prettyDay(day) : '已记') + ' · ' + labels[type]
      this.run(() => store.saveRecord(d), label)
    },
    openTimer(e) {
      if (e.currentTarget.dataset.type === 'breast') openNursing()
      else this.logTap(e)
    },
    timerTap(e) {
      const { type, action } = e.currentTarget.dataset
      runTimer(type, action)
      this.refresh()
    },
    statTap(e) {
      const idx = Number(e.currentTarget.dataset.index)
      this.showSheet('stat', ['瓶喂奶量', '亲喂与吸奶', '便尿记录', '睡眠记录'][idx], { statIndex: idx })
      this.statRows()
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
              .filter((r) => (idx === 2 ? groups[2] : [idx === 0 ? 'bottle' : 'breast']).includes(r.type))
      this.setData({
        detailRows: rows.map(rec.describe),
        detailType: ['bottle', 'breast', 'pee', 'sleep'][idx]
      })
    }
  })
)

const { create } = require('../../utils/page')
const store = require('../../utils/store')
const records = require('../../utils/records')
const forecast = require('../../utils/forecast')
const trends = require('../../utils/trends')
const who = require('../../utils/who')
const vaccines = require('../../utils/vaccines')
const { measures } = require('../../utils/catalog')
const { dateKey, shift, addMonths } = require('../../utils/date')
const navigation = require('../../utils/month-navigation')
const media = require('../../utils/media')
const views = ['今日分布', '7日柱状图', 'WHO生长曲线', '疫苗接种本']
Page(
  create(1, {
    ...navigation.methods,
    stepMonth(e) {
      this.calendarAction(e)
    },
    jumpMonth(month) {
      const day = this.data.selectedDay
      const by = (Number(month.slice(0, 4)) - Number(day.slice(0, 4))) * 12
        + Number(month.slice(5)) - Number(day.slice(5, 7))
      this.calendarAction({ currentTarget: { dataset: { date: addMonths(day, by) } } })
    },
    data: {
      views,
      viewIndex: 0,
      barMetrics: trends.barMetrics,
      barMetric: '奶量ml',
      barIndex: 6,
      metric: 'weight',
      zoom: 0,
      metrics: records.growthKeys.map((key) => ({
        key,
        label: measures[key][0] + measures[key][1]
      })),
      zooms: who.zooms,
      corrected: false,
      point: '',
      canvasReady: false,
      forecast: { isToday: false }
    },
    view(b, day) {
      if (this.data.viewIndex === 0)
        return {
          lanes: trends.lanes(b, day),
          forecast: forecast.predict(b, day),
          stats: records.stats(b, day),
          rows: records.filterDay(b, day, 0).slice(0, 5)
        }
      if (this.data.viewIndex === 1) {
        const week = trends.week(b, day, this.data.barMetric)
        return { week, bar: week.rows[this.data.barIndex], weekStart: shift(day, -6) }
      }
      if (this.data.viewIndex === 2) {
        const g = who.chart(b, day, this.data.metric, this.data.corrected, this.data.zoom, this.data.point)
        this._chart = g
        const index = g.points.indexOf(g.selected)
        return {
          fallback: who.fallback(g, this.data.night),
          points: g.points,
          selected: g.selected,
          previousPoint: g.points[index - 1]?.id || '',
          nextPoint: g.points[index + 1]?.id || '',
          rangeKey: g.rangeKey,
          months: g.months,
          gest: b.gest,
          growthLabel: measures[this.data.metric][0],
          unit: measures[this.data.metric][1],
          sex: b.sex === 'girls' ? '女宝' : '男宝'
        }
      }
      const doses = vaccines.checklist(b)
      const other = b.records
        .filter((r) => r.type === 'health' && r.sub === '打针疫苗' && !r.dose && dateKey(r.at) <= day)
        .sort((a, c) => c.at - a.at)
        .map(records.describe)
      return { doses, completed: doses.filter((x) => x.done).length, other }
    },
    closed() {
      if (this.data.viewIndex === 2) {
        this.setData({ canvasReady: false })
        this.refresh()
      }
    },
    afterRefresh() {
      if (this.data.viewIndex !== 2 || this.data.sheet || !wx.createSelectorQuery) return
      const g = this._chart
      wx.nextTick(() => {
        wx.createSelectorQuery()
          .in(this)
          .select('#growth-canvas')
          .fields({ node: true, size: true })
          .exec((res) => {
            const el = res && res[0]
            if (!el || !el.node || !el.width || g !== this._chart || this.data.sheet || this.data.viewIndex !== 2) return
            try {
              const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
              who.draw(el.node, el.width, el.height, win.pixelRatio || 1, g, this.data.night)
              if (!this.data.canvasReady) this.setData({ canvasReady: true })
            } catch (_) {
              this.setData({ canvasReady: false })
            }
          })
      })
    },
    onAppearanceChange() {
      if (this.data.viewIndex === 2) this.refresh()
    },
    selectView(e) {
      const viewIndex = Number(e.currentTarget.dataset.index)
      if (viewIndex === this.data.viewIndex) return
      this.setData({ viewIndex, section:viewIndex > 1 ? '成长' : '趋势', canvasReady: false })
      this.refresh()
    },
    selectMetric(e) {
      this.setData({ [e.currentTarget.dataset.field]: e.currentTarget.dataset.value, point: '' })
      this.refresh()
    },
    correct(e) {
      this.setData({ corrected: e.detail.value, point: '' })
      this.refresh()
    },
    pointTap(e) {
      const g = this._chart
      if (!g?.points.length) return
      if (g.points.length === 1) return this.selectPoint(g.points[0].id)
      const pair = (a, b) => Number.isFinite(a) && Number.isFinite(b)
      const touch = [e.changedTouches?.[0], e.touches?.[0], e.detail].find((t) =>
        t && (pair(t.x, t.y) || pair(t.clientX, t.clientY) || pair(t.pageX, t.pageY)))
      if (!touch || !wx.createSelectorQuery) return
      const local = pair(touch.x, touch.y), client = pair(touch.clientX, touch.clientY)
      const query = wx.createSelectorQuery().in(this)
      query.select('#growth-canvas').boundingClientRect()
      if (!local && !client) query.selectViewport().scrollOffset()
      query.exec(([rect, scroll]) => {
        if (!rect?.width || !rect.height || this._chart !== g || (!local && !client && !scroll)) return
        const left = local ? touch.x : (client ? touch.clientX : touch.pageX - scroll.scrollLeft) - rect.left
        const top = local ? touch.y : (client ? touch.clientY : touch.pageY - scroll.scrollTop) - rect.top
        const x = left * 312 / rect.width, y = top * 174 / rect.height
        const distance = (p) => (p.x - x) ** 2 + (p.y - y) ** 2
        this.selectPoint(g.points.reduce((a, b) => distance(b) < distance(a) ? b : a).id)
      })
    },
    pointPick(e) {
      this.selectPoint(e.currentTarget.dataset.id)
    },
    selectPoint(id) {
      if (!id || this.data.point === id) return
      this.setData({ point: id })
      this.refresh()
    },
    editPoint(e) {
      this.recordAction({ detail: { action: 'edit', id: e.currentTarget.dataset.id } })
    },
    logMeasure() {
      this.openLog('growth', { growthKeys: [this.data.metric] })
    },
    toHome(e) {
      const { filter, day } = e.currentTarget.dataset
      const global = getApp().globalData
      global.day = day || this.data.day
      global.pending = { page: 'home', kind: 'filter', filter: Number(filter || 0) }
      wx.switchTab({ url: '/pages/home/index' })
    },
    vaccineTap(e) {
      this.run(() => store.checkVaccine(e.currentTarget.dataset.id, this.data.day))
    },
    vaccineDate(e) {
      this.run(() => store.checkVaccine(e.currentTarget.dataset.id, e.detail.value, true))
    },
    visit() {
      this.showSheet('visit', '儿科问诊卡', { visitLines: trends.visit(store.baby(), this.data.day) })
    },
    copyCard() {
      media.copy(['安心芽 · 儿科问诊摘要', ...this.data.visitLines].join('\n'), '问诊摘要已复制')
    },
    async cardImage() {
      try {
        const canvas = wx.createOffscreenCanvas({
          type: '2d',
          width: 900,
          height: 190 + this.data.visitLines.length * 58
        })
        const c = canvas.getContext('2d')
        c.fillStyle = '#fcfaf7'
        c.fillRect(0, 0, canvas.width, canvas.height)
        c.fillStyle = '#28634f'
        c.font = 'bold 44px sans-serif'
        c.fillText('安心芽 · 儿科问诊卡', 44, 87)
        c.font = '29px sans-serif'
        c.fillStyle = '#292d2b'
        this.data.visitLines.forEach((line, i) => c.fillText(line, 44, 167 + i * 58, 812))
        const image = await media.call((opts) => wx.canvasToTempFilePath(opts, this), { canvas })
        wx.previewImage({ urls: [image.tempFilePath], current: image.tempFilePath })
      } catch (_) {
        media.toast('此环境无法生成图片，可复制摘要')
      }
    }
  })
)

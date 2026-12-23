const store = require('../../utils/store')
const family = require('../../utils/family')
const records = require('../../utils/records')
const timers = require('../../utils/timers')
const { options, colors, measures } = require('../../utils/catalog')
const vaccines = require('../../utils/vaccines')
const { dateKey, epoch, timeKey, round, prettyDay, validDay } = require('../../utils/date')
const media = require('../../utils/media')
const { ui } = require('../../utils/icons')
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { request: Object },
  data: {
    d: {},
    o: options,
    colors,
    ui,
    changes:['小便','大便','都有'],
    tempSites:['腋下','耳温','额温','其他'],
    sleepMinutes: [30, 60, 120, 180],
    vaccines: vaccines.names,
    metrics: records.growthKeys.map((key) => {
      const [label, unit, min, max] = measures[key]
      return { key, label, unit, min, max }
    }),
    timer: null
  },
  observers: {
    request(request) {
      if (!request || !request.type) return
      const b = store.baby()
      const old = b.records.find((r) => r.id === request.id)
      const d = {
        ...(old ? records.editable(b, old) : records.draft(b, request.type, request.day)),
        ...request.values
      }
      if (!old && d.type === 'growth' && !Array.isArray(request.values?.growthKeys)) {
        const provided = records.growthKeys.filter((key) => Number.isFinite(request.values?.[key]))
        d.growthKeys = provided.length ? provided : [...records.growthKeys]
      }
      const active = b.timers[d.type]
      if (active && !old && d.mode === '实时计时') {
        d.method = active.method
      }
      this._saved = false
      this._babyId = b.id
      this._original = old
      this.setData({
        editing: Boolean(old),
        birth: b.birth,
        today: dateKey()
      })
      this.present(d)
      this.tick()
    }
  },
  lifetimes: {
    attached() {
      this._alive = true
      this._interval = setInterval(() => this.tick(), 1000)
    },
    detached() {
      this._alive = false
      clearInterval(this._interval)
      media.stop(this)
    }
  },
  methods: {
    present(d) {
      const b = store.baby()
      const list = b.items.filter(
        (i) => i.cat === '奶粉' && (!i.deleted || (this._original && i.id === this._original.itemId))
      )
      const i = list.find((v) => v.id === d.itemId)
      const f =
        this._original && this._original.used && this._original.itemId === d.itemId ? this._original : i
      const doses = [{ id: '', label: '仅记录' }].concat(
        vaccines.doses
          .filter((v) => v.name === d.vaccine)
          .map((v) => ({ id: v.id, label: v.age + ' · 第' + v.dose + '剂' }))
      )
      let sleepPreview = ''
      if (d.type === 'sleep' && d.mode === '手动补记') {
        try {
          const minutes = Math.round(records.sleepInterval(d, this._original).duration / 60000)
          sleepPreview = '共 ' + Math.floor(minutes / 60) + ' 小时 ' + (minutes % 60) + ' 分钟'
        } catch (e) { sleepPreview = e.message }
      }
      const today = dateKey()
      const targetDay = d.type === 'sleep' ? d.endDay : d.day
      const otherDayLabel = !this.data.editing && validDay(targetDay) && targetDay !== today ? prettyDay(targetDay) : ''
      this.setData({
        d,
        today,
        otherDayLabel,
        ...(d.type === 'growth' && {
          metrics: this.data.metrics.map((m) => {
            const value = d[m.key]
            return {
              ...m, active: d.growthKeys.includes(m.key),
              cursor: Number.isFinite(value) ? value : d.growthRefs?.[m.key] ?? ({ weight: 4.5, length: 54, head: 36 })[m.key],
              reference: d.growthRefs?.[m.key],
              unconfirmed: !Number.isFinite(value),
              readout: !Number.isFinite(value) ? (d.growthRefs?.[m.key] != null ? '参考上次 ' + d.growthRefs[m.key] + ' ' + m.unit : '未填 · 滑动录入') : value !== round(value) ? value + ' ' + m.unit : ''
            }
          })
        }),
        diaperHint:['pee','poop'].includes(d.type) ? store.diaperPreview(store.baby(),this._original) : '',
        sleepPreview,
        photoSrc: family.mediaSource(d.photo),
        formulas: list.map((x) => ({
          id: x.id,
          label: x.brand + ' · ' + x.name + '（余 ' + x.remaining + ' g）'
        })),
        formulaIndex: Math.max(
          0,
          list.findIndex((x) => x.id === d.itemId)
        ),
        hint: f ? round(d.ml / f.ratio, 2) + '勺' + (f.temp ? ' · ' + f.temp + '℃' : '') : '',
        doseChoices: doses,
        doseIndex: Math.max(
          0,
          doses.findIndex((v) => v.id === d.dose)
        ),
        alert: records.alerts(d, b),
        bathing: (d.care || []).includes('洗澡'),
        liveAvailable: !this.data.editing && targetDay === today
      })
    },
    switchToToday() {
      if (this.data.editing) return
      const today = dateKey(), now = Date.now(), time = timeKey(now)
      const d = { ...this.data.d }
      if (d.type === 'sleep') {
        const minStart = validDay(this.data.birth) ? epoch(this.data.birth, '00:00') : -Infinity
        const end = Math.max(minStart + 3600000, epoch(today, time))
        const start = Math.max(minStart, end - 3600000)
        Object.assign(d, {
          day: today,
          time,
          mode: '实时计时',
          startDay: dateKey(start),
          startTime: timeKey(start),
          endDay: dateKey(end),
          endTime: timeKey(end)
        })
      } else {
        d.day = today
      }
      this.present(d)
    },
    update(field, value, multi) {
      const d = { ...this.data.d }
      if (multi) {
        const prev = d[field] || []
        const adding = !prev.includes(value)
        d[field] = adding ? prev.concat(value) : prev.filter((v) => v !== value)
        if (field === 'reaction' && adding)
          d.reaction = value === '无反应' ? [value] : d.reaction.filter((v) => v !== '无反应')
      } else if (d.type === 'bottle' && field === 'side') {
        d.side = d.side === value ? '' : value
      } else {
        d[field] = value
        if (d.type === 'bottle' && field === 'milk' && value !== '瓶喂母乳') d.side = ''
      }
      if (field === 'changeKind') {
        const type = value === '小便' ? 'pee' : 'poop'
        Object.assign(d, { type, both:value === '都有' })
        if (type === 'poop' && !d.texture) Object.assign(d,{ texture:[], color:'', amount:'', private:true })
      }
      if (field === 'vaccine') d.dose = ''
      if (field === 'method' && d.mode === '实时计时' && store.baby().timers.sleep) {
        try {
          store.timer('sleep', 'method', { method: value })
        } catch (e) {
          media.toast(e.message)
          return
        }
      }
      this.present(d)
    },
    choose(e) {
      this.update(e.detail.field, e.detail.value, e.detail.multi)
    },
    picker(e) {
      this.update(e.currentTarget.dataset.field, e.detail.value)
    },
    tapChoice(e) {
      this.update(e.currentTarget.dataset.field, e.currentTarget.dataset.value)
    },
    toggleGrowth(e) {
      const key = e.currentTarget.dataset.key
      const selected = this.data.d.growthKeys
      this.update('growthKeys', records.growthKeys.filter((k) =>
        k === key ? !selected.includes(k) : selected.includes(k)
      ))
    },
    confirmGrowth(e) {
      const key = e.currentTarget.dataset.key
      this.update(key, this.data.d.growthRefs[key])
    },
    growthPreset(e) {
      this.update('growthKeys', e.currentTarget.dataset.preset === 'weight' ? ['weight'] : records.growthKeys)
    },
    sleepPreset(e) {
      const d = this.data.d
      const end = epoch(d.startDay, d.startTime) + Number(e.currentTarget.dataset.minutes) * 60000
      this.present({ ...d, endDay: dateKey(end), endTime: timeKey(end) })
    },
    formula(e) {
      this.update('itemId', this.data.formulas[Number(e.detail.value)].id)
    },
    dose(e) {
      this.update('dose', this.data.doseChoices[Number(e.detail.value)].id)
    },
    newFormula() {
      this.triggerEvent('newformula', { draft: this.data.d })
    },
    tick() {
      const today = dateKey()
      if (today !== this.data.today) this.setData({ today })
      const t = store.baby().timers[this.data.d.type]
      if (t || this.data.timer) this.setData({ timer: timers.display(t) })
    },
    timerAction(e) {
      const { action } = e.currentTarget.dataset
      try {
        const timerDay = action === 'start' ? dateKey() : this.data.request.day
        store.timer('sleep', action, { day: timerDay, method: this.data.d.method })
        this.tick()
        media.tactile()
        if (action === 'finish') this.triggerEvent('saved', { title: '计时已保存', day: dateKey(), type: this.data.d.type })
        else this.triggerEvent('timing')
      } catch (error) {
        media.toast(error.message)
      }
    },
    async photo() {
      try {
        const src = await media.choosePhoto()
        if (this._alive) this.present({ ...this.data.d, photo: src, private: true })
      } catch (e) {
        media.photoError(e)
      }
    },
    sample() {
      this.present({ ...this.data.d, photo: '/assets/sample-stool.webp', private: true })
    },
    clearPhoto() {
      this.update('photo', '')
    },
    togglePhoto() {
      this.update('private', !this.data.d.private)
    },
    play() {
      media.play(this, this.data.d.audio)
    },
    save() {
      if (this._saved) return
      if (store.baby().id !== this._babyId) return media.toast('宝宝档案已切换，请重新打开记录')
      try {
        const d = { ...this.data.d }
        if (d.type === 'growth') {
          d.growthKeys = d.growthKeys.filter((k) => Number.isFinite(d[k]))
          if (!d.growthKeys.length) return media.toast('请至少录入一项生长测量数值')
        }
        if (d.type === 'health' && d.sub === '量体温' && d.temp == null && !d.rash && !d.eczema) return media.toast('请填写实测体温')
        store.saveRecord(d, this.data.request.id)
        this._saved = true
        media.tactile()
        const today = dateKey()
        const savedDay = d.type === 'sleep' ? d.endDay : d.day
        const title = !this.data.editing && validDay(savedDay) && savedDay !== today
          ? '已记入 ' + prettyDay(savedDay)
          : '记录已保存'
        this.triggerEvent('saved', { title, day: savedDay, type: d.type })
      } catch (e) {
        media.toast(e.message)
      }
    }
  }
})

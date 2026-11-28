const store = require('../../utils/store')
const family = require('../../utils/family')
const records = require('../../utils/records')
const timers = require('../../utils/timers')
const { options, colors, measures } = require('../../utils/catalog')
const vaccines = require('../../utils/vaccines')
const { dateKey, epoch, timeKey, round } = require('../../utils/date')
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
    sleepMinutes: [30, 60, 120, 180],
    vaccines: vaccines.names,
    metrics: Object.entries(measures).map(([key, [label, unit, min, max]]) => ({
      key,
      label,
      unit,
      min,
      max
    })),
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
      const active = b.timers[d.type]
      if (active && !old && d.mode === '实时计时') {
        d.side = active.side
        d.method = active.method
      }
      this._saved = false
      this._babyId = b.id
      this._original = old
      const last = records.latest(b, 'breast')
      this.setData({
        editing: Boolean(old),
        birth: b.birth,
        today: dateKey(),
        lastSide: last ? last.drained : '未记录'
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
      this.setData({
        d,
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
        liveAvailable: !this.data.editing && this.data.request.day === dateKey()
      })
    },
    update(field, value, multi) {
      const d = { ...this.data.d }
      if (multi) {
        const prev = d[field] || []
        const adding = !prev.includes(value)
        d[field] = adding ? prev.concat(value) : prev.filter((v) => v !== value)
        if (field === 'reaction' && adding)
          d.reaction = value === '无反应' ? [value] : d.reaction.filter((v) => v !== '无反应')
      } else d[field] = value
      if (field === 'side') d.drained = value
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
      const t = store.baby().timers[this.data.d.type]
      if (t || this.data.timer) this.setData({ timer: timers.display(t) })
    },
    timerAction(e) {
      const { action, side } = e.currentTarget.dataset
      const d = this.data.d,
        active = store.baby().timers[d.type]
      try {
        const cmd = side ? (active ? 'switch' : 'start') : action
        store.timer(d.type, cmd, {
          day: this.data.request.day,
          side: side || (cmd === 'start' ? d.side : undefined),
          method: d.method
        })
        this.tick()
        media.tactile()
        if (cmd === 'finish') this.triggerEvent('saved', { title: '计时已保存' })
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
        media.commitMedia(this.data.d, this._original, (d) => store.saveRecord(d, this.data.request.id))
        this._saved = true
        media.tactile()
        this.triggerEvent('saved', { title: '记录已保存' })
      } catch (e) {
        media.toast(e.message)
      }
    }
  }
})

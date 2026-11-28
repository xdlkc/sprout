const { round, clamp } = require('../../utils/date')
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    label: String,
    unit: String,
    field: String,
    value: Number,
    min: Number,
    max: Number,
    step: { type: Number, value: 1 },
    slide: { type: Boolean, value: true }
  },
  data: { shown: '', ticks: 1, pos: 0 },
  observers: {
    'value,min,max,step'(v, lo, hi, step) {
      if (this._dragging) return
      this.setData({
        shown: Number(v).toFixed(step < 1 ? 1 : 0),
        ticks: Math.max(1, Math.round((hi - lo) / step)),
        pos: Math.round((v - lo) / step)
      })
    }
  },
  methods: {
    emit(n) {
      this.triggerEvent('change', {
        field: this.data.field,
        value: round(clamp(n, this.data.min, this.data.max), 2)
      })
    },
    nudge(e) {
      this.emit(this.data.value + Number(e.currentTarget.dataset.by) * this.data.step)
    },
    sliding(e) {
      this._dragging = true
      const value = this.data.min + Number(e.detail.value) * this.data.step
      this.setData({ shown: value.toFixed(this.data.step < 1 ? 1 : 0) })
    },
    slider(e) {
      this._dragging = false
      const { min, max, step } = this.data
      const pos = Number(e.detail.value)
      const value = clamp(min + pos * step, min, max)
      this.setData({ pos, shown: value.toFixed(step < 1 ? 1 : 0), ticks: Math.max(1, Math.round((max - min) / step)) })
      this.emit(value)
    }
  }
})

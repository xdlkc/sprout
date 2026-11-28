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
    slider(e) {
      this.emit(this.data.min + Number(e.detail.value) * this.data.step)
    }
  }
})

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    label: String,
    field: String,
    choices: Array,
    value: { type: null },
    multi: Boolean,
    segmented: Boolean
  },
  data: { buttons: [] },
  observers: {
    'choices,value,multi'(choices, value, multi) {
      this.setData({
        buttons: (choices || []).map((v) => ({
          v,
          on: multi ? Array.isArray(value) && value.includes(v) : v === value
        }))
      })
    }
  },
  methods: {
    choose(e) {
      this.triggerEvent('choose', {
        field: this.data.field,
        value: e.currentTarget.dataset.v,
        multi: this.data.multi
      })
    }
  }
})

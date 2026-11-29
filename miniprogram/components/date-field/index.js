const { ui } = require('../../utils/icons')

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    value: String, start: { type: String, value: '1970-01-01' }, end: String,
    label: String, display: String, layout: String, journal: Boolean, profile: String
  },
  data: { expanded: false, icon: ui.cal },
  methods: {
    toggle() {
      this.setData({ expanded: !this.data.expanded })
    },
    change(e) {
      this.setData({ expanded: false })
      this.triggerEvent('change', { value: e.detail.value })
    }
  }
})

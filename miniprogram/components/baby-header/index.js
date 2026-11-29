const { ui } = require('../../utils/icons')
const { headerTop } = require('../../utils/layout')
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { name: String, large: Boolean, demo: Boolean },
  data: { ui, top: headerTop() },
  methods: {
    family() { this.triggerEvent('family') },
    profiles() {
      this.triggerEvent('profiles')
    },
    home() {
      this.triggerEvent('home')
    },
    mode(e) {
      this.triggerEvent('mode', { large: e.currentTarget.dataset.mode === 'large' })
    }
  }
})

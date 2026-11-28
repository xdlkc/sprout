const { ui } = require('../../utils/icons')
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { name: String, large: Boolean, demo: Boolean },
  data: { ui, top: 42 },
  lifetimes: {
    attached() {
      try {
        const capsule = wx.getMenuButtonBoundingClientRect()
        const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
        this.setData({ top: Math.max(win.statusBarHeight || 0, capsule.bottom || 0) + 3 })
      } catch (_) {}
    }
  },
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

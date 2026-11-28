const { ui } = require('../../utils/icons')
function initialTop() {
  try {
    const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const capsule = wx.getMenuButtonBoundingClientRect?.()
    const bottom = Math.max(win.statusBarHeight || 0, capsule?.bottom || 0)
    if (bottom) return bottom + 3
  } catch (_) {}
  return 42
}
Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { name: String, large: Boolean, demo: Boolean },
  data: { ui, top: initialTop() },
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

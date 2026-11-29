function headerTop() {
  try {
    const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const capsule = wx.getMenuButtonBoundingClientRect?.()
    const bottom = Math.max(win.statusBarHeight || 0, capsule?.bottom || 0)
    if (bottom) return bottom + 3
  } catch (_) {}
  return 42
}
module.exports = { headerTop }

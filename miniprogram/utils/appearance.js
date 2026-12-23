// This is a device preference. Never add it to a shared journal or a member profile.
const key = 'anxinya.night.v1'
function read() {
  try { return wx.getStorageSync(key) === true } catch (_) { return false }
}
function apply(page, night = read()) {
  if (page.data.night !== night) page.setData({ night })
  wx.setNavigationBarColor?.({
    frontColor: night ? '#ffffff' : '#000000',
    backgroundColor: night ? '#14231f' : '#fbfaf5',
    animation: { duration: 0 }
  })
  wx.setBackgroundColor?.({ backgroundColor: night ? '#14231f' : '#fbfaf5' })
}
function toggle() {
  const night = !this.data.night
  try { wx.setStorageSync(key, night) } catch (_) {
    wx.showToast({ title: '暂时无法保存显示设置', icon: 'none' })
    return
  }
  apply(this, night)
  this.onAppearanceChange?.()
  this.getTabBar?.()?.sync?.()
}
module.exports = { read, apply, toggle }

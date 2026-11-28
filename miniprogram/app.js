const store = require('./utils/store')
const { dateKey } = require('./utils/date')
App({
  globalData: { day: '', lastToday: '', pending: null },
  onLaunch() {
    this.globalData.day = dateKey()
    this.globalData.lastToday = this.globalData.day
    try {
      store.load()
    } catch (e) {
      wx.showModal({ title: '手记暂时无法读取', content: e.message, showCancel: false })
    }
  },
  onShow() {
    const now = dateKey()
    if (this.globalData.day === this.globalData.lastToday) this.globalData.day = now
    this.globalData.lastToday = now
  }
})

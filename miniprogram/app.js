const privacy = require('./utils/privacy')
privacy.init()
const family = require('./utils/family')
const { dateKey } = require('./utils/date')
App({
  globalData: { day: '', lastToday: '', pending: null },
  onLaunch(options = {}) {
    if (options.query && options.query.familyCode) this.globalData.invite = options.query.familyCode
    this.globalData.day = dateKey()
    this.globalData.lastToday = this.globalData.day
    try {
      family.start()
    } catch (e) {
      wx.showModal({ title: '手记暂时无法读取', content: e.message, showCancel: false })
    }
  },
  onShow(options = {}) {
    if (options.query && options.query.familyCode) this.globalData.invite = options.query.familyCode
    family.setForeground(true)
    const now = dateKey()
    if (this.globalData.day === this.globalData.lastToday) this.globalData.day = now
    this.globalData.lastToday = now
  },
  onHide() { family.setForeground(false) }
})

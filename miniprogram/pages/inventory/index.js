const { create } = require('../../utils/page')
const inventoryPage = require('../../utils/inventory-page')

const pageDef = create(3, {
  data: {
    logisticsTab: 'inventory',
    ...inventoryPage.data
  },
  shown() {
    const app = typeof getApp === 'function' && getApp()
    if (app?.globalData) app.globalData.lastLogisticsTab = 'inventory'
  },
  switchLogistics(e) {
    const tab = e.currentTarget.dataset.tab
    if (tab !== 'meals') return
    const app = typeof getApp === 'function' && getApp()
    if (app?.globalData) app.globalData.lastLogisticsTab = 'meals'
    wx.switchTab({ url: '/pages/meals/index' })
  },
  view(b) {
    return inventoryPage.viewInventory.call(this, b)
  },
  ...inventoryPage.methods,
  search: inventoryPage.methods.searchInventory,
  clearSearch: inventoryPage.methods.clearInventorySearch
})
pageDef.syncBar = function () {
  const bar = this.getTabBar && this.getTabBar()
  if (bar?.sync) bar.sync()
}
Page(pageDef)

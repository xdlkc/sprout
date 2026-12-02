const store = require('../utils/store')
const { icon } = require('../utils/icons')

const tabs = [
  ['home', '日常', 'diary'],
  ['trends', '趋势', 'chart'],
  ['quick', '快速添加', 'plus'],
  ['logistics', '后勤', 'basket'],
  ['mine', '我的', 'mine']
]

function slotForRoute(route) {
  if (route === 'pages/home/index') return 0
  if (route === 'pages/trends/index') return 1
  if (route === 'pages/meals/index' || route === 'pages/inventory/index') return 3
  if (route === 'pages/mine/index') return 4
  return -1
}

Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    selected: 0,
    large: false,
    covered: false,
    tabs: tabs.map(([page, label, name]) => ({
      page,
      label,
      image: icon(name),
      active: icon(name, '#306650'),
      white: icon(name, '#fffef9')
    }))
  },
  observers: {
    'selected, large, covered'() {
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
      const current = pages[pages.length - 1]
      const slot = current ? slotForRoute(current.route) : -1
      if (slot >= 0 && this.data.selected !== slot) this.setData({ selected: slot })
    }
  },
  lifetimes: {
    attached() {
      this.sync()
    }
  },
  pageLifetimes: {
    show() {
      this.sync()
    }
  },
  methods: {
    sync() {
      const pages = getCurrentPages(),
        current = pages[pages.length - 1]
      if (!current) return
      const index = slotForRoute(current.route)
      if (index >= 0) {
        try {
          this.setData({ selected: index, large: store.load().large, covered: Boolean(current.data.sheet) })
        } catch (_) {
          this.setData({ covered: true })
        }
      }
    },
    tap(e) {
      const page = e.currentTarget.dataset.page
      const stack = getCurrentPages(),
        current = stack[stack.length - 1]
      if (page === 'quick') {
        if (current) current.openQuick({ preferToday: true })
        return
      }
      if (page === 'logistics') {
        if (current && (current.route === 'pages/meals/index' || current.route === 'pages/inventory/index')) return
        const last = typeof getApp === 'function' ? getApp()?.globalData?.lastLogisticsTab : ''
        const target = last === 'inventory' ? 'inventory' : 'meals'
        wx.switchTab({ url: '/pages/' + target + '/index' })
        return
      }
      if (!current || current.route !== 'pages/' + page + '/index')
        wx.switchTab({ url: '/pages/' + page + '/index' })
    }
  }
})

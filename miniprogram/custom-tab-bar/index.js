const appearance = require('../utils/appearance')
const store = require('../utils/store')
const { icon } = require('../utils/icons')

const caregiverTabs = [
  ['home', '今天', 'diary'],
  ['trends', '记录', 'chart'],
  ['quick', '快速添加', 'plus'],
  ['logistics', '家庭', 'basket'],
  ['mine', '我的', 'mine']
]

const viewerTabs = [
  ['home', '近况', 'diary'],
  ['moments', '相册', 'photo'],
  ['mine', '我的', 'mine']
]

function buildTabs(viewMode, night = appearance.read()) {
  const source = viewMode === 'viewer' ? viewerTabs : caregiverTabs
  return source.map(([page, label, name]) => ({
    page,
    label,
    image: icon(name, night ? '#b8bfbb' : '#696e6b'),
    active: icon(name, night ? '#19211f' : '#ffffff'),
    white: icon(name, '#ffffff')
  }))
}

function slotForRoute(route, viewMode) {
  if (viewMode === 'viewer') {
    if (route === 'pages/home/index') return 0
    if (route === 'pages/moments/index') return 1
    if (route === 'pages/mine/index') return 2
    return -1
  }
  if (route === 'pages/home/index') return 0
  if (route === 'pages/trends/index') return 1
  if (route === 'pages/meals/index' || route === 'pages/inventory/index' || route === 'pages/moments/index') return 3
  if (route === 'pages/mine/index') return 4
  return -1
}

Component({
  options: { styleIsolation: 'apply-shared' },
  data: {
    night: appearance.read(),
    selected: 0,
    large: false,
    covered: false,
    viewMode: 'caregiver',
    tabs: buildTabs('caregiver')
  },
  observers: {
    'selected, large, covered, viewMode'() {
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
      const current = pages[pages.length - 1]
      const slot = current ? slotForRoute(current.route, this.data.viewMode) : -1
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
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [],
        current = pages[pages.length - 1]
      if (!current) return
      try {
        const state = store.load()
        const viewMode = state.viewMode || 'caregiver'
        const night = appearance.read()
        const tabs = buildTabs(viewMode, night)
        const selected = slotForRoute(current.route, viewMode)
        this.setData({
          selected,
          night,
          large: state.large,
          covered: Boolean(current.data.sheet || current.data.onboarding),
          viewMode,
          tabs
        })
      } catch (_) {
        this.setData({ covered: true })
      }
    },
    tap(e) {
      const page = e.currentTarget.dataset.page
      const stack = getCurrentPages(),
        current = stack[stack.length - 1]
      if (page === 'quick') {
        if (current && this.data.viewMode !== 'viewer') current.openQuick({ preferToday: current.data.section !== '日历' })
        return
      }
      if (page === 'logistics') {
        if (current && current.route === 'pages/meals/index') return
        wx.switchTab({ url: '/pages/meals/index' })
        return
      }
      if (!current || current.route !== 'pages/' + page + '/index')
        wx.switchTab({ url: '/pages/' + page + '/index' })
    }
  }
})

const store = require('../utils/store')
const { icon } = require('../utils/icons')
const tabs = [
  ['home', '日常记录', 'diary'],
  ['trends', '趋势儿保', 'chart'],
  ['quick', '快速添加', 'plus'],
  ['meals', '月子餐', 'bowl'],
  ['inventory', '物品登记', 'box']
]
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
      const index = tabs.findIndex(([p]) => current.route === 'pages/' + p + '/index')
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
      if (!current || current.route !== 'pages/' + page + '/index')
        wx.switchTab({ url: '/pages/' + page + '/index' })
    }
  }
})

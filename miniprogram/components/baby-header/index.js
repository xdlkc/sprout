const { ui } = require('../../utils/icons')
const { headerTop } = require('../../utils/layout')
const { dateKey, validDay } = require('../../utils/date')
const { age } = require('../../utils/agent-workbench')
const store = require('../../utils/store')
const family = require('../../utils/family')

function resolveInset() {
  try {
    const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync?.()
    const capsule = wx.getMenuButtonBoundingClientRect?.()
    const top = capsule?.top || Math.max(0, headerTop() - 32)
    const height = capsule?.height || (capsule?.bottom && capsule?.top ? capsule.bottom - capsule.top : 32)
    const rightPad =
      capsule?.left && win?.windowWidth
        ? Math.min(132, Math.max(96, Math.ceil(win.windowWidth - capsule.left + 8)))
        : 100
    return { top, height, rightPad }
  } catch (_) {
    return { top: Math.max(0, headerTop() - 32), height: 32, rightPad: 100 }
  }
}

function resolveAge(data) {
  if (data.age) return String(data.age).trim()
  let birth = data.birth
  if (!validDay(birth)) {
    try {
      const b = store.baby()
      if (b && validDay(b.birth) && (!data.name || b.name === data.name)) birth = b.birth
    } catch (_) {}
  }
  return validDay(birth) ? age(birth, dateKey()).label : ''
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    night: Boolean,
    name: String,
    birth: String,
    age: String,
    large: Boolean,
    demo: Boolean
  },
  data: { ui, inset: resolveInset(), ageLabel: '' },
  observers: {
    'name, birth, age, demo'() {
      this.syncContext()
    }
  },
  lifetimes: {
    attached() {
      this.setData({ inset: resolveInset(), ageLabel: resolveAge(this.data) })
      this._unsubscribe = family.subscribe(() => this.syncContext())
    },
    detached() {
      this._unsubscribe?.()
      this._unsubscribe = null
    }
  },
  pageLifetimes: {
    show() {
      this.setData({ inset: resolveInset(), ageLabel: resolveAge(this.data) })
    },
    resize() {
      this.setData({ inset: resolveInset() })
    }
  },
  methods: {
    syncContext() {
      const ageLabel = resolveAge(this.data)
      if (ageLabel !== this.data.ageLabel) this.setData({ ageLabel })
    },
    profiles() {
      this.triggerEvent('profiles')
    },
    theme() {
      this.triggerEvent('theme')
    },
    home() {
      this.triggerEvent('home')
    },
    mode(e) {
      const ds = e?.currentTarget?.dataset?.mode
      const nextLarge = ds ? ds === 'large' || ds === 'big' : !this.data.large
      this.triggerEvent('mode', { large: nextLarge, mode: nextLarge ? 'large' : 'normal' })
    }
  }
})

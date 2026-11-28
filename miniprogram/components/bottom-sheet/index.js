Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { visible: Boolean, title: String, large: Boolean },
  data: { mounted: false, shown: false, keyboard: 0 },
  observers: {
    visible(open) {
      clearTimeout(this._transition)
      if (open) {
        this.setData({ mounted: true })
        this._transition = setTimeout(() => this.setData({ shown: true }), 20)
      } else {
        this.setData({ shown: false, keyboard: 0 })
        this._transition = setTimeout(() => this.setData({ mounted: false }), 200)
      }
    }
  },
  lifetimes: {
    attached() {
      this._keyboard = (e) => {
        if (this.data.visible) this.setData({ keyboard: Math.max(0, e.height || 0) })
      }
      if (wx.onKeyboardHeightChange) wx.onKeyboardHeightChange(this._keyboard)
    },
    detached() {
      clearTimeout(this._transition)
      if (wx.offKeyboardHeightChange) wx.offKeyboardHeightChange(this._keyboard)
    }
  },
  methods: {
    noop() {},
    dismiss() {
      this.triggerEvent('dismiss')
    },
    touchStart(e) {
      this._y = e.touches[0].clientY
    },
    touchEnd(e) {
      if (e.changedTouches[0].clientY - this._y > 40) this.dismiss()
    }
  }
})

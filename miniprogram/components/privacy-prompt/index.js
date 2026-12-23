const privacy = require('../../utils/privacy')

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: { night: Boolean, large: Boolean },
  data: { visible: false, contractName: '' },
  lifetimes: { ready: privacy.present },
  pageLifetimes: {
    show() {
      this.pageHidden = false
      privacy.present()
    },
    hide() {
      this.pageHidden = true
      if (this.data.visible) this.setData({ visible: false })
    }
  },
  methods: {
    agreePrivacy() {
      privacy.respond(this, { buttonId: 'agree-privacy-btn', event: 'agree' })
    },
    disagreePrivacy() {
      privacy.respond(this, { event: 'disagree' })
    },
    openContract() {
      wx.openPrivacyContract({})
    },
    noop() {}
  }
})

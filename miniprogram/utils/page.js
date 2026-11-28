const store = require('./store')
const family = require('./family')
const familyPage = require('./family-page')
const { filters } = require('./catalog')
const records = require('./records')
const { labels } = require('./catalog')
const { ui } = require('./icons')
const { dateKey, prettyDay } = require('./date')
const media = require('./media')
const route = (name) => '/pages/' + name + '/index'
function create(tab, page) {
  return {
    ...page,
    ...familyPage.methods,
    data: {
      ui,
      day: '',
      today: '',
      birth: '',
      babyName: '',
      large: false,
      sheet: '',
      sheetTitle: '',
      request: {},
      profileDraft: {},
      startupError: '',
      ...familyPage.familyFields,
      ...page.data
    },
    onShow() {
      if (!this._unsubscribe) this._unsubscribe = family.subscribe(() => {
        try { this.refresh() }
        catch (e) { this.setData({ startupError: e.message, sheet: '' }); return }
        if (this.data.sheet === 'joinFamily' && !this.data.preview && this.data.inviteCode.length === 8) this.previewCode()
      })
      const global = getApp().globalData
      let b
      try {
        b = store.baby()
      } catch (e) {
        this.setData({ startupError: e.message, sheet: '' })
        return
      }
      if (this._profileId && this._profileId !== b.id) this.setData({ sheet: '', request: {} })
      const day = global.day < b.birth ? b.birth : global.day || dateKey()
      global.day = day
      this.setData({ day, startupError: '' })
      this.refresh()
      const pending = global.pending
      if (pending && this.route === 'pages/' + pending.page + '/index') {
        global.pending = null
        if (pending.kind === 'log') this.openLog(pending.type, pending.values, pending.id)
        else if (pending.kind === 'newFormula') this.newFromLogger(pending)
        else if (pending.kind === 'filter') this.setData({ filter: pending.filter }, () => this.refresh())
      }
      if (global.invite) {
        const code = global.invite
        global.invite = ''
        this.openJoin(code)
      }
      if (page.shown) page.shown.call(this)
    },
    onHide() {
      if (this._unsubscribe) this._unsubscribe()
      this._unsubscribe = null
      if (page.hidden) page.hidden.call(this)
      media.stop(this)
    },
    onUnload() {
      if (this._unsubscribe) this._unsubscribe()
      this._unsubscribe = null
      if (page.hidden) page.hidden.call(this)
      media.stop(this)
    },
    retryJournal() {
      this.onShow()
    },
    syncBar() {
      const bar = this.getTabBar && this.getTabBar()
      if (bar)
        bar.setData({
          selected: [0, 1, 3, 4][tab],
          large: store.load().large,
          covered: Boolean(this.data.sheet)
        })
    },
    refresh() {
      const b = store.baby(), space = family.info()
      const memberKey = space.familyCode + '/' + space.member.id
      if (this._familyCode && (this._familyCode !== space.familyCode || this._profileId !== b.id)) {
        this._returnLog = null
        getApp().globalData.pending = null
        getApp().globalData.day = dateKey()
        this.setData({ sheet: '', request: {}, day: dateKey() })
      }
      this._familyCode = space.familyCode
      const prefKey = memberKey + '/' + space.member.prefs.defaultFilter
      if (tab === 0 && this._prefKey !== prefKey) {
        this._prefKey = prefKey
        this.setData({ filter: filters.indexOf(space.member.prefs.defaultFilter) })
      }
      const day = this.data.day || dateKey()
      this._profileId = b.id
      this.setData({
        space,
        babyName: b.name,
        demo: b.demo,
        birth: b.birth,
        large: store.load().large,
        today: dateKey(),
        dateLabel: prettyDay(day),
        ...page.view.call(this, b, day)
      })
      this.syncBar()
      if (page.afterRefresh) page.afterRefresh.call(this)
    },
    run(fn, msg) {
      try {
        fn()
        media.tactile()
        this.refresh()
        if (msg) media.toast(msg)
        return true
      } catch (e) {
        media.toast(e.message)
        return false
      }
    },
    showSheet(kind, title, data = {}) {
      this.setData({ ...data, sheet: kind, sheetTitle: title })
      this.syncBar()
    },
    closeSheet() {
      this.setData({ sheet: '', request: {} })
      this.syncBar()
      if (page.closed) page.closed.call(this)
    },
    goHome() {
      getApp().globalData.day = dateKey()
      if (tab === 0) {
        this.setData({ day: dateKey(), filter: filters.indexOf(family.info().member.prefs.defaultFilter) })
        this.refresh()
        wx.pageScrollTo({ scrollTop: 0 })
      } else wx.switchTab({ url: route('home') })
    },
    dateChange(e) {
      const day = e.detail.value
      getApp().globalData.day = day
      this.setData({ day })
      this.refresh()
    },
    setMode(e) {
      this.run(() => store.large(e.detail.large))
    },
    openProfiles() {
      const state = store.load()
      const profiles = state.babies.map((b) => ({
        id: b.id,
        name: b.name,
        birth: b.birth,
        demo: b.demo,
        active: state.active === b.id
      }))
      this.showSheet('profiles', '宝宝档案', { profiles })
    },
    switchProfile(e) {
      if (!this.run(() => store.switchBaby(e.currentTarget.dataset.id))) return
      getApp().globalData.day = dateKey()
      this.setData({ day: dateKey() })
      this.closeSheet()
      this.refresh()
    },
    editProfile(e) {
      const id = e.currentTarget.dataset.id,
        b = store.load().babies.find((v) => v.id === id)
      const d = b
        ? { id: b.id, name: b.name, birth: b.birth, gest: b.gest, sex: b.sex }
        : { name: '', birth: dateKey(), gest: 40, sex: 'girls' }
      this.showSheet('profile', id ? '编辑宝宝档案' : '添加宝宝', { profileDraft: d })
    },
    profileField(e) {
      this.setData({
        ['profileDraft.' + (e.detail.field || e.currentTarget.dataset.field)]: e.detail.value
      })
    },
    profileSex(e) {
      this.setData({ 'profileDraft.sex': e.currentTarget.dataset.sex })
    },
    saveProfile() {
      if (!this.run(() => store.saveProfile(this.data.profileDraft), '档案已保存')) return
      getApp().globalData.day = dateKey()
      this.setData({ day: dateKey() })
      this.closeSheet()
      this.refresh()
    },
    openQuick() {
      media.tactile()
      this.showSheet('quick', '快速添加')
    },
    openVoice() {
      this.showSheet('quick', '语音速记')
    },
    fromQuick(e) {
      this.openLog(e.detail.type, e.detail)
    },
    logTap(e) {
      this.openLog(e.currentTarget.dataset.type)
    },
    openLog(type, values = {}, id = '') {
      if (type === 'bottle' && !id) values = { ml: family.info().member.prefs.defaultBottleMl, ...values }
      this.showSheet('log', (id ? '编辑' : '') + labels[type], {
        request: { type, day: this.data.day, values, id }
      })
    },
    newFormula(e) {
      const global = getApp().globalData
      global.pending = {
        kind: 'newFormula',
        page: 'inventory',
        source: this.route.split('/')[1],
        values: e.detail.draft,
        id: this.data.request.id,
        day: this.data.day
      }
      this.closeSheet()
      if (tab === 3) this.onShow()
      else wx.switchTab({ url: route('inventory') })
    },
    saved(e) {
      this.closeSheet()
      this.refresh()
      media.toast(e.detail.title || '已保存')
    },
    recordAction(e) {
      const { action, id } = e.detail
      const r = store.baby().records.find((record) => record.id === id)
      if (!r) return
      if (action === 'edit') this.openLog(r.type, {}, id)
      else if (action === 'privacy') {
        this.run(() => store.privacy(id))
        if (this.data.sheet === 'stat' && this.statRows) this.statRows()
      } else
        this.showSheet('deleteRecord', '删除这条记录？', {
          deleteId: id,
          deleteLabel: labels[r.type] + ' · ' + records.describe(r).value
        })
    },
    deleteRecord() {
      const r = store.baby().records.find((v) => v.id === this.data.deleteId)
      if (r && this.run(() => store.removeRecord(r.id), '记录已删除')) {
        media.discard(r.photo)
        media.discard(r.audio)
        this.closeSheet()
      }
    }
  }
}
module.exports = { create }

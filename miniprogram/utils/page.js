const appearance = require('./appearance')
const store = require('./store')
const family = require('./family')
const journey = require('./journey')
const care = require('./care')
const wellness = require('./wellness-page')
const familyPage = require('./family-page')
const { filters, labels, groups } = require('./catalog')
const records = require('./records')
const { ui } = require('./icons')
const { dateKey, prettyDay, shift, validDay } = require('./date')
const media = require('./media')
const { openNursing } = require('./timer-page')
const route = (name) => '/pages/' + name + '/index'
function create(tab, page) {
  return {
    ...journey.methods,
    ...wellness.methods,
    ...page,
    ...familyPage.methods,
    toggleNight: appearance.toggle,
    data: {
      night: appearance.read(),
      ui,
      day: '',
      today: '',
      birth: '',
      babyName: '',
      large: false,
      viewMode: 'caregiver',
      isViewer: false,
      onboarding: false,
      sheet: '',
      sheetTitle: '',
      quickPreferToday: false,
      weekMode:false, monthly:false, showWeeks:false, careFilter:'', taskFilter:'全部',
      request: {},
      profileDraft: {},
      deliveries: ['顺产', '剖宫产'],
      startupError: '',
      ...familyPage.familyFields,
      ...wellness.editor,
      ...page.data
    },
    onShow() {
      appearance.apply(this)
      if (!this._unsubscribe) this._unsubscribe = family.subscribe(() => {
        try { this.refresh(true) }
        catch (e) { this.setData({ startupError: e.message, sheet: '' }); return }
        if (familyPage.joiningFamily(this.data) && !this.data.preview && this.data.inviteCode.length === 8) this.previewCode()
      })
      const global = getApp().globalData
      let b
      try {
        b = store.target()
      } catch (e) {
        this.setData({ startupError: e.message, sheet: '' })
        return
      }
      if (this._profileId && this._profileId !== b.id) this.setData({ sheet: '', request: {} })
      const day = global.day < b.birth ? b.birth : global.day || dateKey()
      global.day = day
      this.setData({ day, startupError: '' })
      this.refresh()
      if (global.careIntent) {
        journey.consume(this, care.current())
        this.refresh()
      }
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
        this.prefillInvite(code)
      }
      this.syncCareClock()
      if (page.shown) page.shown.call(this)
    },
    onHide() {
      this.stopCareClock()
      wellness.hidden.call(this)
      if (this._unsubscribe) this._unsubscribe()
      this._unsubscribe = null
      if (page.hidden) page.hidden.call(this)
      media.stop(this)
    },
    onUnload() {
      this.stopCareClock()
      wellness.closed.call(this)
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
      if (bar?.sync) bar.sync()
    },
    refresh(fromSync) {
      const b = store.target(), space = family.info()
      const memberKey = space.familyCode + '/' + space.member.id
      const context = care.current()
      if (this._context && this._context !== context.key) {
        this.stopCareClock()
        wellness.closed.call(this)
        this._returnLog = null
        getApp().globalData.pending = null
        const promoted = this._context.startsWith(space.familyCode + '/local-') && b.id === this._profileId
        const resetDay = promoted ? this.data.day : dateKey()
        getApp().globalData.day = resetDay
        this.setData({ sheet:'', request:{}, form:{}, duePreview:null, careTimer:null, prep:[], careElapsed:'', section:'', viewIndex:0, metricName:'', source:null,
          day:resetDay, selectedDay:resetDay, careFilter:'', filter:0, detailRows:[], point:'', weekMode:false })
      }
      this._context = context.key
      this._familyCode = space.familyCode
      if (fromSync === true && this.data.sheet && this.data.sheet !== 'family') {
        this._refreshOnClose = true
        this.setData({ space })
        return
      }
      this._refreshOnClose = false
      const prefKey = memberKey + '/' + space.member.prefs.defaultFilter
      if (tab === 0 && this._prefKey !== prefKey) {
        this._prefKey = prefKey
        this.setData({ filter: filters.indexOf(space.member.prefs.defaultFilter) })
      }
      const today = dateKey()
      const selected = this.data.day || today
      const day = selected < b.birth ? b.birth : selected > today ? today : selected
      getApp().globalData.day = day
      this._profileId = b.id
      const state = store.load()
      const viewMode = state.viewMode || 'caregiver'
      const isViewer = viewMode === 'viewer'
      const onboarding = store.isOnboarding(state)
      this.setData({
        space,
        day,
        babyId: b.id,
        babyName: b.name,
        demo: Boolean(b.demo),
        onboarding,
        birth: b.birth || '',
        large: state.large,
        viewMode,
        isViewer,
        today,
        dateLabel: prettyDay(day),
        ...(b.resource && (tab === 0 || tab === 1) ? { forecast:{ isToday:false }, timers:[], rows:[], previewRows:[], viewerSummary:null } : page.view.call(this, b, day)),
        ...journey.view(this, b, day, tab, isViewer)
      })
      this.syncBar()
      if (!b.resource && page.afterRefresh) page.afterRefresh.call(this)
    },
    run(fn, msg, haptic = true) {
      try {
        fn()
        if (haptic) media.tactile()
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
      this.stopCareClock()
      if (this.data.sheet === 'wellness') wellness.closed.call(this)
      this.setData({ sheet: '', request: {}, form:{}, duePreview:null, changed:false, careTimer:null, careElapsed:'', prep:[] })
      this.syncBar()
      if (page.closed) page.closed.call(this)
      if (this._refreshOnClose) this.refresh()
    },
    goHome() {
      getApp().globalData.day = dateKey()
      if (tab === 0) {
        this.setData({ day: dateKey(), filter: filters.indexOf(family.info().member.prefs.defaultFilter) })
        this.refresh()
        wx.pageScrollTo({ scrollTop: 0 })
      } else wx.switchTab({ url: route('home') })
    },
    openCalendar() {
      this.showSheet('calendar', '手记日历')
    },
    dateChange(e) {
      this.selectDay(e.detail.value)
    },
    selectDay(day) {
      if (!validDay(day)) return
      if (this.data.sheet === 'calendar') this.closeSheet()
      this.setData({ day })
      this.refresh()
    },
    stepDay(e) {
      const by = Number(e.currentTarget.dataset.by)
      if (by === -1 || by === 1) this.selectDay(shift(this.data.day, by))
    },
    goToday() {
      this.selectDay(dateKey())
    },
    setMode(e) {
      if (this.data.large !== e.detail.large) this.run(() => store.large(e.detail.large), '', false)
    },
    openProfiles() {
      const state = store.load()
      const profiles = state.babies.map((b) => ({
        id: b.id,
        name: b.name,
        birth: b.birth || '',
        demo: Boolean(b.demo)
      }))
      this.showSheet('profiles', '切换档案', { profiles })
    },
    switchProfile(e) {
      if (!this.run(() => care.select(e.currentTarget.dataset.id), '', false)) return
      getApp().globalData.day = dateKey()
      this.setData({ day: dateKey(), ...(tab === 0 ? { section: '宝宝', source: null } : {}) })
      this.closeSheet()
      this.refresh()
    },
    editProfile(e) {
      const id = e.currentTarget.dataset.id,
        babies = store.load().babies,
        b = babies.find((v) => v.id === id)
      if (id && !b) {
        this.openProfiles()
        return media.toast('这份档案已不存在')
      }
      const isOnboardingPlaceholder = Boolean(b && b.onboarding)
      const d = b
        ? { id, pregnancyId:b.pregnancyId, birthGrams:b.birthGrams, birthTime:b.birthTime,
            name: isOnboardingPlaceholder ? '' : b.name, birth: isOnboardingPlaceholder ? '' : b.birth,
            sex: isOnboardingPlaceholder ? '' : b.sex, gest: b.gest, delivery: b.delivery || '顺产',
            demo: Boolean(b.demo), clearDemo: Boolean(b.demo) }
        : { name: '', birth: dateKey(), gest: 40, sex: 'girls', delivery: '顺产' }
      const title = isOnboardingPlaceholder ? '宝宝的出生信息' : id ? '编辑宝宝档案' : '添加宝宝'
      this.showSheet('profile', title, {
        firstBaby: isOnboardingPlaceholder, showBirthDetails: !isOnboardingPlaceholder,
        profileDraft: d, canDeleteProfile: Boolean(b && !isOnboardingPlaceholder && (babies.length > 1 || b.demo))
      })
    },
    toggleBirthDetails() {
      this.setData({ showBirthDetails: !this.data.showBirthDetails })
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
      const d = { ...this.data.profileDraft }
      if (this.data.firstBaby) {
        if (!this.data.onboarding || d.id !== store.target().id) return media.toast('档案已更新，请重新打开')
        if (!d.birth || !d.sex) return media.toast('请选择出生日期和性别')
        d.name = d.name.trim() || '宝宝'
      }
      const message = this.data.firstBaby ? '已建档，点「＋」记第一笔' : '档案已保存'
      if (!this.run(() => store.saveProfile({ ...d, keepDemo: d.clearDemo === false }), message)) return
      getApp().globalData.day = dateKey()
      this.setData({ day: dateKey() })
      this.closeSheet()
      this.refresh()
    },
    confirmDeleteProfile(e) {
      const target = store.load().babies.find((b) => b.id === e.currentTarget.dataset.id)
      if (target) this.showSheet('deleteProfile', '删除' + target.name + '的档案？', {
        deleteProfileId: target.id, returnToProfile: this.data.sheet === 'profile'
      })
    },
    keepProfile() {
      if (this.data.returnToProfile) this.showSheet('profile', '编辑宝宝档案')
      else this.openProfiles()
    },
    deleteProfile() {
      if (this.run(() => store.deleteProfile(this.data.deleteProfileId), '档案已删除')) this.openProfiles()
    },
    openQuick(opts = {}) {
      const preferToday = Boolean(opts && opts.preferToday === true)
      const quickDay = this.data.section === '日历' ? this.data.selectedDay : preferToday ? dateKey() : this.data.day
      if (quickDay > dateKey() || quickDay < this.data.birth || (this.data.pregnant && !this.data.owner))
        return this.careForm({ currentTarget:{ dataset:{ kind:'task', day:quickDay } } })
      this.showSheet('quick', '快速记录', { quickDay, quickPreferToday: preferToday, quickVoice: false })
    },
    quickExtra(e) {
      this.openLog(e.currentTarget.dataset.type, {}, '', this.data.quickDay)
    },
    quickMode(e) {
      const voice = e.currentTarget.dataset.mode === 'voice'
      if (!voice && this.selectComponent?.('#quick-entry')?.data.recording)
        return media.toast('请先结束录音')
      this.setData({ quickVoice: voice })
    },
    openVoice() {
      this.showSheet('quick', '语音速记', { quickDay:this.data.day, quickPreferToday: false, quickVoice: true })
    },
    openAgent(e) {
      if (care.current().prefs.ai === false) {
        if (tab === 0 && !this.data.isViewer) return this.goSection({ page: 'mine', section: '偏好' })
        return media.toast('芽芽已关闭，可在我的偏好中开启')
      }
      const ds = e?.currentTarget?.dataset || {}
      const query = []
      if (ds.scene) query.push('scene=' + ds.scene)
      if (ds.voice) query.push('voice=1')
      else if (ds.ask) query.push('ask=' + encodeURIComponent(ds.ask))
      wx.navigateTo({ url: route('agent') + (query.length ? '?' + query.join('&') : '') })
    },
    quickAgent() {
      this.closeSheet()
      this.openAgent()
    },
    fromQuick(e) {
      const { day: pickedDay, ...d } = e.detail
      const targetDay = validDay(pickedDay) ? pickedDay : this.data.day
      if (d.type === 'breast') {
        const mode = d.mode ? (d.mode === '手动补记' ? 'manual' : d.mode) : (targetDay === dateKey() ? undefined : 'manual')
        this.openLog('breast', { ...d, way: d.way || '亲喂', ...(mode ? { mode } : {}) }, '', targetDay)
      } else this.openLog(d.type, d, '', targetDay)
    },
    logTap(e) {
      this.openLog(e.currentTarget.dataset.type)
    },
    openLog(type, values = {}, id = '', targetDay = '') {
      const logDay = validDay(targetDay) ? targetDay : this.data.day
      if (type === 'moment') {
        if (validDay(logDay) && logDay !== getApp().globalData.day) {
          getApp().globalData.day = logDay
          this.setData({ day: logDay })
        }
        const global = getApp().globalData
        global.momentsIntent = id ? { edit: id } : { compose: true }
        global.momentsReturnTab = (this.route && this.route.split('/')[1]) || 'home'
        if (this.data.sheet) this.closeSheet()
        wx.switchTab({ url: route('moments') })
        return
      }
      if (type === 'breast') {
        const { way, mode, side, pumpedMl, minutes, audio } = values
        if (!id && validDay(logDay) && logDay === dateKey() && this.data.day !== logDay) {
          getApp().globalData.day = logDay
          this.setData({ day: logDay })
        }
        return openNursing(id ? { id } : { day: logDay, way, mode, side, pumpedMl, minutes, audio }, () => {
          if (this.data.sheet) this.closeSheet()
        })
      }
      if (type === 'bottle' && !id) values = { ml: family.info().member.prefs.defaultBottleMl, ...values }
      this.showSheet('log', (id ? '编辑' : '') + labels[type], {
        request: { type, day: logDay, values, id }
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
      if (this.route === 'pages/inventory/index') this.onShow()
      else wx.navigateTo({ url: route('inventory') })
    },
    saved(e) {
      const detail = e?.detail || {}
      const savedDay = validDay(detail.day) ? detail.day : ''
      const savedType = detail.type || ''
      const patch = {}
      if (savedDay && savedDay !== this.data.day) {
        getApp().globalData.day = savedDay
        patch.day = savedDay
        patch.selectedDay = savedDay
        patch.careFilter = ''
      }
      if (tab === 0 && savedType && this.data.filter > 0 && !groups[this.data.filter]?.includes(savedType)) {
        patch.filter = 0
      }
      if (Object.keys(patch).length) this.setData(patch)
      this.closeSheet()
      this.refresh()
      const baseTitle = detail.title || '已保存'
      const hint = (tab === 2 || tab === 3) && savedType ? baseTitle + ' · 日常记录可查看' : baseTitle
      media.toast(hint)
    },
    recordAction(e) {
      if (this.data.isViewer) return
      const { action, id } = e.detail
      const r = store.target().records.find((record) => record.id === id)
      if (!r) return
      if (action === 'edit') this.openLog(r.type, {}, id, dateKey(r.at))
      else if (action === 'privacy') {
        this.run(() => store.privacy(id))
        if (this.data.sheet === 'stat' && this.statRows) this.statRows()
      } else {
        const { title, value } = records.describe(r)
        this.showSheet('deleteRecord', '删除这条记录？', {
          deleteId: id,
          deleteLabel: [title, value].filter(Boolean).join(' · ')
        })
      }
    },
    deleteRecord() {
      const r = store.target().records.find((v) => v.id === this.data.deleteId)
      if (r && this.run(() => store.deleteRecord(r.id), '记录已删除')) {
        this.closeSheet()
      }
    }
  }
}
module.exports = { create }

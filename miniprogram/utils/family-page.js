const family = require('./family')
const ws = require('./workspace')
const media = require('./media')
const clean = (value) =>
  String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8)
const sizes = ['标准模式', '长辈大字版']
const joiningFamily = ({ onboarding, joining, sheet }) => sheet === 'joinFamily' || (onboarding && joining && !sheet)
const inviteDraft = () => ({ ...ws.memberProfile(), role: '', nickname: '' })
const familyFields = {
  roles: ws.roles,
  familyViewModes: ['照护视角', '关爱视角'],
  familySizes: sizes,
  familyVolumes: ws.volumes.map((n) => n + ' ml'),
  familyFilters: ws.filters,
  joining: false,
  inviteCode: '',
  preview: null,
  previewHint: '',
  previewRetry: false,
  familyBusy: false,
  memberDraft: ws.memberProfile()
}

module.exports = {
  familyFields,
  joiningFamily,
  methods: {
    onLoad(options = {}) {
      if (options.familyCode) getApp().globalData.invite = options.familyCode
    },
    onShareAppMessage() {
      const code = family.info().familyCode
      return {
        title: '邀请加入「' + this.data.babyName + '」家庭照护空间 · 家庭码 ' + code,
        path: '/pages/home/index?familyCode=' + code
      }
    },
    openFamily() {
      const space = family.info()
      this.showSheet('family', '家庭空间与成员', {
        space,
        familyBusy: false
      })
    },
    copyFamilyCode() {
      media.copy(family.info().familyCode, '家庭码已复制')
    },
    async toggleJoinLock(e) {
      const current = Boolean(family.info().joinLocked)
      const next = typeof e?.detail?.value === 'boolean' ? e.detail.value : !current
      if (next === current || this.data.familyBusy) return
      this.setData({ familyBusy: true })
      try {
        const applied = await family.setJoinLock(next)
        this.refresh()
        if (this.data.sheet === 'family') this.setData({ space: family.info() })
        media.tactile()
        media.toast(applied ? '已锁定新成员加入' : '已允许新成员加入')
      } catch (err) {
        this.refresh()
        media.toast(err.message || '请连接云端后再修改家庭锁定')
      } finally {
        this.setData({ familyBusy: false })
      }
    },
    openLocalMember() {
      this.showSheet('memberPrefs', '添加本机照护人', {
        memberDraft: ws.memberProfile(),
        addingLocal: true,
        familyBusy: false
      })
    },
    localMemberTap(e) {
      return this.familyAction(() => family.selectLocalMember(e.currentTarget.dataset.id))
    },
    openMemberPrefs() {
      this.showSheet('memberPrefs', '我的身份与偏好', {
        memberDraft: family.info().member,
        addingLocal: false,
        familyBusy: false
      })
    },
    openJoin(code) {
      const inviteCode = clean(typeof code === 'string' ? code : '')
      this.showSheet('joinFamily', '加入家庭', {
        inviteCode,
        memberDraft: ws.memberProfile(),
        preview: null,
        previewHint: '',
        familyBusy: false
      })
      if (ws.familyCode(inviteCode)) return this.previewCode()
    },
    showInvite() {
      this.prefillInvite('')
    },
    leaveInvite() {
      if (this.data.familyBusy) return
      this._pasteRequest = null
      this._previewRequest = null
      this.setData({ joining: false, inviteCode: '', preview: null, previewHint: '', memberDraft: ws.memberProfile() })
    },
    prefillInvite(code) {
      if (this.data.onboarding && this.route === 'pages/home/index') {
        const inviteCode = clean(typeof code === 'string' ? code : '')
        this._pasteRequest = null
        this._previewRequest = null
        this.setData({
          joining: true,
          sheet: '',
          inviteCode,
          memberDraft: inviteDraft(),
          preview: null,
          previewHint: '',
          familyBusy: false
        })
        if (inviteCode.length === 8) return this.previewCode()
        return
      }
      return this.openJoin(code)
    },
    async pasteInviteCode() {
      const token = {}
      this._pasteRequest = token
      const current = () => this._pasteRequest === token && joiningFamily(this.data) && !this.data.familyBusy
      try {
        const result = await media.permission((opts) => wx.getClipboardData(opts))
        if (!current()) return
        const raw = String(result?.data || '')
        const match = raw.toUpperCase().match(/[A-Z0-9]{8}/g) || []
        const found = match.find((c) => ws.familyCode(c)) || clean(raw)
        if (!found) return media.toast('剪贴板里没有找到8位家庭码')
        if (found.length < 8) return media.toast('请检查8位家庭码格式')
        this.setInviteCode(found)
        return this.previewCode()
      } catch (_) {
        if (current()) media.toast('请手动输入8位家庭码')
      }
    },
    setInviteCode(inviteCode) {
      this._pasteRequest = null
      this._previewRequest = null
      const reset = this.data.joining && inviteCode !== this.data.inviteCode
      this.setData({ inviteCode, preview: null, previewHint: '', ...(reset ? { memberDraft: inviteDraft() } : {}) })
    },
    codeInput(e) {
      const inviteCode = clean(e.detail.value)
      this.setInviteCode(inviteCode)
      if (inviteCode.length === 8) this.previewCode()
      return inviteCode
    },
    async previewCode() {
      const code = this.data.inviteCode,
        token = {}
      this._previewRequest = token
      if (!ws.familyCode(code)) {
        this.setData({ preview: null, previewHint: '家庭码需要同时包含字母和数字，请核对后修改。', previewRetry: false })
        return
      }
      this.setData({ previewHint: '' })
      const current = () =>
        this._previewRequest === token &&
        joiningFamily(this.data) &&
        this.data.inviteCode === code
      try {
        const preview = await family.previewFamily(code)
        if (current()) this.setData({ preview, previewHint: '' })
      } catch (e) {
        if (current()) this.setData({ preview: null, previewHint: e.message || '暂时无法验证家庭码', previewRetry: true })
      }
    },
    memberField(e) {
      const { field, value } = e.detail
      const d = this.data.memberDraft
      const isJoining = joiningFamily(this.data)
      if (isJoining && this.data.familyBusy) return
      if (field === 'role') {
        const nickname = d.nickname === d.role || !d.nickname ? value : d.nickname
        const elder = ws.elder(value)
        this.setData({
          'memberDraft.role': value,
          'memberDraft.nickname': nickname,
          'memberDraft.prefs.large': isJoining ? elder || (this.data.onboarding && this.data.large) : elder || d.prefs.large,
          'memberDraft.prefs.viewMode': isJoining
            ? (elder ? 'viewer' : 'caregiver')
            : (elder && !ws.elder(d.role) ? 'viewer' : (d.prefs?.viewMode || (elder ? 'viewer' : 'caregiver')))
        })
      } else if (field === 'large') this.setData({ 'memberDraft.prefs.large': value === sizes[1] })
      else if (field === 'viewMode')
        this.setData({ 'memberDraft.prefs.viewMode': value === '关爱视角' ? 'viewer' : 'caregiver' })
      else if (field === 'defaultBottleMl')
        this.setData({ 'memberDraft.prefs.defaultBottleMl': parseInt(value, 10) })
      else if (field === 'defaultFilter') this.setData({ 'memberDraft.prefs.defaultFilter': value })
      else if (e.currentTarget.dataset.field === 'haptic')
        this.setData({ 'memberDraft.prefs.haptic': value })
      else this.setData({ 'memberDraft.nickname': value })
    },
    async submitOnboardingJoin() {
      if (this.data.familyBusy || !this.data.onboarding || !this.data.joining) return
      if (this.data.preview?.familyCode !== this.data.inviteCode) return this.previewCode()
      if (!this.data.memberDraft.role) return media.toast('请选择你和宝宝的关系')
      this._pasteRequest = null
      this.setData({ familyBusy: true })
      try {
        await family.joinFamily(this.data.inviteCode, this.data.memberDraft)
        this.setData({ joining: false, inviteCode: '', preview: null, previewHint: '' })
        this.refresh()
        media.tactile()
        media.toast('已加入家庭')
      } catch (e) {
        media.toast(e.message || '请检查网络后重试')
      } finally {
        this.setData({ familyBusy: false })
      }
    },
    async familyAction(run, message) {
      if (this.data.familyBusy) return
      this.setData({ familyBusy: true })
      try {
        await run()
        this.refresh()
        this.openFamily()
        if (message) {
          media.tactile()
          media.toast(message)
        }
      } catch (e) {
        media.toast(e.message || '请检查网络后重试')
      } finally {
        this.setData({ familyBusy: false })
      }
    },
    saveMember() {
      if (this.data.sheet === 'joinFamily') {
        if (this.data.preview?.familyCode !== this.data.inviteCode) return this.previewCode()
        return this.familyAction(
          () => family.joinFamily(this.data.inviteCode, this.data.memberDraft),
          '已加入家庭'
        )
      }
      return this.familyAction(
        () =>
          this.data.addingLocal
            ? family.addLocalMember(this.data.memberDraft)
            : family.updateMember(this.data.memberDraft),
        '配置已保存'
      )
    },
    newFamily() {
      return this.familyAction(() => family.createFamily(), '已创建独立家庭')
    },
    switchSpace(e) {
      return this.familyAction(() => family.switchFamily(e.currentTarget.dataset.code))
    },
    openSavedSpace(e) {
      return this.familyAction(() => family.setEnv(e.currentTarget.dataset.archive || ''))
    },
    async syncNow() {
      if (this.data.familyBusy) return
      this.setData({ familyBusy: true })
      try {
        const ok = await family.sync()
        this.refresh()
        const status = family.info().syncStatus
        media.toast(ok
          ? status.pendingMediaCount > 0 ? '文字已同步，还有 ' + status.pendingMediaCount + ' 张照片待上传' : '家庭已同步'
          : status.state === 'unconfigured' ? '当前未配置云服务，已保存在本机'
          : status.lastError?.message || '已保存在本机，稍后自动重试')
      } catch (e) {
        media.toast(e.message)
      } finally {
        this.setData({ familyBusy: false })
      }
    }
  }
}

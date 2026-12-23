const { create } = require('../../utils/page')
const store = require('../../utils/store')
const family = require('../../utils/family')
const ws = require('../../utils/workspace')
const workbench = require('../../utils/agent-workbench')
const { dateKey } = require('../../utils/date')
const media = require('../../utils/media')
const { getVersionInfo } = require('../../utils/version')

const HIGHLIGHTS = [
  '母乳吸出与瓶喂分开并列展示：首页「奶量」卡与趋势 24h「吸奶」轨道、7 日「吸奶ml」柱状图同步展示吸出 ml 与时长，避免重复计入摄入量',
  '瓶喂母乳支持选填左右侧：切换为「瓶喂母乳」时可选左侧／右侧（再次点击可取消），并同步支持语音速记与芽芽助手卡片',
  '成长记录前置与时间线收起：快速记录下直达「成长记录」，照护时间线默认显 5 条并支持「展开全部」',
  '首页更清爽：今日卡集中日期、4 格数据和一行「下次喂奶」，点开看完整预测'
]

const VOLUME_OPTIONS = ws.volumes.map((ml) => ({ ml, label: ml + ' ml' }))

function pendingSyncText(status = {}) {
  return [status.pendingDirty ? '本地更改待上传' : '', status.pendingMediaCount > 0 ? status.pendingMediaCount + ' 张照片待上传' : ''].filter(Boolean).join(' · ')
}
function formatSyncStatus(space, now = Date.now()) {
  if (space.env) return '📱 旧版手记 · 仅保存在本机'
  const status = space.syncStatus || {}
  const detail = pendingSyncText(status)
  if (status.state === 'unconfigured') return '📱 未配置云服务 · 本机离线手记模式'
  if (status.state === 'syncing') return '☁️ 同步中…'
  if (status.state === 'offline') return '📡 当前网络不可用'
  if (status.state === 'error') return '⚠️ 同步异常'
  if (status.state === 'pending') return '⏳ ' + (detail || '本地更改待上传')
  if (status.state === 'synced' || space.connected) {
    if (!status.lastSyncedAt) return '☁️ 已同步'
    if (now - status.lastSyncedAt < 60000) return '☁️ 已同步 · 刚刚同步'
    const date = new Date(status.lastSyncedAt)
    return '☁️ ' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0') + ' 已同步'
  }
  return '⏳ 本地更改待上传'
}

function formatCaregiver(member) {
  if (!member) return '妈妈'
  return member.nickname && member.nickname !== member.role
    ? member.role + ' · ' + member.nickname
    : member.role
}

const pageDef = create(4, {
  data: {
    volumeOptions: VOLUME_OPTIONS,
    filterOptions: ws.filters,
    highlights: HIGHLIGHTS,
    caregiverLabel: '',
    syncStatusText: '',
    syncErrorText: '',
    syncPendingText: '',
    isSyncing: false,
    babyProfiles: [],
    prefs: {
      large: false,
      viewMode: 'caregiver',
      haptic: true,
      defaultBottleMl: 120,
      defaultFilter: ws.filters[0]
    },
    autoSpeak: false,
    versionInfo: getVersionInfo()
  },
  view() {
    const state = store.load()
    const space = family.info()
    const today = dateKey()
    const babyProfiles = state.babies.map((item) => ({
      id: item.id,
      name: item.name,
      birth: item.birth,
      ageLabel: workbench.age(item.birth, today).label,
      sexLabel: item.sex === 'boys' ? '男宝' : '女宝',
      delivery: item.delivery || '顺产',
      demo: Boolean(item.demo),
      active: state.active === item.id,
      canDelete: state.babies.length > 1 || Boolean(item.demo)
    }))
    const wb = workbench.preferences()
    return {
      caregiverLabel: formatCaregiver(space.member),
      syncStatusText: formatSyncStatus(space),
      syncErrorText: !space.env && space.syncStatus?.state === 'error' ? space.syncStatus.lastError?.message || '' : '',
      syncPendingText: !space.env && !['pending', 'unconfigured'].includes(space.syncStatus?.state) ? pendingSyncText(space.syncStatus) : '',
      isSyncing: space.syncStatus?.state === 'syncing',
      babyProfiles,
      prefs: { ...space.member.prefs },
      autoSpeak: Boolean(wb.autoSpeak),
      versionInfo: getVersionInfo()
    }
  },
  prefViewModeTap(e) {
    const nextMode = e?.currentTarget?.dataset?.mode === 'viewer' ? 'viewer' : 'caregiver'
    if (nextMode !== this.data.viewMode) {
      this.run(() => store.viewMode(nextMode), nextMode === 'viewer' ? '已切换为关爱视角' : '已切换为照护视角')
    }
  },
  prefSizeTap(e) {
    const nextLarge = e?.currentTarget?.dataset?.size === 'large'
    if (nextLarge !== this.data.large) {
      this.run(() => store.large(nextLarge), '')
    }
  },
  prefHapticChange(e) {
    const haptic = typeof e?.detail?.value === 'boolean' ? e.detail.value : !this.data.prefs.haptic
    if (haptic === this.data.prefs.haptic) return
    this.run(() => family.updateMember({ prefs: { haptic } }), '', haptic)
  },
  prefVolumeTap(e) {
    const ml = Number(e?.currentTarget?.dataset?.ml)
    if (!ws.volumes.includes(ml) || ml === this.data.prefs.defaultBottleMl) return
    this.run(() => family.updateMember({ prefs: { defaultBottleMl: ml } }), '')
  },
  prefFilterTap(e) {
    const filter = e?.currentTarget?.dataset?.filter
    if (!ws.filters.includes(filter) || filter === this.data.prefs.defaultFilter) return
    this.run(() => family.updateMember({ prefs: { defaultFilter: filter } }), '')
  },
  toggleAutoSpeak(e) {
    const next = typeof e?.detail?.value === 'boolean' ? e.detail.value : !this.data.autoSpeak
    if (next === this.data.autoSpeak) return
    const wb = workbench.preferences()
    try {
      workbench.savePreferences(wb.currentModel.id, wb.thinkingEffort, next)
      this.setData({ autoSpeak: next })
      media.tactile()
    } catch (_) {
      media.toast('本机空间不足，偏好暂未保存')
    }
  },
  openPrivacyContract() {
    if (typeof wx === 'undefined' || typeof wx.openPrivacyContract !== 'function') {
      media.toast('当前微信环境暂不支持查看隐私指引')
      return
    }
    wx.openPrivacyContract({
      fail: () => media.toast('暂时无法打开隐私保护指引，请稍后重试')
    })
  }
})

const baseOpenProfiles = pageDef.openProfiles
const baseCloseSheet = pageDef.closeSheet
const baseOpenAgent = pageDef.openAgent

pageDef.syncBar = function () {
  const bar = this.getTabBar && this.getTabBar()
  if (bar?.sync) bar.sync()
}

pageDef.openFamily = function () {
  this.setData({section:'成员'})
  if (this.data.sheet) this.closeSheet()
  this.refresh()
}

pageDef.openProfiles = function () {
  this._fromProfilesSheet = true
  return baseOpenProfiles.call(this)
}

pageDef.closeSheet = function () {
  this._fromProfilesSheet = false
  return baseCloseSheet.call(this)
}

pageDef.keepProfile = function () {
  if (this.data.returnToProfile) this.showSheet('profile', '编辑宝宝档案')
  else if (this._fromProfilesSheet) baseOpenProfiles.call(this)
  else this.closeSheet()
}

pageDef.deleteProfile = function () {
  if (!this.run(() => store.deleteProfile(this.data.deleteProfileId), '档案已删除')) return
  if (this._fromProfilesSheet) baseOpenProfiles.call(this)
  else this.closeSheet()
}

pageDef.openAgent = function (e = {}) {
  return baseOpenAgent.call(this, {
    ...e,
    currentTarget: { dataset: {}, ...(e?.currentTarget || {}) }
  })
}

Page(pageDef)
module.exports = { formatSyncStatus }

const { create } = require('../../utils/page')
const store = require('../../utils/store')
const family = require('../../utils/family')
const ws = require('../../utils/workspace')
const workbench = require('../../utils/agent-workbench')
const { dateKey } = require('../../utils/date')
const media = require('../../utils/media')
const { getVersionInfo } = require('../../utils/version')

const HIGHLIGHTS = [
  '更轻快的语音播报语速：童声（lovely_girl / cute_boy / clever_boy）默认提升至 1.22×，内置兜底语音提升至 spd=6，并刷新本机缓存让新语速即时生效',
  'DeepSeek 流式顺滑与自然口语：服务端中文流式冲刷门槛收紧至 4 字、客户端新增 36 ms 自适应顺滑逐字动画，同时去除刻板栏目标题让回答像家人聊天一样顺畅自然',
  '首次进入家庭码引导：新设备启动不展示示例宝宝与假数据，支持粘贴或输入 8 位家庭码加入或从零录入我的宝宝',
  '精简思考动画：隐藏冗长英文思考文本，思考阶段仅显示动态字符提示「思考中 ···」，完成后默认收起'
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

const { create } = require('../../utils/page')
const store = require('../../utils/store')
const family = require('../../utils/family')
const ws = require('../../utils/workspace')
const workbench = require('../../utils/agent-workbench')
const { dateKey } = require('../../utils/date')
const media = require('../../utils/media')

const ENV_LABELS = {
  release: '正式版',
  trial: '体验版',
  develop: '开发版'
}

const HIGHLIGHTS = [
  '芽芽语音对话与播报：支持语音提问转文字，回复可自动或点按朗读',
  '清爽单行顶栏与五槽导航：一屏直达日常、趋势、后勤与个人设置',
  '多链接批量识物登记：粘贴多条商品分享口令即可一次识别入库',
  '家庭空间多端协同：8位家庭码邀请家人，照护记录与个人偏好独立同步'
]

const VOLUME_OPTIONS = ws.volumes.map((ml) => ({ ml, label: ml + ' ml' }))

function resolveVersionInfo() {
  try {
    const mod = require('../../utils/version')
    if (mod && typeof mod.getVersionInfo === 'function') return mod.getVersionInfo()
  } catch (_) {}
  let info
  try {
    if (typeof wx !== 'undefined') info = wx.getAccountInfoSync?.()?.miniProgram
  } catch (_) {}
  const rawVersion = typeof info?.version === 'string' ? info.version.trim().replace(/^[vV]/, '') : ''
  const version = rawVersion || '1.5.5'
  const rawEnv = typeof info?.envVersion === 'string' ? info.envVersion.trim() : ''
  const envVersion = Object.prototype.hasOwnProperty.call(ENV_LABELS, rawEnv) ? rawEnv : 'release'
  return {
    version,
    envVersion,
    envLabel: ENV_LABELS[envVersion],
    displayVersion: 'v' + version
  }
}

function formatSyncStatus(space) {
  if (space.env) return '📱 旧版手记 · 仅保存在本机'
  if (space.connected) {
    return space.wechatAuth ? '☁️ 微信已登录 · 云同步已连接' : '☁️ 云同步已连接 · CloudBase'
  }
  return '📱 本地模式 · 联网后自动多端同步'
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
    babyProfiles: [],
    prefs: {
      large: false,
      haptic: true,
      defaultBottleMl: 120,
      defaultFilter: ws.filters[0]
    },
    autoSpeak: false,
    versionInfo: resolveVersionInfo()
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
      babyProfiles,
      prefs: { ...space.member.prefs },
      autoSpeak: Boolean(wb.autoSpeak),
      versionInfo: resolveVersionInfo()
    }
  },
  prefSizeTap(e) {
    const ds = e?.currentTarget?.dataset || {}
    const nextLarge = ds.size ? ds.size === 'large' : Boolean(ds.large)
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
  if (bar) {
    bar.setData({
      selected: 4,
      large: store.load().large,
      covered: Boolean(this.data.sheet)
    })
  }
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

const APP_VERSION = '1.5.15'

const ENV_LABELS = {
  release: '正式版',
  trial: '体验版',
  develop: '开发版'
}

function getVersionInfo(account) {
  let info = account
  if (!info) {
    try {
      if (typeof wx !== 'undefined') info = wx.getAccountInfoSync?.()?.miniProgram
    } catch (_) {}
  }
  const rawVersion = typeof info?.version === 'string' ? info.version.trim().replace(/^[vV]/, '') : ''
  const version = rawVersion || APP_VERSION
  const rawEnv = typeof info?.envVersion === 'string' ? info.envVersion.trim() : ''
  const envVersion = Object.prototype.hasOwnProperty.call(ENV_LABELS, rawEnv) ? rawEnv : 'release'
  return {
    version,
    envVersion,
    envLabel: ENV_LABELS[envVersion],
    displayVersion: 'v' + version
  }
}

module.exports = {
  APP_VERSION,
  getVersionInfo
}

const defaults = require('./config.example')

function localConfig() {
  try {
    return require('./config.local')
  } catch (_) {
    return {}
  }
}

function accountInfo() {
  try {
    if (typeof wx !== 'undefined') return wx.getAccountInfoSync?.()?.miniProgram || {}
  } catch (_) {
    // Account information can be unavailable in a simulator or before login.
  }
  return {}
}

function getConfig(settings = localConfig(), account = accountInfo()) {
  const channel = settings?.envVersions?.[account.envVersion]
  const config = { ...defaults }
  for (const field of Object.keys(defaults)) {
    const value = channel?.[field] ?? settings?.[field]
    if (typeof value === 'string') config[field] = value.trim() || defaults[field]
  }
  config.baseUrl = config.baseUrl.replace(/\/+$/, '')
  config.wxProviderId ||= account.appId || ''
  return config
}

function hasCloudConfig(config) {
  return Boolean(config.envId && config.baseUrl && config.publishableKey)
}

module.exports = { getConfig, hasCloudConfig }

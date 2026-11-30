module.exports = {
  envId: '', // e.g. 'your-cloudbase-env-id'
  baseUrl: '', // e.g. 'https://your-cloudbase-env-id.api.tcloudbasegateway.com'
  bucket: 'anxinya',
  cloudRunService: 'anxinya-harness',
  wxProviderId: '', // Defaults to wx.getAccountInfoSync().miniProgram.appId
  publishableKey: '' // CloudBase anonymous publishable key for /auth/v1 token exchange
}

// Optional develop, trial or release overrides in config.local.js:
// module.exports.envVersions = { trial: { cloudRunService: 'sprout-trial' } }

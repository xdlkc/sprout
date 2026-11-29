const pending = new Map()
let initialized = false
let contractName = '《安芽记小程序隐私保护指引》'

function activePrompt() {
  const pages = getCurrentPages()
  const prompt = pages[pages.length - 1]?.selectComponent?.('#privacy-prompt')
  return prompt?.pageHidden ? null : prompt
}

function reportExposure() {
  for (const [resolve, exposed] of pending) {
    if (!exposed) {
      pending.set(resolve, true)
      resolve({ event: 'exposureAuthorization' })
    }
  }
}

function present() {
  if (!pending.size) return
  const prompt = activePrompt()
  if (prompt) {
    prompt.setData({ visible: true, contractName }, () => {
      if (prompt.data.visible && prompt === activePrompt()) reportExposure()
    })
  }
}

function respond(prompt, decision) {
  if (!prompt.data.visible || prompt !== activePrompt()) return
  // A second API can join while the already-visible button is being tapped.
  reportExposure()
  const resolvers = [...pending.keys()]
  pending.clear()
  prompt.setData({ visible: false })
  for (const resolve of resolvers) resolve(decision)
}

function init() {
  if (initialized || typeof wx === 'undefined' || !wx.onNeedPrivacyAuthorization) return
  initialized = true
  wx.onNeedPrivacyAuthorization((resolve) => {
    pending.set(resolve, false)
    present()
  })
  wx.getPrivacySetting?.({
    success(setting) {
      if (setting.privacyContractName) {
        contractName = setting.privacyContractName
        present()
      }
    }
  })
}

module.exports = { init, present, respond }

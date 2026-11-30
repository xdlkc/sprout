import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export function isWechatAppId(value) {
  return typeof value === 'string' && /^wx[0-9a-f]{16}$/.test(value)
}

export function findDevToolsCli() {
  return [
    process.env.WECHAT_DEVTOOLS_CLI,
    '/Applications/wechatwebdevtools.app/Contents/MacOS/cli',
    path.join(os.homedir(), 'Applications/wechatwebdevtools.app/Contents/MacOS/cli'),
    '/Applications/微信开发者工具.app/Contents/MacOS/cli'
  ].find((file) => file && fs.existsSync(file))
}

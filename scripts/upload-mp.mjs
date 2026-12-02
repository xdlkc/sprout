import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import clientConfig from '../miniprogram/config.js'
import versionInfo from '../miniprogram/utils/version.js'
import { findDevToolsCli, isWechatAppId } from './wechat-project.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

async function upload() {
  const { values } = parseArgs({ options: {
    version: { type: 'string', short: 'v' },
    desc: { type: 'string', short: 'd' }
  } })
  const version = (values.version ?? versionInfo.APP_VERSION ?? '').trim()
  if (!version) throw Error('Usage: npm run upload:mp -- [-v <version>] [-d <description>]')

  const privateFile = path.join(root, 'project.private.config.json')
  const appid = process.env.WECHAT_APPID?.trim() ||
    (fs.existsSync(privateFile) && JSON.parse(fs.readFileSync(privateFile, 'utf8')).appid)
  if (!isWechatAppId(appid) || appid === 'wx0000000000000000')
    throw Error('Set a real AppID in project.private.config.json or WECHAT_APPID before uploading.')
  const config = clientConfig.getConfig(undefined, { envVersion: 'trial', appId: appid })
  if (!clientConfig.hasCloudConfig(config))
    throw Error('Set envId, baseUrl and publishableKey in miniprogram/config.local.js for the trial build.')
  const cli = findDevToolsCli()
  if (!cli) throw Error('Set WECHAT_DEVTOOLS_CLI to the WeChat DevTools CLI executable.')
  const args = ['upload', '--project', root, '-v', version]
  if (values.desc) args.push('-d', values.desc)

  const projectFile = path.join(root, 'project.config.json')
  const backup = path.join(root, '.cloudbase', 'project.config.before-upload.json')
  fs.mkdirSync(path.dirname(backup), { recursive: true })
  try {
    fs.copyFileSync(projectFile, backup, fs.constants.COPYFILE_EXCL)
  } catch (error) {
    if (error.code === 'EEXIST')
      throw Error('An upload owns .cloudbase/project.config.before-upload.json. If it was interrupted, restore that file first.')
    throw error
  }

  try {
    const project = JSON.parse(fs.readFileSync(backup, 'utf8'))
    fs.writeFileSync(projectFile, JSON.stringify({ ...project, appid }, null, 2) + '\n')
    const child = spawn(cli, args, { stdio: 'inherit' })
    const interrupt = () => child.kill('SIGINT')
    const terminate = () => child.kill('SIGTERM')
    process.on('SIGINT', interrupt)
    process.on('SIGTERM', terminate)
    try {
      const [code, signal] = await once(child, 'close')
      if (code !== 0) throw Error('WeChat upload failed (' + (signal || code) + ').')
    } finally {
      process.off('SIGINT', interrupt)
      process.off('SIGTERM', terminate)
    }
  } finally {
    fs.renameSync(backup, projectFile)
  }
}

try {
  await upload()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}

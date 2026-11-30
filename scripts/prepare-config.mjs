import { constants, copyFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

export function prepareConfig(project = root) {
  const mp = path.join(project, 'miniprogram')
  try {
    copyFileSync(path.join(mp, 'config.example.js'), path.join(mp, 'config.local.js'), constants.COPYFILE_EXCL)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) prepareConfig()

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse as parseJS } from 'acorn'
import { parseDocument } from 'htmlparser2'
import postcss from 'postcss'
import { TmplGroup } from 'glass-easel-template-compiler'
import { prepareConfig } from './prepare-config.mjs'
import { findDevToolsCli, isWechatAppId } from './wechat-project.mjs'

const require = createRequire(import.meta.url)
export const root = fileURLToPath(new URL('../', import.meta.url))
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const source = (f) => fs.readFileSync(f, 'utf8')
function expect(ok, message) {
  if (!ok) throw Error(message)
}
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const name = path.join(dir, e.name)
    expect(!e.isSymbolicLink(), '上传目录中存在符号链接 ' + name)
    return e.isDirectory() ? files(name) : [name]
  })
}
function definition(js, kind) {
  let result
  const original = globalThis[kind]
  globalThis[kind] = (d) => {
    result = d
  }
  try {
    delete require.cache[require.resolve(js)]
    require(js)
  } finally {
    if (original === undefined) delete globalThis[kind]
    else globalThis[kind] = original
  }
  expect(result && typeof result === 'object', js + ' 缺少 ' + kind + '()')
  return result
}
const native = new Set(
  'view text image button block picker slider switch input textarea scroll-view page-meta canvas slot include import template wxs label form navigator checkbox checkbox-group radio radio-group progress icon rich-text cover-view cover-image movable-area movable-view swiper swiper-item video audio camera map picker-view picker-view-column root-portal page-container match-media'.split(
    ' '
  )
)
function checkMarkup(sourceFile, methods, components, resolve, chain = []) {
  expect(!chain.includes(sourceFile), 'WXML 循环包含 ' + sourceFile)
  const doc = parseDocument(source(sourceFile), { xmlMode: true, recognizeSelfClosing: true })
  function siblings(nodes) {
    let previous = null
    for (const node of nodes) {
      if (!node.attribs) {
        if (node.type === 'text' && node.data.trim()) previous = null
        continue
      }
      const a = node.attribs,
        name = node.name
      const check = (ok, msg) => expect(ok, sourceFile + ' <' + name + '> ' + msg)
      check(native.has(name) || Object.hasOwn(components, name), '未注册组件')
      const conds = ['wx:if', 'wx:elif', 'wx:else'].filter((k) => Object.hasOwn(a, k))
      check(conds.length <= 1, '多个条件指令')
      for (const [k, value] of Object.entries(a)) {
        if (k.startsWith('wx:'))
          check(
            ['wx:if', 'wx:elif', 'wx:else', 'wx:for', 'wx:for-item', 'wx:for-index', 'wx:key'].includes(k),
            '未知指令 ' + k
          )
        if (['wx:if', 'wx:elif', 'wx:for'].includes(k))
          check(/^\s*\{\{[\s\S]*\S[\s\S]*\}\}\s*$/.test(value) && value.slice(2, -2).trim(), '无效的 ' + k)
        if (k === 'wx:else') check(value === '', 'wx:else 不能有值')
        if (['wx:elif', 'wx:else'].includes(k))
          check(previous && ('wx:if' in previous || 'wx:elif' in previous), '孤立的 ' + k)
        if (['wx:for-item', 'wx:for-index', 'wx:key'].includes(k))
          check('wx:for' in a && value, k + ' 缺少循环或值')
        if (['wx:for-item', 'wx:for-index'].includes(k))
          check(/^[A-Za-z_$][\w$]*$/.test(value), '循环变量名无效')
        if (/^(?:(?:capture-)?(?:bind|catch)|mut-bind):?[\w-]+$/.test(k))
          check(typeof methods[value] === 'function', k + ' 处理函数不存在 ' + value)
      }
      if (['include', 'import'].includes(name))
        checkMarkup(resolve(sourceFile, a.src), methods, components, resolve, chain.concat(sourceFile))
      if (name === 'image' && a.src && !a.src.includes('{{') && !a.src.startsWith('data:'))
        check(fs.existsSync(resolve(sourceFile, a.src)), '图片不存在 ' + a.src)
      if (node.children) siblings(node.children)
      previous = a
    }
  }
  siblings(doc.children)
}
function compileWithNativeTools(mp, files) {
  // WCC and WCSC are standalone compilers inside the installation.
  const cli = findDevToolsCli()
  if (!cli) return false
  const bin = path.resolve(path.dirname(cli), '../Resources/app.asar.unpacked/node_modules/wcc-exec')
  if (!['wcc', 'wcsc'].every((name) => fs.existsSync(path.join(bin, name)))) return false
  for (const [name, ext] of [
    ['wcc', '.wxml'],
    ['wcsc', '.wxss']
  ]) {
    const paths = files.filter((f) => f.endsWith(ext)).map((f) => './' + path.relative(mp, f))
    const args = name === 'wcsc' ? ['-js', '-pc', String(paths.length), ...paths] : paths
    execFileSync(path.join(bin, name), args, {
      cwd: mp,
      timeout: 30000,
      stdio: ['ignore', 'ignore', 'pipe']
    })
  }
  return true
}
export function audit(project = root) {
  prepareConfig(project)
  const p = json(path.join(project, 'project.config.json'))
  const validAppId = (id) => id === 'touristappid' || isWechatAppId(id)
  expect(validAppId(p.appid), 'project.config.json AppID 无效')
  const privatePath = path.join(project, 'project.private.config.json')
  let privateConfig = {}
  if (fs.existsSync(privatePath)) {
    privateConfig = json(privatePath)
    expect(validAppId(privateConfig?.appid), 'project.private.config.json AppID 无效')
  }
  const cfg = { ...p, ...privateConfig, setting: { ...p.setting, ...privateConfig.setting } }
  expect(
    p.miniprogramRoot === 'miniprogram/' && cfg.miniprogramRoot === p.miniprogramRoot,
    'miniprogramRoot 应为 miniprogram/'
  )
  expect(cfg.compileType === 'miniprogram', '无效的项目类型')
  for (const key of ['es6', 'enhance', 'postcss', 'minified'])
    expect(cfg.setting[key] === true, 'project.setting.' + key)
  expect(typeof cfg.setting.urlCheck === 'boolean', 'project.setting.urlCheck')
  expect(p.cloudfunctionRoot === 'cloudfunctions/' && cfg.cloudfunctionRoot === p.cloudfunctionRoot,
    'cloudfunctionRoot 应为 cloudfunctions/')
  const fn = path.join(project, p.cloudfunctionRoot, 'anxinya-sync')
  const manifest = json(path.join(fn, 'package.json'))
  expect(manifest.name === 'anxinya-sync' && manifest.main === 'index.js' && manifest.dependencies?.['wx-server-sdk'],
    '云函数入口或 wx-server-sdk 依赖缺失')
  for (const name of fs.readdirSync(fn).filter((name) => name.endsWith('.js')))
    parseJS(source(path.join(fn, name)), { ecmaVersion: 2022 })
  expect(/exports\.main\s*=/.test(source(path.join(fn, manifest.main))), '云函数缺少 main')
  const mp = path.resolve(project, p.miniprogramRoot)
  expect(source(path.join(mp, 'utils/workspace.js')) === source(path.join(fn, 'workspace.js')), '两端合并逻辑不一致')
  expect(source(path.join(mp, 'utils/jd-html.js')) === source(path.join(fn, 'jd-html.js')), '两端京东解析逻辑不一致')
  function resolve(owner, ref) {
    expect(typeof ref === 'string' && ref.length && !/^(?:\w+:|\/\/)/.test(ref), '资源路径无效 ' + ref)
    const target = ref.startsWith('/')
      ? path.resolve(mp, '.' + ref)
      : path.resolve(path.dirname(owner), ref)
    expect(target.startsWith(mp + path.sep), '资源超出上传目录 ' + ref)
    return target
  }
  const appFile = path.join(mp, 'app.json'),
    app = json(appFile)
  expect(
    app.renderer === 'webview' && app.window && ['custom', 'default'].includes(app.window.navigationStyle),
    'WebView 窗口配置无效'
  )
  expect(
    Array.isArray(app.pages) && app.pages.length && new Set(app.pages).size === app.pages.length,
    'pages 配置无效'
  )
  const mainTabs = ['home', 'trends', 'meals', 'inventory', 'mine'].map((n) => 'pages/' + n + '/index')
  expect(mainTabs.every((p) => app.pages.includes(p)), '缺少主页签')
  expect(app.pages.includes('pages/nursing/index'), '缺少亲喂子页面')
  expect(app.pages.includes('pages/moments/index'), '缺少成长记录子页面')
  expect(app.pages.includes('pages/agent/index'), '缺少芽芽智能助手子页面')
  expect(
    app.tabBar?.custom === true && Array.isArray(app.tabBar.list) && app.tabBar.list.length === 5,
    'custom-tab-bar 配置无效'
  )
  for (const color of [app.tabBar.color, app.tabBar.selectedColor, app.tabBar.backgroundColor]) {
    expect(typeof color === 'string' && /^#[a-f\d]{6}$/i.test(color), 'tabBar 颜色无效')
  }
  expect(['white', 'black'].includes(app.window.navigationBarTextStyle), '导航栏文字颜色无效')
  expect(Object.prototype.toString.call(app.usingComponents) === '[object Object]', 'usingComponents 无效')
  const tabs = app.tabBar.list.map((t) => {
    expect(t.text && app.pages.includes(t.pagePath), 'tabBar 指向未注册页面')
    return t.pagePath
  })
  expect(mainTabs.every((p, i) => p === tabs[i]) && app.pages[0] === tabs[0], 'tabBar 页签或首页有误')
  expect(Array.isArray(json(resolve(appFile, app.sitemapLocation)).rules), 'sitemap 无效')
  definition(path.join(mp, 'app.js'), 'App')
  expect(fs.existsSync(path.join(mp, 'app.wxss')), '缺少 app.wxss')
  const all = files(mp),
    size = all.reduce((n, f) => n + fs.statSync(f).size, 0)
  expect(size < 2 * 1024 * 1024, '主包须严格小于 2 MiB，目前 ' + size + ' 字节')
  const compiler = new TmplGroup()
  try {
    for (const f of all) {
      if (f.endsWith('.wxml')) {
        const markup = source(f)
        const issues = compiler.addTmpl(path.relative(mp, f).replace(/\.wxml$/, ''), markup)
        if (issues.length) {
          const lines = markup.split('\n')
          throw Error(
            issues
              .map((x) => {
                const snippet = lines[x.startLine].slice(Math.max(0, x.startColumn - 8), x.startColumn + 62)
                return (
                  f +
                  ':' +
                  (x.startLine + 1) +
                  ':' +
                  (x.startColumn + 1) +
                  ' ' +
                  x.message +
                  ' · ' +
                  snippet
                )
              })
              .join('\n')
          )
        }
      }
      if (f.endsWith('.json')) json(f)
      if (f.endsWith('.js')) parseJS(source(f), { ecmaVersion: 2022 })
      if (f.endsWith('.wxss')) {
        const sheet = postcss.parse(source(f), { from: f })
        sheet.walkAtRules(/^import$/i, (r) => {
          expect(!/(?:https?:|\/\/|data:)/i.test(r.params), f + ' 禁止外部 WXSS 导入')
          const match = r.params.match(/^(?:url\(\s*)?["']([^"']+)["']\s*\)?$/)
          expect(match && fs.existsSync(resolve(f, match[1])), f + ' WXSS 导入不存在')
        })
      }
    }
    compiler.getWxGenObjectGroups()
  } finally {
    compiler.free()
  }
  const checked = new Set()
  function unit(base, kind) {
    if (checked.has(base)) return
    checked.add(base)
    for (const ext of ['.js', '.json', '.wxml', '.wxss'])
      expect(fs.existsSync(base + ext), '缺少 ' + base + ext)
    const conf = json(base + '.json')
    if (kind === 'Component') expect(conf.component === true, base + ' 缺少 component:true')
    const def = definition(base + '.js', kind),
      methods = kind === 'Page' ? def : def.methods || {}
    checkMarkup(base + '.wxml', methods, { ...app.usingComponents, ...conf.usingComponents }, resolve)
    for (const v of Object.values(conf.usingComponents || {})) unit(resolve(base + '.json', v), 'Component')
  }
  for (const page of app.pages) unit(resolve(appFile, page), 'Page')
  for (const v of Object.values(app.usingComponents || {})) unit(resolve(appFile, v), 'Component')
  unit(path.join(mp, 'custom-tab-bar/index'), 'Component')
  return {
    native: compileWithNativeTools(mp, all),
    size,
    files: all.length,
    pages: app.pages.length,
    components: checked.size - app.pages.length
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const r = audit()
    console.log(
      '小程序校验通过 · ' +
        r.pages +
        ' 页 · ' +
        r.components +
        ' 个组件 · ' +
        r.files +
        ' 个文件 · 主包 ' +
        r.size +
        ' / 2097152 字节' +
        (r.native ? ' · WCC/WCSC 通过' : ' · WXML 编译通过')
    )
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}

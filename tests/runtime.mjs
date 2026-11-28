import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const require = createRequire(import.meta.url)
export const mp = fileURLToPath(new URL('../miniprogram/', import.meta.url))
const copy = (v) => (v === undefined ? undefined : structuredClone(v))
export const tap = (dataset) => ({
  type: 'tap',
  currentTarget: { dataset },
  target: { dataset },
  detail: {}
})
export const change = (value, dataset = {}) => ({ ...tap(dataset), type: 'change', detail: { value } })
export const choice = (field, value, multi = false) => ({ ...tap({}), detail: { field, value, multi } })
export function runtime(t, options = {}) {
  const now = options.now ?? new Date(2026, 5, 15, 15, 30).getTime()
  if (!options.reboot) t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now })
  for (const key of Object.keys(require.cache)) if (key.startsWith(mp)) delete require.cache[key]
  const disk = options.disk || new Map(),
    files = options.files || new Map()
  const calls = { toast: [], clipboard: [], vibrate: [], photo: [], modals: [], previews: [] }
  let last,
    current,
    app,
    keyboard,
    clipboard = '',
    stopped = false
  const pages = new Map(),
    defs = new Map(),
    components = new Set()
  const recorder = {
    onStop(fn) {
      this.stopFn = fn
    },
    offStop(fn) {
      if (this.stopFn === fn) this.stopFn = null
    },
    onError(fn) {
      this.errorFn = fn
    },
    offError(fn) {
      if (this.errorFn === fn) this.errorFn = null
    },
    start() {
      this.running = true
    },
    stop() {
      this.running = false
      files.set('wxfile://tmp/speech.mp3', 'audio')
      this.stopFn?.({ tempFilePath: 'wxfile://tmp/speech.mp3' })
    }
  }
  globalThis.wx = {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    getStorageSync: (k) => (disk.has(k) ? copy(disk.get(k)) : ''),
    setStorageSync: (k, v) => {
      if (Buffer.byteLength(JSON.stringify(v)) > 1024 * 1024) throw Error('single-key limit')
      disk.set(k, copy(v))
    },
    removeStorageSync: (k) => disk.delete(k),
    getFileSystemManager: () => ({
      copyFileSync(from, to) {
        if (!files.has(from)) throw Error('ENOENT')
        files.set(to, files.get(from))
      },
      unlinkSync(f) {
        if (!files.delete(f)) throw Error('ENOENT')
      }
    }),
    chooseMedia(o) {
      calls.photo.push(o)
      const p = 'wxfile://tmp/photo-' + calls.photo.length + '.jpg'
      files.set(p, 'image')
      o.success({ tempFiles: [{ tempFilePath: p }] })
    },
    requirePrivacyAuthorize: (o) => o.success({}),
    authorize: (o) => o.success({}),
    getRecorderManager: () => recorder,
    setClipboardData(o) {
      clipboard = o.data
      calls.clipboard.push(o.data)
      o.success?.({})
    },
    getClipboardData(o) {
      o.success({ data: clipboard })
    },
    showToast: (o) => calls.toast.push(o.title),
    vibrateShort: (o) => calls.vibrate.push(o.type),
    showModal: (o) => calls.modals.push(o.title),
    previewImage: (o) => calls.previews.push(o.urls),
    getWindowInfo: () => ({ pixelRatio: 2, windowWidth: 390, windowHeight: 844, statusBarHeight: 47 }),
    getMenuButtonBoundingClientRect: () => ({ top: 51, bottom: 83 }),
    onKeyboardHeightChange: (fn) => {
      keyboard = fn
    },
    offKeyboardHeightChange: (fn) => {
      if (keyboard === fn) keyboard = null
    },
    nextTick: queueMicrotask,
    pageScrollTo() {},
    switchTab(o) {
      show(o.url.split('/')[2])
      o.success?.({})
    }
  }
  globalThis.App = (d) => {
    last = d
  }
  globalThis.Page = (d) => {
    last = d
  }
  globalThis.Component = (d) => {
    last = d
  }
  globalThis.getApp = () => app
  globalThis.getCurrentPages = () => (current ? [current] : [])
  function definition(base) {
    if (!defs.has(base)) {
      last = null
      require(path.join(mp, base + '.js'))
      if (!last) throw Error('未注册 ' + base)
      defs.set(base, last)
    }
    return defs.get(base)
  }
  function instance(def, data, extra) {
    const x = {
      ...extra,
      data: copy(data),
      setData(patch, cb) {
        for (const [key, value] of Object.entries(patch)) {
          const keys = key.replace(/\[(\d+)\]/g, '.$1').split('.')
          let target = this.data
          for (const k of keys.slice(0, -1)) target = target[k] ??= {}
          if (value !== undefined) target[keys.at(-1)] = copy(value)
        }
        this.observe?.(Object.keys(patch))
        if (cb) cb.call(this)
      }
    }
    for (const [key, v] of Object.entries(def)) if (typeof v === 'function') x[key] = v.bind(x)
    return x
  }
  function component(name, props = {}, events = {}) {
    const base = name === 'custom-tab-bar' ? name + '/index' : 'components/' + name + '/index'
    const d = definition(base),
      data = { ...d.data }
    for (const [k, p] of Object.entries(d.properties || {})) {
      const type = p?.type === undefined ? p : p.type
      data[k] =
        p?.value ??
        (type === Boolean ? false : type === String ? '' : type === Number ? 0 : type === Array ? [] : null)
    }
    const x = instance(
      d.methods || {},
      { ...data, ...props },
      {
        base,
        events,
        triggerEvent(type, detail = {}) {
          this.events[type]?.({ ...tap({}), type, detail: copy(detail) })
        }
      }
    )
    x.observe = (keys) => {
      for (const [fields, fn] of Object.entries(d.observers || {})) {
        const names = fields.split(',').map((f) => f.trim())
        if (names.some((k) => keys.includes(k)))
          fn.apply(
            x,
            names.map((k) => x.data[k])
          )
      }
    }
    x.properties = x.data
    x.observe(Object.keys(d.properties || {}))
    d.lifetimes?.attached?.call(x)
    x.detach = () => {
      if (components.delete(x)) d.lifetimes?.detached?.call(x)
    }
    components.add(x)
    return x
  }
  function show(name) {
    if (current && current !== pages.get(name)) current.onHide?.()
    if (!pages.has(name)) {
      const base = 'pages/' + name + '/index',
        d = definition(base),
        bar = component('custom-tab-bar')
      const p = instance(d, d.data, { route: base, base, getTabBar: () => bar })
      pages.set(name, p)
      p.onLoad?.({})
    }
    current = pages.get(name)
    current.onShow?.()
    return current
  }
  function stop() {
    if (stopped) return
    for (const p of pages.values()) p.onUnload?.()
    for (const c of [...components]) c.detach()
    stopped = true
  }
  const appDef = definition('app')
  app = { ...appDef, globalData: copy(appDef.globalData) }
  app.onLaunch()
  app.onShow()
  function logger(page) {
    return component(
      'logger-form',
      { request: page.data.request },
      { saved: (e) => page.saved(e), timing: () => page.refresh(), newformula: (e) => page.newFormula(e) }
    )
  }
  t.after(stop)
  return {
    app,
    calls,
    disk,
    files,
    show,
    component,
    stop,
    logger,
    recorder,
    keyboard: (h) => keyboard?.({ height: h }),
    util: (name) => require(path.join(mp, 'utils', name)),
    current: () => current,
    tick: (ms) => t.mock.timers.tick(ms),
    reboot() {
      stop()
      return runtime(t, { disk, files, reboot: true })
    }
  }
}
export function personal(h, name = '宝宝', fields = {}) {
  const { dateKey, shift } = h.util('date')
  const s = h.util('store')
  s.saveProfile({ name, birth: shift(dateKey(), -65), gest: 36, sex: 'girls', ...fields })
  return s
}

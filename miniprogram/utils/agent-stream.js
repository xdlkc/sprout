const stages = {
  journal: '正在结合宝宝手记…',
  photo: '正在识别照片…',
  thinking: '正在深度思考…',
  writing: '正在生成建议…'
}

function bytesOf(value) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
}

function parse(data) {
  try { return JSON.parse(data) } catch (_) { throw Error('回复中断，请重试') }
}
function decode(bytes) {
  if (typeof TextDecoder === 'function') return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  // A complete UTF-8 line can be decoded on WeChat JSCore without browser globals.
  let escaped = ''
  for (const byte of bytes) escaped += '%' + byte.toString(16).padStart(2, '0')
  return decodeURIComponent(escaped)
}

function dispatchEvent(name, data, handlers = {}) {
  if (!data || !['status', 'reasoning', 'delta', 'done', 'error'].includes(name)) return
  if (name === 'error') {
    const err = Error(data.code === 'AI_NOT_ENABLED'
      ? (data.error || '当前家庭尚未开启芽芽 AI 助手，请联系管理员在后台开启')
      : '回复中断，请重试')
    if (data.code) err.code = data.code
    throw err
  }
  if (name === 'delta' && typeof data.text === 'string') handlers.delta?.(data.text)
  if (name === 'reasoning' && typeof data.text === 'string') handlers.reasoning?.(data.text)
  if (name === 'status' && Object.prototype.hasOwnProperty.call(stages, data.stage)) handlers.status?.(stages[data.stage])
}

// LF cannot occur inside a UTF-8 code point. Hold raw bytes until a whole line arrives.
function reader(handlers = {}) {
  let parts = [], length = 0, tail = '', seen = false, kind = '', lines = [], result
  let jsonBody = null
  function dispatch() {
    const name = kind, value = lines.join('\n')
    kind = ''
    lines = []
    if (!value || !['status', 'reasoning', 'delta', 'done', 'error'].includes(name)) return
    const data = parse(value)
    if (name === 'done') result = data
    dispatchEvent(name, data, handlers)
  }
  function line(raw) {
    const value = raw.replace(/\r$/, '')
    if (jsonBody !== null || value.trimStart().startsWith('{') && !kind && !lines.length) {
      jsonBody = (jsonBody || '') + value + '\n'
    } else if (!value) dispatch()
    else if (value.startsWith('event:')) kind = value.slice(6).trim()
    else if (value.startsWith('data:')) lines.push(value.slice(5).replace(/^ /, ''))
  }
  function decodeLine() {
    const joined = new Uint8Array(length)
    let pos = 0
    for (const chunk of parts) { joined.set(chunk, pos); pos += chunk.length }
    parts = []
    length = 0
    return decode(joined)
  }
  function push(chunk) {
    if (typeof chunk === 'string') {
      if (!chunk) return
      seen = true
      const rows = (tail + chunk).split('\n')
      tail = rows.pop()
      rows.forEach(line)
    } else {
      const bytes = bytesOf(chunk)
      if (!bytes?.length) return
      seen = true
      let start = 0
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] !== 10) continue
        parts.push(bytes.subarray(start, i))
        length += i - start
        line(decodeLine())
        start = i + 1
      }
      if (start < bytes.length) {
        parts.push(bytes.subarray(start))
        length += bytes.length - start
      }
    }
  }
  function finish(body) {
    const object = body && typeof body === 'object' && !bytesOf(body)
    if (!seen && !object) push(body)
    if (length) line(decodeLine())
    if (tail) line(tail)
    dispatch()
    if (typeof result?.message === 'string') return result
    if (object && typeof body.message === 'string') return body
    if (jsonBody !== null) return parse(jsonBody)
    throw Error('回复中断，请重试')
  }
  return { push, finish }
}
module.exports = { stages, dispatchEvent, reader }

const https = require('https')
const jd = require('./jd-html')
function request(url, timeout) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      { headers: { 'Accept-Encoding': 'identity', 'User-Agent': 'Mozilla/5.0 (iPhone)' } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          resolve({ location: res.headers.location })
          res.destroy()
          return
        }
        if (res.statusCode !== 200) {
          resolve({})
          res.destroy()
          return
        }
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (part) => {
          body += part
          if (body.length >= 98304) {
            resolve({ body })
            res.destroy()
          }
        })
        res.on('end', () => resolve({ body }))
        res.on('error', reject)
      }
    )
    const timer = setTimeout(() => req.destroy(Error('timeout')), timeout)
    req.on('error', reject)
    req.on('close', () => clearTimeout(timer))
  })
}
function resolveJdProduct(raw, fetch = request) {
  const deadline = Date.now() + 4000
  return jd.resolve(raw, (url) => {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw Error('timeout')
    return fetch(new URL(url), remaining)
  })
}
module.exports = { resolveJdProduct }

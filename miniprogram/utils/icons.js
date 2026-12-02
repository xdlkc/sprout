const paths = {
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  down: 'm7 10 5 5 5-5',
  right: 'm9 5 7 7-7 7',
  left: 'm15 5-7 7 7 7',
  close: 'm6 6 12 12M18 6 6 18',
  check: 'm4 12 5 5 11-11',
  sprout: 'M12 21v-8M12 15C6 16 3 12 3 7c5 0 9 2 9 8Zm0-4c0-5 3-8 9-8 0 5-3 8-9 8Z',
  baby: 'M5 10c-4 0-3 6 .5 6a7.2 7.2 0 0 0 13 0c3.5 0 4.5-6 .5-6a7.2 7.2 0 0 0-14 0ZM10 5q4-4 5 0t-3 1M8.7 12h.3m6 0h.3m-5.5 3q2 2 4 0',
  cal: 'M4 6h16v15H4zM4 10h16M8 3v5m8-5v5m-8 6h2m3 0h2m-7 3h2',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  diary: 'M6 3h12q2 0 2 2v15H6q-2 0-2-2V5q0-2 2-2Zm1 0v17m4-8c0-3 2-5 5-5 0 3-2 5-5 5Zm0 0v3',
  chart: 'M4 3v17h17M8 15v-4m5 4V8m5 7v-5M7 7l5-3 4 1 4-3',
  bowl: 'M3 11h18c-.5 5-4 9-9 9s-8.5-4-9-9Zm4 10h10M9 8q-2-2 0-4m4 4q-2-2 0-4m4 4 4-5',
  box: 'm3 7 9-4 9 4-9 5-9-5Zm0 0v10l9 5 9-5V7M12 12v10M7 5l10 5v4',
  wave: 'M3 10v4m4-7v10m5-14v18m5-15v12m4-8v4',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0V5Zm-4 6v1a7 7 0 0 0 14 0v-1m-7 8v3m-4 0h8',
  keyboard: 'M3 6h18v12H3V6Zm3 4h1m3 0h1m3 0h1m3 0h1M7 14h10',
  volume: 'M11 5 6 9H3v6h3l5 4V5Zm4.5 3.5a5 5 0 0 1 0 7m3-9.5a8.5 8.5 0 0 1 0 12',
  pencil: 'm4 16 11-11 4 4L8 20l-5 1 1-5Zm9-9 4 4m0-8 1-1 4 4-1 1',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Zm0 5v5l4 2',
  bottle: 'm10 3 3-1 2 3-2 2m-6 1 7-4 2 3-7 4-2-3Zm2 3 2 10q1 1 3 0l5-3q1-1 0-3l-4-7m-2 5 3-2m-2 5 3-2',
  heart: 'M12 20 3.8 12C-1 6 6 1 10 6l2 2 2-2c4-5 11 0 6.2 6L12 20Z',
  drop: 'M12 2C10 6 5 11 5 15a7 7 0 0 0 14 0c0-4-5-9-7-13Zm-3 12q0 3 2 4',
  moon: 'M19 15a8 8 0 0 1-10-11A9 9 0 1 0 20 15l-1 0Z',
  diaper: 'M3 5h18v5q0 8-9 11-9-3-9-11V5Zm0 3h18M4 12q6 0 7 7m9-7q-6 0-7 7',
  cam: 'M3 7h4l2-3h6l2 3h4v13H3V7Zm9 3a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7Z',
  eye: 'M2 12q10-13 20 0-10 13-20 0Zm10-3a3 3 0 1 0 0 6 3 3 0 1 0 0-6Z',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  swap: 'M3 8h16l-4-4m6 12H5l4 4',
  play: 'm7 4 13 8-13 8V4Z',
  pause: 'M8 4v16M16 4v16',
  stop: 'M5 5h14v14H5z',
  link: 'm10 13 4-4m-6 2-3 3a4 4 0 0 0 6 6l3-3m-4-10 3-3a4 4 0 0 1 6 6l-3 3',
  external: 'M13 4h7v7m0-7-10 10M9 5H4v15h15v-5',
  find: 'M10 3a7 7 0 1 0 0 14 7 7 0 1 0 0-14Zm5 12 6 6',
  alert: 'm12 3 10 18H2L12 3Zm0 6v5m0 3v.5',
  shield: 'M12 2c3 2 5 3 8 3v6q-1 7-8 11-7-4-8-11V5q5 0 8-3Zm-4 10 3 3 5-6',
  measure: 'm3 16 13-13 5 5L8 21l-5-5Zm4-4 3 3m0-6 3 3m0-6 3 3',
  water: 'M5 3h14l-2 18H7L5 3Zm1 8q3-3 6 0t6 0',
  download: 'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
  photo: 'M3 4h18v16H3zM4 16l5-5 4 4 3-3 4 4m-5-8h.1',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  leaf: 'M3 17C2 8 9 4 21 3c-1 10-5 17-16 15m0 0 10-9',
  up: 'm7 14 5-5 5 5',
  clothes: 'M8 4h8l4 4-3 3-2-2v11H9V9L7 11 4 8l4-4Zm2 0a2 2 0 0 0 4 0',
  stroller: 'M4 6h3l2 9h8l3-6H8m1-3a6 6 0 0 1 11 3M10 19a2 2 0 1 0 0 .1Zm7 0a2 2 0 1 0 0 .1Z',
  bath: 'M3 12h18l-2 6a4 4 0 0 1-4 3H9a4 4 0 0 1-4-3l-2-6Zm3 9-1 2m13-2 1 2M7 8a2 2 0 0 1 4 0v4',
  toy: 'M12 4a5 5 0 1 0 0 10 5 5 0 1 0 0-10Zm0 10v4m-2 2a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z',
  basket: 'M4 10h16l-1.6 9a2 2 0 0 1-2 1.6H7.6a2 2 0 0 1-2-1.6L4 10Zm4 0 2.5-5m5 5L13 5m-4 9v3m6-3v3',
  mine: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0'
}

const shapes = {
  meal: '<ellipse cx="24" cy="26" rx="20" ry="13" fill="#faf0dc"/><ellipse cx="24" cy="26" rx="15" ry="9" fill="#dfceac"/><path d="M12 26q0-8 7-8 7 1 7 8-7 5-14 0Z" fill="#fff6dc"/><path d="M26 26q-3-8 6-9 6 6-2 11Z" fill="#99b588"/><path d="m25 28 7-2 4 4-9 3Z" fill="#e9a078"/>',
  moment: `<g transform="rotate(-12 21 22)"><rect x="5" y="8" width="29" height="32" rx="4" fill="#a9bea4"/></g><g transform="rotate(8 27 26)"><rect x="12" y="10" width="30" height="32" rx="4" fill="#fff1d9"/><rect x="16" y="14" width="22" height="20" rx="2" fill="#efc2a3"/><circle cx="32" cy="19" r="2.5" fill="#ffedaf"/><path d="m16 29 7-8 7 8 3-4 5 6v3H16Z" fill="#b1c4a3"/><path d="M20 38h10" stroke="#bf8c71"/></g>`,
  breast: `<path d="M11 39c-.6-7 2.7-13 8.3-15l8 1c6.3 2.3 8.4 7.2 8.3 14Z" fill="#e5a496"/><path d="M11 29c0-6.3 2-12 2.4-15 1-6.6 10.8-10 16.3-5.5 3.3 2.6 2.7 6.8 1.8 9.5L27 25l-6-4c-3 4-6.3 6-10 8Z" fill="#946e58"/><path d="M17.8 14.8c4 .6 7.7-1 9.5-4.2l2.6 3-.4 4.5c-.8 5.3-3.6 7.4-7.1 7-3.7-.4-6.1-4.2-5.6-7.8Z" fill="#f7ddbd"/><path d="M22.5 18.2q1.2 1.2 2.5.2" fill="none"/><path d="M19.1 30c2.2-5.1 7.4-9.1 13-7.7 5.6 1.5 7.1 8.4 1.4 12.5l-7.6 4.1Z" fill="#f6cfad"/><path d="M28.5 24.3c.2-3.2 3.8-4.7 6.1-2.6 2.1 1.9 1.5 4.7-.6 5.7-2.6 1.2-5-.2-5.5-3.1Z" fill="#ffe6c7"/><path d="m19.4 30.7 12.6 4.1M15.1 27.1c.7 5.1 4.4 8.7 10.9 9.4l5.1-2.4" fill="none"/>`,
  bottle: `<g transform="rotate(23 24 24)"><path d="M21 10V7a3 3 0 0 1 6 0v3l2 2.8v2.5H19v-2.5Z" fill="#edbe93"/><rect x="14.2" y="14" width="19.5" height="6.3" rx="2.2" fill="#9ebca9"/><path d="M17 20h14l1.6 4v12q0 4-4.1 4h-9q-4 0-4-4V24Z" fill="#fff0d0"/><path d="M16.1 28.7q4.2-2.2 8 0t8.1 0v7.2q0 3.6-3.8 3.6H20q-3.7 0-3.7-3.6Z" stroke="none" fill="#eacb89"/><path d="M26.3 24.5h3.9m-3.9 4.9h3.9m-3.9 4.9h3.9m-12-17.2h11" fill="none"/></g>`,
  poop: `<path d="M13.4 24.1c-3.4-.8-4.2-4.8-.8-7.2 2.7-1.9 6.2-1.2 8.8-3.3 1.6-1.4 1.8-3.7.8-6.6 7 1.6 11.7 6.3 10.2 10.4 4.2.9 6.3 4.6 3.7 8.1 4.5 1.1 6 4.5 5 7.5-1.6 5-8.4 6.7-17 6.6-9.8-.1-17.4-1.5-18.2-7.6-.4-3.9 2.8-6.7 7.5-7.9Z" fill="#d6ad76"/><path d="M15.5 23.2q6.6 1.9 12.8-.8M20.5 16.2q3.3 1 6.1 0" fill="none"/><path d="M16 29.7v.9m13.8-.9v.9m-9 1q1.9 2.3 4.3 0" fill="none" stroke-width="1.9"/><g stroke="none" fill="#df9d83"><ellipse cx="13" cy="32" rx="2.3" ry="1.2"/><ellipse cx="33" cy="32" rx="2.3" ry="1.2"/></g>`,
  pee: `<path d="M24 4C20.7 11.9 9.5 21.1 9.5 29.3a14.5 14.5 0 0 0 29 0C38.5 21.1 27.4 12 24 4Z" fill="#acd0dc"/><path d="M16 23q-3 5.1-1 9.5" fill="none" stroke="#f4f3dd" stroke-width="2.6"/><path d="M20.4 29q.8 1 1.8.2m5.9-.2q.8 1 1.8.2m-6.6 3.1q1.5 1.5 3.2-.1" fill="none"/><path d="m36 10 1.2 2.6L40 14l-2.8 1.2L36 18l-1-2.8-2.7-1.2 2.7-1.4Z" fill="#ede0ae" stroke-width="1"/>`,
  care: `<path d="M6 25h35l-3.7 9a7.6 7.6 0 0 1-7 4.8H17A8.2 8.2 0 0 1 9.4 34Z" fill="#9fc6b5"/><path d="m14 38-1.3 3m19.5-3 1.3 3M8 23V12q0-5.6 4.3-5.6T17 11v1.9" fill="none"/><path d="M23 19c-3.3 0-5 2-4.6 4.2l.4 1.7h14l.8-3.9c.3-1.2 1.2-1.5 2.8-1.9l-2.6-1.5c-.5-2.9-3.8-4.3-6.1-2.8-2.1 1.2-2.2 3.2-1.9 5.5Z" fill="#ebcb74"/><rect x="4.9" y="23.4" width="37.7" height="4.7" rx="2.2" fill="#c9dcd0"/><path d="M16 31c3 2 6 2.4 9.8 2.1" fill="none"/><circle cx="24" cy="9" r="2.4" fill="#d5e9e3"/><circle cx="36.5" cy="10.6" r="1.8" fill="#d5e9e3"/>`,
  sleep: `<path d="M29 7c-8 1.1-13.4 7.5-13.3 15s5.3 14.1 13.3 15.8c-10.1 5-20.3-1.4-21.6-10.6C5.8 17.2 15.6 6 29 7Z" fill="#e9cb83"/><path d="M16.4 26.3q1.5 1.3 3.1.2" fill="none"/><path d="M27.4 30.2c.5-4.8 6.1-5.9 8.3-2.3 3.9-1 6.5 2.5 5 5.1 3 3.1.8 6.1-2.5 6.1h-13c-5.1-.1-5.6-6.5-1-7.3 1-.4 2 .2 3.2-1.6Z" fill="#c8bedf"/><path d="m36 7 .9 3.2 3.1.9-3.1 1.2-.9 3.1-1-3.1-3.1-1.2 3.1-.9Z" fill="#f3da91" stroke-width="1.1"/><path d="m24 19 4-.3-3 4 4-.2" fill="none"/>`,
  health: `<g transform="rotate(8 24 25)"><path d="M17 15v-3q0-4 4-4h6q4 0 4 4v3h-3v-3q0-1.1-1.4-1.1h-5.3q-1.4 0-1.4 1.1v3Z" fill="#9ab5a6"/><rect x="6" y="14" width="36" height="25" rx="5" fill="#e8b2a3"/><path d="M6.5 21q17 4.1 35 0" fill="none"/><rect x="16" y="20" width="16" height="15" rx="5" fill="#f7e7cb"/><path d="M24 23.5v8m-4-4h8" stroke="#9d6659" stroke-width="2.7"/></g>`,
  growth: `<g transform="rotate(35 25 21)"><rect x="19.4" y="3.7" width="11" height="31" rx="2" fill="#ecd490"/><path d="M20 9h5m-5 5h3m-3 5h5m-5 5h3m-3 5h5" fill="none"/></g><path d="M10 28.4c-.2-5.4 4.2-8.6 9.8-8.1 5.4.4 8.5 4.4 8 8.6l-.7 6c5.3-.6 8.1-4 11.1-4.2l1.1 6.4c-4.3 3.1-12.7 5.1-20.8 3.4-4.9-1-7.4-4.1-8.1-7.7Z" fill="#b0c59b"/><ellipse cx="18.8" cy="28.2" rx="8.6" ry="7.1" fill="#d3dfbd"/><ellipse cx="18.8" cy="28.2" rx="3.4" ry="2.8" fill="#a0b88f"/><path d="m30 36 .6 2.8m3.4-4 .8 2.7" fill="none"/>`,
  tin: `<rect x="10" y="9" width="28" height="32" rx="4" fill="#e9d4a3"/><rect x="9" y="6" width="30" height="7" rx="2.5" fill="#9eae9a"/><path d="M11 20h26v13H11Z" fill="#f7ebcf"/><path d="M21 29q-1-6 7-7-1 7-7 7Z" fill="#9bb68e"/>`,
  pack: `<rect x="5" y="9" width="38" height="30" rx="5" fill="#bad1ce"/><path d="M8 14h32m-32 20h32" fill="none"/><path d="M14 20h20q0 10-10 13-10-3-10-13Z" fill="#eee6c9"/><path d="M16 25q5 0 7 7m9-7q-5 0-7 7" fill="none"/>`,
  lotion: `<path d="M21 8h7v7h-7zm-5-3h18v3H16Z" fill="#9bb9a4"/><path d="M16 15h16l3 7v16q0 3-3 3H16q-3 0-3-3V22Z" fill="#e5d6bc"/><rect x="16" y="24" width="16" height="10" rx="3" fill="#c3d3ac"/>`,
  clothes: `<path d="M16 9h16l9 8-4.5 5.5-4.5-3.2V36q0 5-5 5h-6q-5 0-5-5V19.3l-4.5 3.2L7 17Z" fill="#f5ead2"/><path d="M18 9q6 5 12 0l2 3q-8 6-16 0Z" fill="#b8ccb5"/><path d="M20.5 41q3.5-4 7 0" fill="none"/><path d="M24 27l-2.8-2.8c-1.5-1.6.8-3.6 2.3-1.9l.5.6.5-.6c1.5-1.7 3.8.3 2.3 1.9Z" fill="#e2a88c"/>`,
  stroller: `<path d="M22 19V8a12 12 0 0 1 16 11Z" fill="#a6bfa8"/><path d="M12 19h26l-3.2 9.5a5 5 0 0 1-4.7 3.5H18.5a5 5 0 0 1-4.8-3.7Z" fill="#eed9b5"/><path d="M7 11h4l3.5 19m8.5-11 7-7" fill="none"/><circle cx="17" cy="38" r="4.2" fill="#d9c5a0"/><circle cx="32" cy="38" r="4.2" fill="#d9c5a0"/><circle cx="17" cy="38" r="1.3" fill="#505446"/><circle cx="32" cy="38" r="1.3" fill="#505446"/>`,
  bath: `<path d="M7 24h34l-3.2 9.5a7 7 0 0 1-6.6 4.8H16.8a7 7 0 0 1-6.6-4.8Z" fill="#b7d3cc"/><rect x="5.5" y="21.5" width="37" height="4.5" rx="2.2" fill="#dcebe6"/><path d="m14 38.3-1.4 2.7m22.4-2.7 1.4 2.7" fill="none"/><path d="M23 17.5c-.4-3.4 2.2-5.8 5.2-4.8 1.5.5 2.4 1.8 2.6 3.3l2.4 1-2.1 1.6.7 2.9H20.5c-.6-2.1.7-4 2.5-4Z" fill="#eed07c"/><circle cx="15" cy="14" r="2.8" fill="#e3f1ed"/><circle cx="20.5" cy="9.5" r="2" fill="#e3f1ed"/>`,
  toy: `<g transform="rotate(-24 24 24)"><rect x="21.5" y="21" width="5" height="14" rx="2.5" fill="#e5d4b3"/><circle cx="24" cy="14.5" r="8.5" fill="#e7b094"/><path d="M16 14.5h16" fill="none"/><circle cx="24" cy="38" r="4.2" fill="#b2c8a9"/><circle cx="20.5" cy="11.5" r="1.6" fill="#fff4dd" stroke="none"/></g><circle cx="36.5" cy="14" r="2.5" fill="#ebd28e"/><circle cx="11.5" cy="31" r="2.2" fill="#bad1ce"/>`
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function svgURI(svg) {
  // Encode UTF-8 without browser globals or Node's Buffer.
  const bytes = encodeURIComponent(svg).replace(/%([0-9A-F]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16))
  )
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n =
      (bytes.charCodeAt(i) << 16) | ((bytes.charCodeAt(i + 1) || 0) << 8) | (bytes.charCodeAt(i + 2) || 0)
    out +=
      alphabet[n >>> 18] +
      alphabet[(n >>> 12) & 63] +
      (i + 1 < bytes.length ? alphabet[(n >>> 6) & 63] : '=') +
      (i + 2 < bytes.length ? alphabet[n & 63] : '=')
  }
  return 'data:image/svg+xml;base64,' + out
}
const memo = {}
function icon(name, color = '#506c5b') {
  const key = name + color
  if (!memo[key])
    memo[key] = svgURI(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="' +
        color +
        '" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
        (paths[name] || paths.sprout) +
        '"/></svg>'
    )
  return memo[key]
}
function art(name) {
  if (!memo[name])
    memo[name] = svgURI(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none" stroke="#505446" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
        (shapes[name] || shapes.bottle) +
        '</svg>'
    )
  return memo[name]
}
const { labels, tones } = require('./catalog')
const tiles = ['breast', 'bottle', 'poop', 'pee', 'care', 'sleep', 'health', 'growth'].map((type) => ({
  type,
  label: labels[type],
  art: art(type),
  tone: tones[type]
}))
const ui = {}
for (const key of Object.keys(paths)) ui[key] = icon(key)
module.exports = { svgURI, art, icon, tiles, ui }

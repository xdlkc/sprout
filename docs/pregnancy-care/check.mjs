// Checks design artifacts and fixture arithmetic only. No Mini Program runtime is loaded.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
const { pregnancy, care, midnight } = JSON.parse(read('fixtures.json'))
const civilDays = (from, to) => (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000

test('Review package includes one self-contained prototype and six referenced boards', () => {
  const html = read('prototype/index.html')
  assert.match(html, /connect-src 'none'/)
  assert.doesNotMatch(html, /<(script|img|link)\b[^>]*\s(?:src|href)=["'](?!data:)/i)
  assert.doesNotMatch(html, /url\(\s*["']?(?:https?:|\/assets\/)/)
  for (const label of ['完整版 · AI', '双阶段导航', '孕期日历', '出生衔接', '美柚参考']) {
    assert.ok(html.includes(label), label)
  }
  const index = read('README.md')
  const files = readdirSync(new URL('boards/', import.meta.url)).filter(name => name.endsWith('.jpg'))
  assert.equal(files.length, 6)
  for (const file of files) {
    assert.ok(index.includes('(boards/' + file + ')'), file)
    const image = readFileSync(new URL('boards/' + file, import.meta.url))
    assert.equal(image.readUInt16BE(0), 0xffd8)
    assert.equal(image.readUInt16BE(image.length - 2), 0xffd9)
  }
})

test('Every task refers to defined acceptance cases', () => {
  const tasks = read('implementation.md').split('\n').filter(line => /^\| T\d{2} /.test(line))
  const cases = [...read('acceptance.md').matchAll(/^\| ([A-Z]\d{2}) /gm)].map(m => m[1])
  assert.equal(tasks.length, 9)
  const referenced = []
  for (const task of tasks) {
    const range = task.split('|').at(-2).match(/([A-Z])(\d{2})–\1(\d{2})/)
    assert.ok(range, task)
    for (let n = Number(range[2]); n <= Number(range[3]); n++) {
      referenced.push(range[1] + String(n).padStart(2, '0'))
    }
  }
  assert.deepEqual(referenced.sort(), cases.sort())
})

test('C03 / B01 — calendar labels change independently from the appointment and birth date', () => {
  const gestation = due => {
    const daysToDue = civilDays(pregnancy.today, due)
    const elapsed = 280 - daysToDue
    return { weeks: Math.floor(elapsed / 7), days: elapsed % 7, daysToDue }
  }
  assert.deepEqual(gestation(pregnancy.due), pregnancy.expected)
  const { due, ...corrected } = pregnancy.correctDue
  assert.deepEqual(gestation(due), corrected)
  assert.equal(civilDays(pregnancy.birth.day, pregnancy.birth.today), pregnancy.birth.expectedAgeDays)
  assert.equal(civilDays(care.birth, care.today), care.ageDays)
})

test('C04 — sleep minutes are split at local midnight', () => {
  const boundary = Date.parse(midnight.end.slice(0, 10) + 'T00:00:00' + midnight.end.slice(-6))
  assert.deepEqual([
    (boundary - Date.parse(midnight.start)) / 60000,
    (Date.parse(midnight.end) - boundary) / 60000
  ], midnight.expectedMinutes)
})

test('Y03 / Y05 — exclude the unchecked card and all bottles after the comparison cutoff', () => {
  const accepted = care.proposals.filter(p => p.selected)
    .map(p => [p.time, p.kind, p.editedValue ?? p.value])
  const previousMl = care.previousBottlesMl.filter(([time]) => time <= care.comparisonEnd)
    .reduce((sum, [, ml]) => sum + ml, 0)
  const diapers = events => events.filter(([, kind]) => kind === 'diaper').length
  const metrics = added => {
    const all = [...care.events, ...added]
    const sum = (kind, end = '23:59') => all.filter(([t, k]) => t <= end && k === kind)
      .reduce((value, [, , quantity]) => value + quantity, 0)
    return {
      events: all.length, bottleMl: sum('bottleMl'), breastMin: sum('breastMin'),
      diapers: diapers(all), sleepMin: sum('sleepMin'),
      stock: care.diaperStock.remainingBefore - (care.diaperStock.linked ? diapers(added) : 0),
      previousMl, deltaMl: sum('bottleMl', care.comparisonEnd) - previousMl
    }
  }
  assert.equal(accepted.length, 2)
  assert.deepEqual(metrics([]), care.before)
  assert.deepEqual(metrics(accepted), care.after)
})

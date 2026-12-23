import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change } from './runtime.mjs'

function setup(t) {
  const h = runtime(t),
    s = personal(h),
    w = h.util('wellness')
  const family = h.util('family'),
    care = h.util('care'),
    ai = h.util('agent')
  const page = h.show('meals')
  page.setData({ section: '饮食', logisticsTab: 'meals' })
  page.refresh()
  const day = page.data.day
  const field = (field, v) => page.wellField(change(v, { field }))
  const part = (field, v) => page.wellPortionField(change(v, { field }))
  const mockAI = (fn) => {
    family.isAiEnabled = () => true
    ai.imagePayload = async (paths) => paths.map(() => ({ data: 'image-data' }))
    ai.chat = async (req) => {
      const mode = req.babyContext.careScope.wellness
      return {
        message: '草稿',
        proposedActions: [{ type: mode, babyId: req.activeBabyId, fields: await fn(mode, req) }]
      }
    }
    page.refresh()
  }
  return { h, s, w, family, care, ai, page, day, field, part, mockAI }
}
test('open-ended entries, repeated names, whole-meal override and copy are private across restarts', (t) => {
  const { h, s, w, page: p, day, field } = setup(t)
  for (let i = 1; i <= 8; i++) {
    p.wellOpen(tap({ category: 'food' }))
    field('name', '加餐')
    field('total', String(i * 10))
    field('text', 'private note')
    p.wellSave()
    p.wellSave()
  }
  assert.equal(w.personal().length, 8)
  assert.equal(p.data.wellSummary.eaten, '360')
  assert.equal(p.data.wellRows.length, 8)
  assert.equal(s.dayData(s.target(), day).meals.length, 6)
  assert.ok(!JSON.stringify(s.target()).includes('private note'))
  p.wellOpen(tap({ key: p.data.wellRows[0].key }))
  p.wellCopy()
  assert.equal(p.data.well.id, undefined)
  field('total', 0)
  p.wellSave()
  assert.equal(p.data.wellSummary.mealCount, 9)
  const after = h.reboot()
  assert.equal(after.util('wellness').personal().length, 9)
  assert.equal(after.show('meals').data.wellSummary.eaten, '360')
})
test('photo alone is pending, an explicit zero is known, removing a private photo cleans its copy', async (t) => {
  const { h, w, page: p, field } = setup(t)
  await p.wellOpen(tap({ category: 'food', camera: 1 }))
  assert.equal(w.personal().length, 0)
  assert.ok(p.data.wellPhoto)
  p.wellSave()
  const row = w.personal()[0]
  assert.match(row.photo, /^wxfile:\/\/usr\//)
  assert.ok(h.files.has(row.photo))
  assert.equal(p.data.wellSummary.eaten, '—')
  assert.equal(p.data.wellSummary.missing, 1)
  p.wellOpen(tap({ key: row.id }))
  await p.wellLook()
  assert.deepEqual(h.calls.previews[0], [row.photo])
  field('total', '0')
  p.wellSave()
  assert.equal(p.data.wellSummary.eaten, '0')
  assert.equal(p.data.wellSummary.missing, 0)
  p.wellOpen(tap({ key: row.id }))
  wx.showModal = (o) => o.success({ confirm: true })
  p.wellDelete()
  assert.equal(w.personal().length, 0)
  assert.ok(!h.files.has(row.photo))
})
test('shared meals have a private supplement, no implicit portion and no double counting', (t) => {
  const { s, w, page: p, day, field } = setup(t)
  s.updateDay(day, (d) => {
    d.meals[0].foods = ['米饭']
    d.water = 900
  })
  p.refresh()
  assert.equal(p.data.wellSummary.water, 900)
  assert.equal(p.data.wellSummary.mealCount, 1)
  assert.equal(p.data.wellSummary.eaten, '—')
  const meal = s.dayData(s.target(), day).meals[0]
  p.wellOpen(tap({ key: day + '/0' }))
  p.wellPortion(tap({ index: 0 }))
  p.wellPortionField(tap({ ratio: 0.5 }))
  p.wellApply(tap({}))
  assert.equal(p.data.wellPreview.energy, '98')
  field('total', '150')
  p.wellSave()
  assert.equal(p.data.wellSummary.eaten, '150')
  assert.equal(p.data.wellSummary.mealCount, 1)
  assert.deepEqual(s.dayData(s.target(), day).meals[0], meal)
  p.wellOpen(tap({ key: w.personal()[0].id }))
  field('total', '')
  p.wellSave()
  assert.equal(p.data.wellSummary.eaten, '98')
  w.remove({ ...w.personal()[0], key: p._wellKey })
  p.refresh()
  assert.equal(p.data.wellSummary.mealCount, 1)
  assert.equal(p.data.wellSummary.eaten, '—')
  p.wellOpen(tap({ key: day + '/0' }))
  field('total', '90')
  p.wellSave()
  s.updateDay(day, (d) => {
    d.meals[0].foods = []
  })
  p.refresh()
  p.wellOpen(tap({ key: w.personal()[0].id }))
  field('total', '80')
  p.wellSave()
  assert.equal(p.data.wellSummary.eaten, '80')
})
test('reference data, grams vs ml, fixed portions, recently used custom items, unknown nutrients', (t) => {
  const { w, page: p, part, field } = setup(t)
  assert.ok(w.foods.size >= 2000)
  assert.equal(w.foods.get('米饭')[1], '168930')
  assert.equal(w.kcal(w.food('米饭', 100, { unit: 'ml' })), null)
  p.wellOpen(tap({ category: 'food' }))
  p.wellFind()
  p.wellSearchInput(change('米饭'))
  p.wellPortion(tap({ find: 1, index: 0 }))
  assert.equal(p.data.portionEnergy, '195')
  part('fixed', '170')
  assert.equal(p.data.portionEnergy, '170')
  p.wellPortionField(tap({ ratio: 0.5 }))
  assert.equal(p.data.portionEnergy, '98')
  p.wellApply(tap({}))
  p.wellFind()
  p.wellSearchInput(change('自制豆奶'))
  p.wellPortion(tap({ custom: 1 }))
  p.wellPortionField(tap({ field: 'unit', value: 'ml' }))
  part('rate', '46')
  part('amount', '250')
  p.wellApply(tap({}))
  assert.equal(p.data.wellPreview.energy, '213')
  field('total', '205')
  p.wellSave()
  assert.equal(p.data.wellSummary.eaten, '205')
  assert.equal(p.data.wellSummary.nutrients[0].value, '1.79 g')
  assert.equal(p.data.wellSummary.nutrients[3].value, '—')
  p.wellOpen(tap({ category: 'food' }))
  p.wellFind()
  p.wellSearchInput(change('自制'))
  assert.equal(p.data.wellSearch.results[0].recent, true)
  p.wellPortion(tap({ find: 1, index: 0 }))
  assert.equal(p.data.portionEnergy, '115')
})
test('AI only sees an explicit photo/text, waits for review, allows half portions and manual calories', async (t) => {
  const { page: p, field, w, mockAI } = setup(t)
  mockAI((mode, req) => {
    assert.equal(mode, 'food')
    assert.equal(req.images.length, 1)
    assert.equal(req.babyContext.careScope.history, false)
    assert.ok(!JSON.stringify(req).includes('private note'))
    return {
      items: [
        { name: '米饭', amount: 150, unit: '克', rate: 200 },
        { name: '手作糕点', amount: 40, unit: '克', rate: 200 }
      ]
    }
  })
  await p.wellOpen(tap({ category: 'food', camera: 1 }))
  field('text', 'private note')
  await p.wellRecognize(tap({}))
  assert.equal(p.data.wellPreview.energy, '275', p.data.wellInfo)
  p.wellFraction(tap({ ratio: 0.5 }))
  assert.equal(p.data.wellPreview.energy, '138')
  field('total', '160')
  await p.wellRecognize(tap({}))
  assert.equal(p.data.well.items.length, 2)
  assert.equal(w.personal().length, 0)
  p.wellSave()
  assert.equal(p.data.wellSummary.eaten, '160')
})
test('packaging requires actual consumption and keeps the label rate when correcting a product name', async (t) => {
  const { page: p, part, w, mockAI } = setup(t)
  mockAI((mode) => {
    assert.equal(mode, 'label')
    return { items: [{ name: '包装食品', amount: 1000, unit: 'ml', rate: 58 }] }
  })
  await p.wellOpen(tap({ category: 'food', camera: 1 }))
  await p.wellRecognize(tap({ mode: 'label' }))
  assert.equal(p.data.portion.amount, '')
  assert.equal(p.data.portionEnergy, '—')
  part('name', '豆浆')
  part('amount', '200')
  p.wellApply(tap({}))
  assert.equal(p.data.wellPreview.energy, '116')
  assert.equal(w.personal().length, 0)
  p.wellSave()
  assert.equal(p.data.wellSummary.eaten, '116')
})

test('workout screenshot, voice editing and manual MET fallback never offset meal calories or count steps twice', async (t) => {
  const { h, page: p, ai, field, w, mockAI } = setup(t)
  mockAI((mode, req) => {
    assert.equal(mode, 'sport')
    assert.equal(req.message, '推车步行半小时')
    return { name: '推车步行', minutes: 30, total: 95, time: '12:00' }
  })
  ai.transcribeAudio = async () => '推车步行半小时'
  await p.wellOpen(tap({ category: 'sport', camera: 1 }))
  p.wellSpeak()
  assert.equal(h.recorder.running, true)
  p.wellSpeak()
  await Promise.resolve()
  assert.equal(p.data.wellVoice, '推车步行半小时')
  assert.equal(p.data.well.name, '')
  await p.wellRecognize(tap({}))
  assert.equal(p.data.well.time, '12:00', p.data.wellInfo)
  field('kg', '60')
  assert.equal(p.data.wellPreview.energy, '95')
  field('total', '')
  assert.equal(p.data.wellPreview.energy, '84')
  assert.equal(w.personal().length, 0)
  p.wellSave()
  p.wellOpen(tap({ category: 'sport' }))
  field('name', '瑜伽')
  field('minutes', '15')
  p.wellSave()
  p.wellOpen(tap({ category: 'steps' }))
  field('steps', '4800')
  p.wellSave()
  assert.equal(p.data.wellSummary.minutes, 45)
  assert.equal(p.data.wellSummary.burnMissing, 1)
  assert.equal(p.data.wellSummary.burned, '84')
  assert.equal(p.data.wellSummary.eaten, '—')
  assert.equal(p.data.wellSummary.steps, '4800')
})
test('WeRun reading needs confirmation and a second save replaces the step total', async (t) => {
  const { h, family, day, page: p, field, w } = setup(t)
  p.wellOpen(tap({ category: 'steps' }))
  await p.wellWeRun()
  assert.match(p.data.wellInfo, /手填/)
  family.wechatSubject = () => 'subject'
  wx.login = ({ success }) => success({ code: 'fresh' })
  wx.getWeRunData = ({ success }) => success({ iv: 'iv', encryptedData: 'data' })
  h.util('cloud').call = async (action, data, who) => {
    assert.equal(who, 'subject')
    assert.equal(action, 'readWeRun')
    assert.deepEqual(data, {
      familyCode: family.code(),
      day,
      provider_code: 'fresh',
      iv: 'iv',
      encryptedData: 'data'
    })
    return { steps: 1200 }
  }
  await p.wellWeRun()
  assert.equal(p.data.well.steps, 1200, p.data.wellInfo)
  assert.equal(w.personal().length, 0)
  p.wellSave()
  assert.equal(w.personal()[0].fromWechat, true)
  p.wellOpen(tap({ category: 'steps' }))
  field('steps', '1300')
  p.wellSave()
  assert.equal(w.personal().length, 1)
  assert.equal(w.personal()[0].fromWechat, false)
  assert.equal(p.data.wellSummary.steps, '1300')
  assert.throws(() => w.save({ ...w.blank('steps', day), steps: 77 }), /已有/)
})
test('7 and 30 day averages exclude unknown or partial days, retain explicit zero and link to date', (t) => {
  const { h, w, page: p, day } = setup(t)
  const { shift } = h.util('date')
  const add = (n, total, items = []) => w.save({ ...w.blank('food', shift(day, -n)), items, total })
  add(0, 200)
  add(1, 0)
  add(2, null, [w.food('米饭', 100), w.food('自制饭')])
  add(7, 160)
  p.wellTab(tap({ tab: '趋势' }))
  assert.equal(p.data.wellTrend.average, 100)
  assert.equal(p.data.wellTrend.count, 2)
  assert.equal(p.data.wellTrend.days[4].partial, 1)
  p.wellChart(tap({ span: '30' }))
  assert.equal(p.data.wellTrend.days.length, 30)
  assert.equal(p.data.wellTrend.average, 120)
  p.wellChart(tap({ metric: 'steps' }))
  assert.equal(p.data.wellTrend.average, '—')
  p.wellJump(tap({ day: shift(day, -2) }))
  assert.equal(p.data.healthTab, '全部')
  assert.equal(p.data.wellSummary.eaten, '130')
  assert.equal(p.data.wellSummary.missing, 1)
})
test('stale replies never overwrite edits or cross member boundaries, including selected photos', async (t) => {
  const { page: p, field, w, family, mockAI } = setup(t)
  let finish
  mockAI(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ items: [{ name: '米饭', unit: '克', amount: 150 }] })
      })
  )
  p.wellOpen(tap({ category: 'food' }))
  p.wellText(change('米饭'))
  let pending = p.wellRecognize(tap({}))
  field('total', '90')
  finish()
  await pending
  assert.equal(p.data.well.total, '90')
  assert.equal(p.data.well.items.length, 0)
  assert.match(p.data.wellInfo, /草稿已更新/)
  p.wellSave()
  const old = w.personal()[0]
  p.wellOpen(tap({ key: old.id }))
  const draft = p.data.well
  p.wellText(change('米饭'))
  pending = p.wellRecognize(tap({}))
  family.addLocalMember({ role: '爸爸' })
  p.refresh()
  finish()
  await pending
  assert.equal(w.personal().length, 0)
  assert.equal(p.data.wellVoice, '')
  assert.equal(p.data.wellSummary.eaten, '—')
  assert.equal(p.data.sheet, '')
  assert.throws(() => w.save(draft), /本人档案/)
  assert.throws(() => w.remove(draft), /本人档案/)
})
test('pregnancy opt-in, revocation and profile switching protect the private diary', async (t) => {
  const { care, page: p, field, family, w, mockAI } = setup(t)
  const baby = care.current().id
  const preg = care.create({ due: '2026-10-22', nickname: '孕期' })
  mockAI((mode, req) => {
    assert.equal(req.activeBabyId, preg)
    assert.equal(req.babyContext.careScope.personal, true)
    return { items: [{ name: '米饭', unit: '克', amount: 100 }] }
  })
  await p.wellOpen(tap({ category: 'food', camera: 1 }))
  await p.wellRecognize(tap({}))
  assert.match(p.data.wellInfo, /偏好/)
  family.changeCare({ prefs: { personal: true } })
  await p.wellRecognize(tap({}))
  assert.equal(p.data.wellPreview.energy, '130', p.data.wellInfo)
  p.wellSave()
  assert.equal(w.personal().length, 1)
  p.wellOpen(tap({ key: w.personal()[0].id }))
  field('total', '10')
  care.select(baby)
  p.refresh()
  assert.equal(p.data.wellPhoto, '')
  assert.equal(w.personal().length, 0)
  care.select(preg)
  assert.equal(w.personal()[0].total, null)
  family.addLocalMember({ role: '陪诊人' })
  care.select(preg)
  p.refresh()
  assert.equal(p.data.canWell, false)
  assert.equal(w.personal().length, 0)
  assert.throws(() => w.save({ ...w.blank('food', p.data.day), total: 50 }), /本人档案/)
})
test('invalid entries, stale saves and unowned photo links are rejected', (t) => {
  const { day, w } = setup(t)
  const d = w.blank('food', day)
  for (const total of ['', -1, Infinity, 1e10, '12.123', '2e3', false])
    assert.throws(() => w.save({ ...d, total }))
  assert.throws(() => w.save({ ...d, total: 10, time: '24:00' }))
  assert.throws(() => w.save({ ...d, photo: 'cloud://private/other.jpg' }))
  assert.throws(() => w.save({ ...d, items: [w.food('米饭', -10)] }))
  assert.throws(() => w.save({ ...w.blank('sport', day), minutes: 45 }))
  assert.throws(() => w.save({ ...w.blank('steps', day), steps: 12.5 }))
  w.save({ ...d, total: 30 })
  const old = { ...d, ...w.personal()[0] }
  w.save({ ...old, total: 100 })
  assert.throws(() => w.save(old), /记录已更新/)
  assert.throws(() => w.remove(old), /记录已更新/)
})

test('the calendar links to diary days and keeps private content out of the shared meal entry', (t) => {
  const { h, s, w, care, day } = setup(t)
  const calendar = h.util('care-calendar')
  const list = () => calendar.index(s.target(), care.rows())[day]
  w.save({ ...w.blank('food', day), name: 'private dish', total: 280, text: 'private details' })
  w.save({ ...w.blank('sport', day), name: 'private sport', minutes: 20 })
  assert.deepEqual(
    list().map((r) => r.title),
    ['饮食', '运动']
  )
  assert.ok(!JSON.stringify(list()).includes('private'))
  assert.ok(list().every((r) => r.kind === 'food' && r.day === day))
  s.updateDay(day, (d) => {
    d.meals[0].foods = ['米饭']
  })
  w.save({ ...w.blank('food', day), legacy: day + '/0', total: 200 })
  assert.equal(list().length, 3)
})
test('a delayed media picker cannot attach a photo to a different profile', async (t) => {
  const { care, page: p } = setup(t)
  let select
  wx.chooseMedia = (o) => {
    select = () => o.success({ tempFiles: [{ tempFilePath: 'wxfile://tmp/old.jpg' }] })
  }
  const pending = p.wellOpen(tap({ category: 'food', camera: 1 }))
  await Promise.resolve()
  await Promise.resolve()
  care.create({ due: '2026-11-01' })
  p.refresh()
  p.wellOpen(tap({ category: 'food' }))
  select()
  await pending
  assert.equal(p.data.wellPhoto, '')
  assert.equal(p.data.well.photo, '')
})

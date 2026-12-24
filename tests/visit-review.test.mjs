import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, tap, change } from './runtime.mjs'
import { renderer } from './templates.mjs'

const day = '2026-12-23'
const local = 'wxfile://usr/anxinya-fixture.jpg'
const remote = 'cloud://private/anxinya/ABCD2345/anxinya-other.jpg'
function setup(t) {
  const h = runtime(t, { now: new Date(2026, 11, 24, 14).getTime() })
  const care = h.util('care'), family = h.util('family'), agent = h.util('agent')
  const api = h.util('visits'), reports = h.util('visit-review'), cloud = h.util('cloud')
  const id = care.create({ nickname: '小满', due: '2027-06-11' })
  family.changeCare({ prefs: { personal: true } })
  const reads = [], requests = []
  const fs = wx.getFileSystemManager()
  wx.getFileSystemManager = () => ({
    ...fs, readFileSync(file) {
      reads.push(file)
      if (file === local) return '/9j/AA=='
      if (file === 'wxfile://usr/private-temp.png') return 'iVBORw=='
      throw Error('missing')
    }
  })
  cloud.readOriginal = async (key, path) => {
    assert.equal(path,remote)
    assert.equal(key,first)
    return 'wxfile://usr/private-temp.png'
  }
  agent.startChat = data => {
    requests.push(data)
    return { abort() {}, promise: Promise.resolve({
      message: '请核对', proposedActions: [{ type: 'question', fields: { text: '不应出现的卡片' } }]
    }) }
  }
  const save = (fields) => api.save({ day, time:'10:00', archived:true, ...fields })
  const first = save({ day:'2026-11-15', checkId:'early', text:'早孕记录', photo:remote })
  const second = save({ checkId:'nt', text:'私人结果', photo:local, questions:'私人问题', place:'私人地点' })
  save({ day:'2026-12-24', text:'其他检查' })
  save({ day:'2026-12-25', archived:false, text:'预约备注' })
  save({ day:'2026-12-21' })
  const ui = renderer(h)
  const find = f => ui.find(h.current(), f)
  return { h, care, family, agent, reports, cloud, id, first, second, reads, requests, save, find }
}

test('archived detail opens a review without disclosing the original until send; source and follow-up stay linked', async t => {
  const { h, second, find, reads, requests, care, agent } = setup(t)
  const detail = h.show('trends')
  detail.careForm(tap({ id:second, kind:'visit' }))
  find(n => n.text === '让芽芽帮我看 ›').fire()
  const p = h.current()
  assert.equal(p.data.sheet, 'reports')
  assert.equal(p.data.review.options.length, 3)
  assert.equal(p.data.review.options[0].id,second)
  assert.equal(p.data.review.count,1)
  assert.equal(reads.length + requests.length,0)
  assert.doesNotMatch(JSON.stringify(p.data.review), /私人结果|fixture.jpg/)
  const before = care.rows()
  await p.confirmReview(tap({}))
  assert.deepEqual(reads,[local])
  assert.equal(requests[0].images[0].dataUrl,'data:image/jpeg;base64,/9j/AA==')
  assert.match(requests[0].message,/私人结果/)
  assert.doesNotMatch(JSON.stringify(requests[0]), /私人问题|私人地点|其他检查|早孕记录|fixture.jpg|云存储/)
  assert.equal(requests[0].babyContext.careScope.history,false)
  assert.equal(requests[0].babyContext.tasks,undefined)
  assert.equal(p.data.messages[1].actions.length,0)
  assert.deepEqual(care.rows(),before)
  const book = h.util('agent-sessions').read(agent.journalTarget())
  assert.doesNotMatch(JSON.stringify(book), /私人结果|base64|fixture.jpg|cloud:\/\//)
  assert.equal(book.threads[0].messages[0].sources[0].id,second)
  find(n => n.props.class === 'visit-ref' && n.dataset.message === 1).fire()
  assert.equal(p.data.source.text,'私人结果')
  await p.previewVisit()
  assert.deepEqual(h.calls.previews,[[local]])
  p.closeSheet()
  find(n => n.text === '继续问 ›').fire()
  assert.equal(p.data.review.options[0].id, second)
})

test('date, previous visit and two-scan comparison use chronological evidence and private cloud originals', async t => {
  const { h, first, second, requests, reads } = setup(t)
  const p = h.show('agent')
  p.editDraft(change('帮我查 12月23日 产检报告'))
  p.send()
  assert.equal(p.data.review.options[0].id,second)
  p.closeSheet()
  assert.equal(requests.length,0)
  assert.ok(p.data.draft)
  p.editDraft(change('上次医生说什么时候复查？'))
  p.send()
  assert.equal(p.data.review.options[0].day,'2026-12-24')
  p.closeSheet()
  p.editDraft(change('对比最近两次B超报告有什么变化'))
  p.send()
  assert.equal(p.data.review.count,2)
  assert.deepEqual(reads,[])
  await p.confirmReview(tap({}))
  assert.deepEqual(p.data.messages[0].sources.map(s => s.id),[first,second])
  assert.equal(p.data.draft,'')
  assert.match(requests[0].message,/早孕记录.*"附图":1.*私人结果.*"附图":2/)
  assert.doesNotMatch(requests[0].message,/其他检查|预约备注/)
  assert.deepEqual(requests[0].images.map(i => i.dataUrl),['data:image/png;base64,iVBORw==','data:image/jpeg;base64,/9j/AA=='])
})

test('ambiguous dates, missing matches and opt-out never upload images on their own', async t => {
  const { h, save, reads, requests } = setup(t)
  save({ time:'11:30', text:'另一条记录' })
  const p = h.show('agent')
  for (const question of ['查2026-12-23的产检报告','查10月01日的产检结果','帮我查 12 月 11 日的产检报告']) {
    p.editDraft(change(question)); p.send()
    assert.equal(p.data.review.count,0)
    assert.ok(p.data.review.hint)
    p.closeSheet()
  }
  p.editDraft(change('帮我看11月15号的产检报告')); p.send()
  p.attachOriginals(change(false))
  await p.confirmReview(tap({}))
  assert.deepEqual(reads,[])
  assert.match(requests[0].message,/早孕记录/)
  assert.deepEqual(requests[0].images,[])
  p.editDraft(change('最近两次产检报告')); p.send()
  await p.confirmReview(tap({skip:true}))
  assert.equal(requests[1].message,'最近两次产检报告')
  assert.equal(requests[1].babyContext.careScope.history,true)
  await p.submit('产检前还要准备什么？',[])
  assert.equal(requests.length,3)
})

test('revoked, viewer, changed profile and stale data fail closed, including during cloud fetch',async t => {
  const { h, family, reports, care, agent, cloud, requests, first, save } = setup(t)
  const target = agent.journalTarget(), p = h.show('agent')
  const refs = reports.choices(target,'11月15号').options.slice(0,1)
  family.changeCare({ prefs: { personal:false } })
  assert.throws(() => reports.resolve(target, refs))
  family.changeCare({ prefs: { personal:true } })
  h.util('store').viewMode('viewer')
  assert.throws(() => reports.resolve(target, refs))
  p.refreshTarget()
  assert.equal(p.data.canReview,false)
  h.util('store').viewMode('caregiver')
  p.refreshTarget()
  p.editDraft(change('查11月15号的产检报告')); p.send()
  cloud.readOriginal = async () => {
    const row = care.rows('visit').find(r => r.id === first)
    save({ ...row, text:'修改后' })
    return local
  }
  await p.confirmReview(tap({}))
  assert.equal(requests.length,0)
  assert.equal(p.data.messages[1].state,'failed')
  await p.retry(tap({message:1}))
  assert.equal(requests.length,0)
  const fresh = reports.choices(target,'').options
  care.create({ nickname:'另一份档案', due:'2027-05-20' })
  assert.throws(() => reports.resolve(target, fresh))
  p.refreshTarget()
  assert.equal(p.data.messages.length,0)
})


test('manual selection respects the three-visit limit and associates pictures only with their own date', async t => {
  const { h, requests, save } = setup(t)
  save({ time:'11:55', text:'', photo:local })
  const p = h.show('agent')
  p.editDraft(change('查11月15日产检单'))
  p.send()
  const toggle = i => p.chooseVisit(tap({ index:i }))
  const index = day => p.data.review.options.findIndex(row => row.day === day)
  p.attachOriginals(change(false))
  toggle(index('2026-12-23'))
  assert.equal(p.data.review.count,1)
  p.attachOriginals(change(true))
  toggle(index('2026-12-23'))
  assert.equal(p.data.review.requiresPhoto,true)
  toggle(index('2026-12-24'))
  toggle(3)
  assert.equal(p.data.review.count,3)
  assert.match(h.calls.toast.at(-1),/最多/)
  await p.confirmReview(tap({}))
  assert.equal(requests[0].images.length,2)
  assert.match(requests[0].message,/11-15.*"附图":1.*12-23.*"附图":2.*12-24.*"附图":"无"/)
})

test('an unavailable photo fails the whole turn, text-only follow-ups keep images off, deleted sources cannot be reopened', async t => {
  const { h, requests, save, care, first, cloud } = setup(t)
  cloud.readOriginal = async () => { throw Error('expired') }
  const p = h.show('agent')
  p.editDraft(change('查11月15日的产检报告'))
  p.send()
  await p.confirmReview(tap({}))
  assert.equal(requests.length,0)
  assert.match(p.data.messages[1].error,/原图读取失败/)
  assert.equal(p.data.messages[1].needsPhotos,false)
  p.editDraft(change('查11月15日的产检报告'))
  p.send()
  p.attachOriginals(change(false))
  await p.confirmReview(tap({}))
  assert.equal(requests.length,1)
  p.followVisit(tap({message:3}))
  assert.equal(p.data.review.photos,false)
  p.closeSheet()
  save({...care.rows('visit').find(r => r.id === first),deleted:true})
  p.showVisit(tap({message:3,index:0}))
  assert.equal(p.data.source,null)
  assert.match(h.calls.toast.at(-1),/变更/)
})

test('shared appointment permissions do not expose the report and switching off history prevents local copies',async t=>{
  const { h, family, agent, reports, requests, care } = setup(t)
  const target = agent.journalTarget()
  const own = reports.choices(target,'').options
  family.changeCare({ prefs: { history:false, scope:'no-history' } })
  const p = h.show('agent')
  p.openReports()
  await p.confirmReview(tap({}))
  assert.equal(requests.length,1)
  assert.equal(h.util('agent-sessions').read(agent.journalTarget()).threads.length,0)
  family.addLocalMember({role:'陪诊人'})
  p.refreshTarget()
  assert.equal(care.current().owner,false)
  assert.equal(p.data.canReview,false)
  assert.throws(()=>reports.resolve(target,own))
  assert.throws(()=>reports.choices(agent.journalTarget(),''))
  assert.equal(p.data.messages.length,0)
})

test('a direct report question needs opt-in. Cleartext gateways show a warning before any report is read', t => {
  const { h, family, requests, reads, cloud, find } = setup(t)
  family.changeCare({ prefs: { personal:false } })
  const p = h.show('agent')
  p.editDraft(change('帮我看看上次产检报告'))
  p.send()
  assert.match(h.calls.modals.at(-1),/本人资料/)
  assert.equal(p.data.review,null)
  assert.equal(requests.length + reads.length,0)
  family.changeCare({ prefs: { personal:true } })
  cloud.configure({baseUrl:'http://example.invalid'})
  p.refreshTarget()
  p.openReports()
  assert.equal(p.data.review.cleartext,true)
  find(n => n.text.includes('当前连接未加密'))
  p.closeSheet()
  assert.equal(requests.length + reads.length,0)
})

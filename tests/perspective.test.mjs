import test from 'node:test'
import assert from 'node:assert/strict'
import { runtime, personal, tap, change, choice } from './runtime.mjs'
import { renderer } from './templates.mjs'
import { service, connectPg, testCloudConfig } from './cloud-runtime.mjs'

test('elder roles default to viewer perspective while staying decoupled from font size across sync', async (t) => {
  const api = service()
  const h = runtime(t)
  const s = personal(h, '小芽')
  const f = h.util('family')
  const ws = h.util('workspace')

  assert.deepEqual(ws.viewModes, ['caregiver', 'viewer'])
  assert.equal(f.info().member.prefs.viewMode, 'caregiver')
  assert.equal(s.load().viewMode, 'caregiver')

  // Switching to an elder role via memberProfile defaults viewMode='viewer' & large=true
  const elderProfile = ws.memberProfile({ role: '爷爷' })
  assert.equal(elderProfile.prefs.large, true)
  assert.equal(elderProfile.prefs.viewMode, 'viewer')

  // Explicit viewMode & large remain independently editable
  const elderCaregiver = ws.memberProfile({ role: '奶奶', prefs: { viewMode: 'caregiver', large: true } })
  assert.equal(elderCaregiver.prefs.viewMode, 'caregiver')
  assert.equal(elderCaregiver.prefs.large, true)

  const dadViewer = ws.memberProfile({ role: '爸爸', prefs: { viewMode: 'viewer', large: false } })
  assert.equal(dadViewer.prefs.viewMode, 'viewer')
  assert.equal(dadViewer.prefs.large, false)

  // Backward-compatible legacy snapshot without viewMode normalizes via family.load()/info()
  const mine = h.show('mine')
  const view = renderer(h)
  view.find(mine, (n) => n.props.class?.includes('view-mode-card') && n.dataset.mode === 'viewer').fire()
  assert.equal(mine.data.isViewer, true)
  assert.equal(mine.data.viewMode, 'viewer')
  assert.equal(mine.data.large, false)

  // Cloud sync preserves viewMode across reboot
  connectPg(h, api.client('dad-viewer'))
  assert.equal(await f.sync(), true)
  const rebooted = h.reboot()
  assert.equal(rebooted.util('family').info().member.prefs.viewMode, 'viewer')
  assert.equal(rebooted.util('family').info().member.prefs.large, false)
})

test('custom-tab-bar dynamically switches between 5 caregiver slots and 3 viewer slots without FAB', (t) => {
  const h = runtime(t)
  personal(h, '小芽')
  const view = renderer(h)

  const home = h.show('home')
  assert.deepEqual(
    home.getTabBar().data.tabs.map((item) => [item.page, item.label]),
    [
      ['home', '日常'],
      ['trends', '趋势'],
      ['quick', '快速添加'],
      ['logistics', '后勤'],
      ['mine', '我的']
    ]
  )
  assert.equal(home.getTabBar().data.selected, 0)

  // Toggle to viewer perspective from Mine
  const mine = h.show('mine')
  assert.equal(mine.getTabBar().data.selected, 4)
  view.find(mine, (n) => n.props.class?.includes('view-mode-card') && n.dataset.mode === 'viewer').fire()

  const viewerBar = mine.getTabBar()
  assert.equal(viewerBar.data.viewMode, 'viewer')
  assert.deepEqual(
    viewerBar.data.tabs.map((item) => [item.page, item.label]),
    [
      ['home', '近况'],
      ['moments', '相册'],
      ['mine', '我的']
    ]
  )
  assert.equal(viewerBar.data.selected, 2)

  // Navigate to native 相册 tab and 近况 tab
  viewerBar.tap(tap({ page: 'moments' }))
  const album = h.current()
  assert.equal(album.route, 'pages/moments/index')
  assert.equal(album.getTabBar().data.selected, 1)

  album.getTabBar().tap(tap({ page: 'home' }))
  assert.equal(h.current().route, 'pages/home/index')
  assert.equal(h.current().getTabBar().data.selected, 0)

  // Switch back to caregiver perspective
  h.show('mine')
  view.find(mine, (n) => n.props.class?.includes('view-mode-card') && n.dataset.mode === 'caregiver').fire()
  assert.equal(mine.getTabBar().data.tabs.length, 5)
  assert.equal(mine.getTabBar().data.selected, 4)

  // Streamlined Mine hides caregiver-only groups when in viewer mode
  view.find(mine, (n) => n.props.class?.includes('view-mode-card') && n.dataset.mode === 'viewer').fire()
  const renderedMine = view.render(mine)
  assert.equal(renderedMine.some((n) => n.props.id === 'mine-volume-group'), false)
  assert.equal(renderedMine.some((n) => n.props.id === 'mine-filter-group'), false)
  assert.equal(renderedMine.some((n) => n.props.id === 'mine-haptic-switch'), false)
  assert.equal(renderedMine.some((n) => n.props.id === 'mine-size-group'), true)
})

test('viewer Home renders live status, 6-photo album card, growth/vaccine card, read-only timeline, and hides stool privacy photos', (t) => {
  const h = runtime(t)
  const s = personal(h, '乐乐')
  const f = h.util('family')
  const date = h.util('date')
  const today = date.dateKey()
  const view = renderer(h)

  // Seed bottle, poop (with private photo), growth, and 2 moments (7 photos total)
  s.saveRecord({ type: 'bottle', day: today, time: '14:30', milk: '配方奶', ml: 150, flags: [] })
  s.saveRecord({
    type: 'poop',
    day: today,
    time: '15:00',
    color: '黄金色',
    texture: ['软糊'],
    amount: '适中',
    photo: '/assets/sample-stool.webp',
    private: true
  })
  s.saveRecord({ type: 'growth', day: today, time: '10:00', weight: 5.4, length: 58 })
  s.saveRecord({
    type: 'moment',
    day: today,
    time: '11:00',
    text: '晒太阳笑啦',
    photos: ['/assets/pic-1.jpg', '/assets/pic-2.jpg', '/assets/pic-3.jpg'],
    tags: ['日常萌照']
  })
  s.saveRecord({
    type: 'moment',
    day: today,
    time: '12:00',
    text: '午后小憩',
    photos: ['/assets/pic-4.jpg', '/assets/pic-5.jpg', '/assets/pic-6.jpg', '/assets/pic-7.jpg']
  })

  // Switch to viewer mode
  s.viewMode('viewer')
  const home = h.show('home')
  assert.equal(home.data.isViewer, true)

  const rendered = view.render(home)
  assert.match(view.find(home, (n) => n.props.class === 'hero-title').text, /乐乐的近况/)
  assert.ok(rendered.some((n) => n.props.class?.includes('viewer-status-card')))
  assert.ok(rendered.some((n) => n.props.class?.includes('viewer-album-card')))
  assert.ok(rendered.some((n) => n.props.class?.includes('viewer-growth-card')))
  // Caregiver-only sections are absent
  assert.equal(rendered.some((n) => n.props.class === 'tiles'), false)
  assert.equal(rendered.some((n) => n.props.id === 'home-forecast-card'), false)

  // 6 thumbnails in album card + full-album preview
  assert.equal(home.data.viewerSummary.album.thumbs.length, 6)
  assert.equal(home.data.viewerSummary.album.photoCount, 7)
  let previewed
  wx.previewImage = (o) => { previewed = o }
  view.find(home, (n) => n.props.class === 'viewer-album-thumb' && n.dataset.index === 0).fire()
  assert.equal(previewed.urls.length, 7)

  // Read-only timeline hides edit/delete icons AND hides private stool photo
  const timeline = view.find(home, (n) => n.props.id === 'home-timeline').component
  assert.equal(timeline.data.readonly, true)
  const timelineNodes = view.render(timeline)
  assert.equal(timelineNodes.some((n) => n.dataset.action === 'edit' && n.props.class === 'icon-btn'), false)
  assert.equal(timelineNodes.some((n) => n.dataset.action === 'delete'), false)
  assert.equal(timelineNodes.some((n) => n.props.class === 'thumb'), false)

  // Attempting to emit recordAction in viewer mode is guarded
  home.recordAction({ detail: { action: 'delete', id: s.baby().records[0].id } })
  assert.equal(home.data.sheet, '')

  // Stat sheet is also read-only without add button
  home.statTap(tap({ index: 0 }))
  assert.equal(home.data.sheet, 'stat')
  assert.equal(view.render(home).some((n) => n.tag === 'button' && n.text === '＋ 添加记录'), false)
  home.closeSheet()

  // Live timer updates live status headline
  s.timer('sleep', 'start', { day: today })
  home.refresh()
  assert.equal(home.data.viewerSummary.status.live, true)
  assert.equal(home.data.viewerSummary.status.headline, '宝宝正在睡觉')
  assert.equal(f.info().member.prefs.viewMode, 'viewer')
})

test('viewer Home daily voice brief synthesizes TTS, reuses cache, handles stop/day-change, and fails gracefully offline', async (t) => {
  const written = new Map()
  const audioInstances = []
  let ttsCalls = 0

  const h = runtime(t, {
    setupWx(wx) {
      wx.getFileSystemManager = () => ({
        accessSync(p) {
          if (!written.has(p)) throw Error('ENOENT')
        },
        writeFile(opts) {
          written.set(opts.filePath, opts.data)
          opts.success?.({})
        },
        unlinkSync(p) {
          written.delete(p)
        }
      })
      wx.createInnerAudioContext = () => {
        const ctx = {
          src: '',
          playing: false,
          destroyed: false,
          onCanplay(fn) { this._canplay = fn },
          onPlay(fn) { this._play = fn },
          onEnded(fn) { this._ended = fn },
          onStop(fn) { this._stop = fn },
          onError(fn) { this._error = fn },
          offCanplay() {}, offPlay() {}, offEnded() {}, offStop() {}, offError() {},
          play() {
            this.playing = true
            this._play?.()
          },
          stop() {
            this.playing = false
            this._stop?.()
          },
          destroy() {
            this.playing = false
            this.destroyed = true
          }
        }
        audioInstances.push(ctx)
        return ctx
      }
    }
  })

  const s = personal(h, '小芽')
  const today = h.util('date').dateKey()
  s.saveRecord({ type: 'bottle', day: today, time: '09:30', milk: '配方奶', ml: 120, flags: [] })
  s.viewMode('viewer')

  const cloud = h.util('cloud')
  const origCallHarness = cloud.callHarness
  cloud.callHarness = async (path) => {
    if (path === '/api/v1/speech/tts') {
      ttsCalls++
      return { audio: 'U1BST1VUX0JSSUVG' }
    }
    return {}
  }

  const home = h.show('home')
  assert.ok(home.data.viewerSummary.speechText.includes('小芽'))

  // First click synthesizes and plays
  await home.toggleDailyBrief()
  assert.equal(ttsCalls, 1)
  assert.equal(home.data.briefSpeaking, true)
  assert.equal(audioInstances.length, 1)
  assert.equal(audioInstances[0].playing, true)

  // Second click stops playback
  await home.toggleDailyBrief()
  assert.equal(home.data.briefSpeaking, false)
  assert.equal(audioInstances[0].destroyed, true)

  // Third click reuses cached clip without calling TTS endpoint again
  await home.toggleDailyBrief()
  assert.equal(ttsCalls, 1)
  assert.equal(home.data.briefSpeaking, true)

  // Switching day stops active playback cleanly
  home.stepDay(tap({ by: -1 }))
  assert.equal(home.data.briefSpeaking, false)
  assert.equal(audioInstances[1].destroyed, true)

  // Offline / TTS error shows friendly toast and resets flags
  cloud.callHarness = async () => { throw Error('offline') }
  await home.toggleDailyBrief()
  assert.equal(home.data.briefLoading, false)
  assert.equal(home.data.briefSpeaking, false)
  assert.match(h.calls.toast.at(-1), /语音播报暂不可用/)
  cloud.callHarness = origCallHarness
})

test('native Album tab supports photo wall, viewer photo upload, author-only edit/delete, and CRDT-safe likes & comments', (t) => {
  const h = runtime(t)
  const s = personal(h, '芽芽')
  const ws = h.util('workspace')
  const date = h.util('date')
  const today = date.dateKey()
  const prevMonth = '2026-05-20'
  const view = renderer(h)

  // Mom creates two moments across different months
  const momMomentId = s.saveRecord({
    type: 'moment',
    day: today,
    time: '10:00',
    text: '六月抬头啦',
    photos: ['/assets/pic-0.jpg', '/assets/pic-1.jpg'],
    tags: ['抬头翻身']
  })
  const mayMomentId = s.saveRecord({
    type: 'moment',
    day: prevMonth,
    time: '18:00',
    text: '五月满月照',
    photos: ['/assets/pic-2.jpg']
  })

  // Add local grandma member (defaults to viewer mode)
  const f = h.util('family')
  f.addLocalMember({ role: '奶奶', nickname: '奶奶' })
  assert.equal(f.info().member.prefs.viewMode, 'viewer')

  const album = h.show('moments')
  assert.equal(album.data.isViewer, true)

  // Viewer cannot see edit/delete on Mom's moments and cannot bypass JS guards
  const momCard = album.data.rows.find((r) => r.id === momMomentId)
  assert.equal(momCard.canManage, false)
  const renderedCards = view.render(album)
  assert.equal(renderedCards.some((n) => n.props.class === 'edit-moment'), false)
  assert.equal(renderedCards.some((n) => n.props.class === 'delete-moment'), false)

  album.edit(tap({ id: momMomentId }))
  assert.equal(album.data.sheet, '')
  assert.match(h.calls.toast.at(-1), /仅可编辑自己发布/)

  // Grandma likes Mom's moment & sends a quick comment + custom comment
  album.toggleLike(tap({ id: momMomentId }))
  assert.equal(album.data.rows.find((r) => r.id === momMomentId).liked, true)
  assert.equal(album.data.rows.find((r) => r.id === momMomentId).likeCount, 1)
  // Original moment author attribution is untouched
  assert.equal(s.baby().records.find((r) => r.id === momMomentId).by, '妈妈')

  album.openComments(tap({ id: momMomentId }))
  assert.equal(album.data.sheet, 'detail')
  album.quickCommentTap(tap({ text: '真可爱' }))
  album.commentInput({ detail: { value: '明天来看宝宝' } })
  album.sendComment()
  assert.equal(album.data.detailMoment.commentCount, 2)
  assert.deepEqual(album.data.detailMoment.comments.map((c) => c.text), ['真可爱', '明天来看宝宝'])

  // Grandma can delete her own comment
  const ownCid = album.data.detailMoment.comments[0].id
  album.removeComment(tap({ cid: ownCid }))
  assert.equal(album.data.detailMoment.commentCount, 1)
  album.closeSheet()

  // Grandma uploads her own photo moment in viewer mode and CAN edit/delete it
  album.compose()
  album.field({ currentTarget: { dataset: { field: 'text' } }, detail: { value: '奶奶拍的' } })
  album.setPhotos(['/assets/pic-3.jpg'])
  album.save()
  const grandmaCard = album.data.rows.find((r) => r.text === '奶奶拍的')
  assert.equal(grandmaCard.by, '奶奶')
  assert.equal(grandmaCard.canManage, true)

  // Switch to Photo Wall view (照片墙) grouped by month and preview across all resolved photos
  view.find(album, (n) => n.dataset.view === 'grid').fire()
  assert.equal(album.data.albumView, 'grid')
  assert.deepEqual(album.data.photoMonths.map((m) => [m.monthKey, m.count]), [
    ['2026-06', 3],
    ['2026-05', 1]
  ])
  let previewed
  wx.previewImage = (o) => { previewed = o }
  view.find(album, (n) => n.props.class === 'photo-wall-cell' && n.dataset.src === '/assets/pic-2.jpg').fire()
  assert.equal(previewed.current, '/assets/pic-2.jpg')
  assert.equal(previewed.urls.length, 4)

  // CRDT merge preserves concurrent likes/comments alongside edits to the moment itself
  const baseSnap = ws.stamp({}, { babies: [s.baby()] })
  const branchA = structuredClone(baseSnap)
  branchA.babies[0].reactions['m2:dad'] = { recordId: mayMomentId, memberId: 'dad', by: '爸爸', at: 100 }
  const branchB = structuredClone(baseSnap)
  branchB.babies[0].comments['c-dad'] = { id: 'c-dad', recordId: mayMomentId, memberId: 'dad', by: '爸爸', text: '太乖了', at: 101 }
  const merged = ws.mergeFamily(ws.stamp(baseSnap, branchA, '爸爸'), ws.stamp(baseSnap, branchB, '爸爸'))
  assert.ok(merged.babies[0].reactions['m2:dad'])
  assert.ok(merged.babies[0].comments['c-dad'])
  assert.equal(merged.babies[0].records.find((r) => r.id === momMomentId).by, '妈妈')
})

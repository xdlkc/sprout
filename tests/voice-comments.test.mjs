import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { runtime, personal, tap } from './runtime.mjs'
import { renderer } from './templates.mjs'
import { service, connectPg, testCloudConfig } from './cloud-runtime.mjs'

const flush = () => new Promise((resolve) => setImmediate(resolve))
const owned = (h) => [...h.files.keys()].filter((p) => p.startsWith('wxfile://usr/anxinya-')).sort()

function moment(h, s, fields = {}) {
  return s.saveRecord({ type: 'moment', day: h.util('date').dateKey(), time: '10:00', text: '今天会笑了', ...fields })
}

test('voice comments keep a private audio copy, reject short or missing clips and release files on delete', (t) => {
  const h = runtime(t), s = personal(h), id = moment(h, s)
  h.files.set('wxfile://tmp/voice.mp3', 'audio')
  assert.throws(() => s.addMomentVoiceComment(id, '', 3000), /未录到声音/)
  assert.throws(() => s.addMomentVoiceComment(id, 'wxfile://tmp/voice.mp3', 600), /说话时间太短/)
  assert.throws(() => s.addMomentVoiceComment('missing', 'wxfile://tmp/voice.mp3', 3000), /成长记录已不存在/)
  assert.throws(() => s.addMomentVoiceComment(id, 'wxfile://tmp/gone.mp3', 3000), /文件保存失败/)
  assert.deepEqual(owned(h), [])

  const cid = s.addMomentVoiceComment(id, 'wxfile://tmp/voice.mp3', 4400)
  const comment = s.baby().comments[cid]
  assert.match(comment.audio, /^wxfile:\/\/usr\/anxinya-.+\.mp3$/)
  assert.deepEqual([comment.recordId, comment.duration, comment.by, 'text' in comment], [id, 4, '妈妈', false])
  assert.deepEqual(owned(h), [comment.audio])
  const long = s.addMomentVoiceComment(id, 'wxfile://tmp/voice.mp3', 600000)
  assert.equal(s.baby().comments[long].duration, 60)
  assert.equal(owned(h).length, 2)

  s.deleteMomentComment(cid)
  assert.equal(s.baby().comments[cid], undefined)
  assert.equal(owned(h).length, 1)
  s.deleteRecord(id)
  assert.equal(s.baby().comments, undefined)
  assert.deepEqual(owned(h), [])
  assert.ok(h.files.has('wxfile://tmp/voice.mp3'), 'the recorder temp file is never removed by the journal')
})

test('album detail records voice comments by hold or tap, shows bubbles and previews, and plays one at a time', async (t) => {
  const h = runtime(t), s = personal(h, '芽芽'), view = renderer(h), id = moment(h, s)
  const album = h.show('moments')
  album.openComments(tap({ id }))
  assert.equal(album.data.sheet, 'detail')
  const cls = (name) => (n) => n.props.class?.split(' ').includes(name)
  assert.ok(view.render(album).some(cls('comment-input')))
  view.find(album, cls('comment-mode-btn')).fire()
  assert.equal(album.data.commentVoice, true)
  assert.ok(!view.render(album).some(cls('comment-input')))
  assert.equal(view.find(album, cls('voice-hold-btn')).text, '按住说话')

  // Hold to talk, release to send.
  view.find(album, cls('voice-hold-btn')).fire('touchstart')
  await flush()
  assert.equal(album.data.voiceRecording, true)
  assert.equal(h.recorder.running, true)
  h.tick(3500)
  assert.equal(album.data.voiceLabel, '0:03')
  assert.equal(view.find(album, cls('voice-hold-btn')).text, '松开发送 0:03')
  view.find(album, cls('voice-hold-btn')).fire('touchend')
  view.find(album, cls('voice-hold-btn')).fire('tap')
  assert.equal(album.data.voiceRecording, false)
  assert.equal(h.calls.toast.at(-1), '语音留言已发送')
  let comments = album.data.detailMoment.comments
  assert.deepEqual(comments.map((c) => [c.voice, c.duration, c.text]), [[true, 4, '']])
  h.tick(100)

  // Tap to start, tap again to send.
  await album.tapVoiceComment()
  assert.equal(view.find(album, cls('voice-hold-btn')).text, '轻点发送 0:00')
  h.tick(2000)
  album.tapVoiceComment()
  comments = album.data.detailMoment.comments
  assert.deepEqual(comments.map((c) => c.duration), [4, 2])

  // Cancel discards the clip; a too-short clip is rejected with guidance.
  await album.tapVoiceComment()
  h.tick(5000)
  view.find(album, cls('comment-voice-cancel')).fire()
  assert.equal(album.data.voiceRecording, false)
  await album.tapVoiceComment()
  h.tick(400)
  album.tapVoiceComment()
  assert.match(h.calls.toast.at(-1), /说话时间太短/)
  assert.equal(album.data.detailMoment.commentCount, 2)

  const bubbles = view.render(album).filter(cls('voice-bubble'))
  assert.equal(bubbles.length, 2)
  assert.equal(bubbles[0].props.style, 'width:54%')
  assert.match(bubbles[0].props['aria-label'], /播放妈妈的语音留言，4秒/)
  album.closeSheet()
  const preview = view.render(album).filter(cls('comment-voice-tag')).map((n) => n.text)
  assert.deepEqual(preview, ['[语音] 4″', '[语音] 2″'])

  // Playback toggles per comment, stops the previous clip and clears when it ends.
  const contexts = []
  wx.createInnerAudioContext = () => {
    const ctx = { play() { this.playing = true }, destroy() { this.destroyed = true }, onEnded(fn) { this.ended = fn }, onError(fn) { this.error = fn } }
    contexts.push(ctx)
    return ctx
  }
  album.openDetail(id)
  const [first, second] = album.data.detailMoment.comments
  view.find(album, (n) => cls('voice-bubble')(n) && n.dataset.cid === first.id).fire()
  assert.equal(album.data.playingComment, first.id)
  assert.equal(contexts[0].src, s.baby().comments[first.id].audio)
  assert.equal(contexts[0].obeyMuteSwitch, false)
  view.find(album, (n) => cls('voice-bubble')(n) && n.dataset.cid === second.id).fire()
  assert.equal(contexts[0].destroyed, true)
  assert.equal(album.data.playingComment, second.id)
  assert.equal(view.find(album, (n) => n.props.class?.includes('playing')).dataset.cid, second.id)
  contexts[1].ended()
  assert.equal(album.data.playingComment, '')
  view.find(album, (n) => cls('voice-bubble')(n) && n.dataset.cid === first.id).fire()
  album.closeSheet()
  assert.equal(contexts[2].destroyed, true)
  assert.equal(album.data.playingComment, '')

  // Recording stops when the sheet closes so a stray clip never lands on another moment.
  album.openDetail(id)
  await album.tapVoiceComment()
  album.closeSheet()
  assert.equal(album.data.voiceRecording, false)
  assert.equal(Object.keys(s.baby().comments).length, 2)
})

test('viewers send and delete only their own voice comments while caregivers can moderate them', async (t) => {
  const h = runtime(t), s = personal(h), id = moment(h, s), f = h.util('family')
  h.files.set('wxfile://tmp/mom.mp3', 'audio')
  const momVoice = s.addMomentVoiceComment(id, 'wxfile://tmp/mom.mp3', 3000)
  f.addLocalMember({ role: '奶奶', nickname: '奶奶' })
  const album = h.show('moments')
  album.openDetail(id)
  album.setData({ commentVoice: true })
  await album.tapVoiceComment()
  h.tick(6000)
  album.tapVoiceComment()
  const mine = album.data.detailMoment.comments.find((c) => c.by === '奶奶')
  assert.deepEqual([mine.voice, mine.duration, mine.canDelete], [true, 6, true])
  assert.equal(album.data.detailMoment.comments.find((c) => c.id === momVoice).canDelete, false)
  assert.throws(() => s.deleteMomentComment(momVoice), /仅可删除自己发送的留言/)
  album.removeComment(tap({ cid: mine.id }))
  assert.equal(album.data.detailMoment.commentCount, 1)
})

test('voice comment audio uploads with sync, retries after failure and is signed for other family members', async (t) => {
  let h = runtime(t), s = personal(h), family = h.util('family')
  const api = service(), client = api.client('mother')
  connectPg(h, client)
  assert.ok(await family.sync())
  const id = moment(h, s)
  h.files.set('wxfile://tmp/voice.mp3', 'audio')
  const cid = s.addMomentVoiceComment(id, 'wxfile://tmp/voice.mp3', 5000)
  const local = s.baby().comments[cid].audio
  const babyId = s.baby().id
  const remote = async () => (await api.call('mother', 'bootstrap')).snapshot.babies.find((b) => b.id === babyId)

  const uploads = []
  connectPg(h, { ...client, upload() { uploads.push('fail'); throw Error('offline') } })
  assert.equal(await family.sync(), true)
  assert.equal(uploads.length, 1)
  assert.equal((await remote()).comments?.[cid], undefined, 'a voice comment without its audio is not published')
  assert.ok((await remote()).records.some((r) => r.id === id))
  assert.equal(s.baby().comments[cid].audio, local)
  assert.equal(family.info().syncStatus.pendingMediaCount, 1)

  h = h.reboot()
  s = h.util('store')
  family = h.util('family')
  connectPg(h, client)
  assert.equal(await family.sync(), true)
  const code = family.info().familyCode
  const fileId = 'cloud://' + testCloudConfig.envId + '/anxinya/' + code + '/' + local.split('/').pop()
  assert.equal(s.baby().comments[cid].audio, fileId)
  assert.deepEqual((await remote()).comments[cid], { ...s.baby().comments[cid] })
  assert.equal(family.mediaSource(fileId), local, 'the uploader keeps playing its local copy')

  const joined = await api.call('father', 'joinFamily', { familyCode: code })
  assert.ok(Object.keys(joined.mediaUrls).includes(fileId))

  const snapshot = (await api.call('mother', 'bootstrap')).snapshot
  const foreign = 'cloud://' + testCloudConfig.envId + '/anxinya/OTHER123/anxinya-x.mp3'
  snapshot.babies[0].comments.x = { id: 'x', recordId: id, memberId: 'mother', audio: foreign, duration: 3, at: Date.now() + 1 }
  assert.equal((await api.call('mother', 'syncFamily', { familyCode: code, snapshot })).error.code, 'INVALID_MEDIA')
  snapshot.babies[0].comments.x.audio = 42
  assert.equal((await api.call('mother', 'syncFamily', { familyCode: code, snapshot })).error.code, 'INVALID_MEDIA')
})

test('PostgreSQL media validation and signing cover voice comment audio', () => {
  const sql = fs.readFileSync(new URL('../cloudbase/migrations/20261204213000_support_voice_comment_media.sql', import.meta.url), 'utf8')
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.anxinya_validate_media/)
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.anxinya_extract_media/)
  assert.equal(sql.match(/jsonb_each\(v_baby->'comments'\)/g).length, 2)
  assert.match(sql, /IF v_val <> '' AND v_val !~ v_pattern THEN\s+RETURN false;/)
})

const { days, addMonths, dateKey } = require('./date')
const { stats, dailyMetrics } = require('./records')
const { art, icon } = require('./icons')

const models = [
  { id: 'deepseek-v4.1-flash', provider: 'deepseek', model: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash', tag: '极速日常', desc: '响应轻快，适合日常喂养与手记问答' },
  { id: 'glm-5.3-flash', provider: 'glm', model: 'glm-5.3-flash', label: 'GLM-5.3-Flash', tag: '轻快多模态', desc: '兼顾文字与拍图识别，均衡顺手' },
  { id: 'glm-5.4', provider: 'glm', model: 'glm-5.4', label: 'GLM-5.4', tag: '旗舰推理', desc: '复杂作息复盘与综合推理更细致' },
  { id: 'kimi-k3', provider: 'kimi', model: 'kimi-k3', label: 'Kimi K3', tag: '自然对话', desc: '表达温和清晰，适合育儿答疑' },
  { id: 'kimi-k3.1-pro', provider: 'kimi', model: 'kimi-k3.1-pro', label: 'Kimi K3.1 Pro', tag: '深度视觉', desc: '擅长多图观察与长文深度分析' },
  { id: 'kimi-k3.2-flash', provider: 'kimi', model: 'k3.2-flash', label: 'Kimi K3.2 Flash', tag: '快速识图', desc: '适合看图提取细节、整理多项记录' },
  { id: 'minimax-m4', provider: 'minimax', model: 'MiniMax-M4', label: 'MiniMax M4', tag: '图文分析', desc: '支持照片、长文和多轮追问' },
  { id: 'minimax-m3.1-flash', provider: 'minimax', model: 'MiniMax-M3.1-Flash', label: 'MiniMax M3.1 Flash', tag: '敏捷快答', desc: '轻量快答与日常记录整理' }
]
const thinkingEfforts = [
  { id: 'off', label: '关闭', short: '关', desc: '直接作答，响应最快' },
  { id: 'low', label: '轻度', short: '低', desc: '简短推演，兼顾速度' },
  { id: 'medium', label: '标准', short: '中', desc: '均衡思考，日常推荐' },
  { id: 'high', label: '深度', short: '高', desc: '充分推演复杂问题' }
]
const prefsKey = 'anxinya.agent.prefs.v1'
function normalizeThinkingEffort(input) {
  if (typeof input === 'string') {
    if (['off', 'none', 'disabled'].includes(input)) return 'off'
    return ['low', 'medium', 'high'].includes(input) ? input : 'medium'
  }
  if (typeof input === 'boolean') return input === false ? 'off' : 'medium'
  if (input && typeof input === 'object') {
    if (typeof input.thinkingEffort === 'string' && thinkingEfforts.some((e) => e.id === input.thinkingEffort))
      return input.thinkingEffort
    if (input.thinking === false) return 'off'
  }
  return 'medium'
}
function preferences() {
  let saved
  try { saved = wx.getStorageSync(prefsKey) } catch (_) { /* Use the defaults when storage is unavailable. */ }
  const thinkingEffort = normalizeThinkingEffort(saved)
  const currentEffort = thinkingEfforts.find((e) => e.id === thinkingEffort) || thinkingEfforts[2]
  return {
    currentModel: models.find((m) => m.id === saved?.modelId) || models[0],
    thinkingEffort,
    currentEffort,
    thinking: thinkingEffort !== 'off',
    autoSpeak: Boolean(saved?.autoSpeak)
  }
}
function savePreferences(modelId, effortOrThinking, autoSpeak) {
  const thinkingEffort = normalizeThinkingEffort(effortOrThinking)
  let nextAutoSpeak = autoSpeak
  if (typeof nextAutoSpeak !== 'boolean') {
    try { nextAutoSpeak = Boolean(wx.getStorageSync(prefsKey)?.autoSpeak) } catch (_) { nextAutoSpeak = false }
  }
  const payload = { modelId, thinkingEffort, thinking: thinkingEffort !== 'off' }
  if (nextAutoSpeak) payload.autoSpeak = true
  wx.setStorageSync(prefsKey, payload)
}

const pregnancyScenarios = [
  { id:'report', title:'整理产检单', hint:'主动选图，逐项核对', art:icon('list'), prompt:'请整理本次产检单的可辨认原文，复诊日期不清楚就留空，不作诊断。' },
  { id:'prepare', title:'产检准备', hint:'查看分工与待问问题', art:icon('cal'), prompt:'请根据共享任务整理产检准备，并拟一个待问医生的问题。' },
  { id:'log', title:'一句话速记', hint:'体重和血压分开核对', art:icon('diary'), prompt:'' },
  { id:'pack', title:'核对待产包', hint:'清单由你勾选', art:icon('box'), prompt:'帮我看看待产包还有什么准备事项。' }
]
const scenes = {
  pregnancy:['产检前还要准备什么？','近期体重有哪些已记录的变化？'],
  handoff:['请整理家庭交班草稿。','今天的照护记录有哪些？'],
  compare:['今天和昨天同期的瓶喂量差多少？','哪些日期没记录？'],
  home: ['今天宝宝吃得好、睡得安稳吗？', '这一阵吃奶和小睡还顺吗？'],
  meals: ['月子里和哺乳期今天吃点啥好？', '看看今天的几顿饭搭配得全不全'],
  growth: ['帮我用大白话看看最近的身高体重', '下次去儿保检查要带些什么？'],
  moments: ['回顾一下宝宝最近学会的小本领', '把今天的可爱瞬间帮我写成几句话'],
  forecast: ['帮我算算下一顿大概什么时候吃？', '最近喝奶和拉臭臭有规律吗？']
}
const scenarios = [
  { id: 'poop', title: '拍照识便', hint: '拍张尿布照片，看看颜色和稀稠', art: art('poop'),
    prompt: '请用大白话结合宝宝月龄，看看照片里便便的颜色和性状，说明光线可能影响的地方，并帮我写一张待确认的大便手记卡。' },
  { id: 'meal', title: '拍餐盘入账', hint: '拍一下饭菜，看看缺什么营养', art: art('meal'),
    prompt: '请用亲切的大白话认一认这顿月子或哺乳期饭菜，说说能看出的食材和看不准的份量，给一条温和的加餐小建议，并帮我拟一张待确认的餐食卡片。' },
  { id: 'log', title: '一句话记手记', hint: '口述或打字，一次帮您记好几件事', art: icon('diary'),
    prompt: '刚才喝了120毫升奶粉，又换了一片湿尿布，帮我一起记进手记里' },
  { id: 'routine', title: '今日喂养睡眠复盘', hint: '查查喝奶总量，估算下一顿和下一觉', art: art('sleep'),
    prompt: '结合今天已经记下的喝奶、亲喂和睡觉情况，用大白话帮我顺一顺宝宝今天的作息，方便的话说说下一顿和下一觉大概在什么时候。' }
]
function age(birth, today) {
  const elapsed = Math.max(0, days(birth, today))
  let months = (Number(today.slice(0, 4)) - Number(birth.slice(0, 4))) * 12 +
    Number(today.slice(5, 7)) - Number(birth.slice(5, 7))
  if (addMonths(birth, months) > today) months--
  const extra = months > 0 ? days(addMonths(birth, months), today) : elapsed
  return { label: months > 0 ? months + '个月' + (extra ? extra + '天' : '') : elapsed === 0 ? '出生当天' : elapsed + '天',
    stage: elapsed <= 28 ? 0 : months < 6 ? 1 : 2 }
}
const agePrompts = [
  ['新生儿每天尿湿几片尿布才算正常？', '宝宝出现哪些小动作说明饿了？'],
  ['这段时间宝宝的小睡时间变长了吗？', '怎么看宝宝是不是吃饱了、困了？'],
  ['刚开始加辅食，第一口吃什么最合适？', '试完新食材后要重点看哪几种反应？']
]
function context(baby, scene, today = dateKey()) {
  const a = age(baby.birth, today), s = stats(baby, today)
  return { ageLabel: a.label, prompts: [...(scenes[scene] || scenes.home), ...agePrompts[a.stage]],
    summary: dailyMetrics(s).filter(m => m.value !== null).map(m => m.label + ' ' + m.value + ' ' + m.unit) }
}
function followUps(supplied, question, actions, scene) {
  const topic = question + ' ' + actions.map((a) => a.type).join(' ')
  let suggestions = ['今天接下来还要留意什么？', '用大白话帮我顺一遍照顾重点']
  if (/便便|大便|排便|便尿|尿布|poop|pee/.test(topic)) suggestions = ['下次换尿布主要看什么？', '今天拉了几次、尿湿几次？']
  else if (/餐|食材|meal|营养/.test(topic) || scene === 'meals') suggestions = ['下一顿吃什么更顺口？', '今天还有哪些食材没吃够？']
  else if (/曲线|体重|儿保|growth/.test(topic) || scene === 'growth') suggestions = ['下次量身高体重要注意啥？', '去儿保体检要问医生什么？']
  else if (/奶|睡|作息|节律|预测|sleep|bottle|breast/.test(topic) || scene === 'forecast') suggestions = ['下一觉前留意哪些犯困信号？', '今天一共喝了多少奶、睡了几觉？']
  else if (scene === 'moments') suggestions = scenes.moments
  const items = Array.isArray(supplied) ? supplied.filter((s) => typeof s === 'string' && s.trim() && s.length <= 40).map((s) => s.trim()) : []
  return [...new Set([...items, ...suggestions, '待会儿还需要补记什么？', '帮我列个简单好记的观察点'])].filter((s) => s !== question).slice(0, items.length >= 3 ? 3 : 2)
}
module.exports = {
  models,
  thinkingEfforts,
  normalizeThinkingEffort,
  preferences,
  savePreferences,
  scenes,
  scenarios,
  pregnancyScenarios,
  age,
  context,
  followUps
}

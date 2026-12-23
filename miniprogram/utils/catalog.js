const labels = {
  breast: '亲喂母乳',
  bottle: '瓶喂喝奶',
  poop: '排便',
  pee: '排尿',
  care: '洗澡护理',
  sleep: '睡眠',
  health: '打针健康',
  growth: '生长测量',
  moment: '成长记录'
}
const tones = {
  breast: 'var(--peach)',
  bottle: 'var(--sage)',
  poop: 'var(--wheat)',
  pee: 'var(--sky)',
  care: 'var(--sage)',
  sleep: 'var(--lilac)',
  health: 'var(--blush)',
  growth: 'var(--sage)',
  moment: 'var(--peach)'
}
const colors = [
  ['黄金色', '#dab44d'],
  ['墨绿色', '#465b3b'],
  ['棕黄色', '#b48542'],
  ['灰白陶土色', '#d0c9bb'],
  ['暗红果冻色', '#873f42'],
  ['浅黄色', '#f1dd92'],
  ['墨绿胎便', '#2b3831']
].map(([name, hex]) => ({ name, hex }))
const sides = ['左侧', '右侧']
const options = {
  sides,
  momentTags: ['第一次笑', '抬头翻身', '学坐爬行', '咿呀学语', '辅食初尝', '出门玩耍', '百天周岁', '日常萌照'],
  breastWays: ['亲喂', '吸奶器'],
  pumpSides: ['双侧', ...sides],
  modes: ['实时计时', '手动补记'],
  milk: ['配方奶', '瓶喂母乳'],
  volumes: [60, 90, 120, 150, 180],
  flags: ['已拍嗝', '轻微溢奶', '吐奶'],
  textures: ['软糊', '奶瓣', '水样', '泡沫', '干球', '粘液血丝'],
  amounts: ['少量', '中量', '大量', '漏屎'],
  diapers: ['轻', '正常', '沉甸甸'],
  urine: ['清亮', '偏黄', '粉红结晶'],
  care: ['洗澡', '抚触', '脐带消毒', '趴卧抬头 · 清醒', '剪指甲', '涂护臀膏/面霜'],
  methods: ['自主入睡', '抱睡', '奶睡', '推车睡'],
  health: ['打针疫苗', '量体温', '喂补剂/药'],
  sites: ['左臂', '右臂', '左大腿', '右大腿', '口服'],
  reactions: ['无反应', '低热', '红肿', '皮疹'],
  meds: ['维生素D3', '维生素AD', '铁剂', '益生菌', '退烧药']
}
const filters = ['全部', '喝奶', '便尿', '睡眠', '护理医疗', '成长记录']
const groups = [
  Object.keys(labels),
  ['bottle', 'breast'],
  ['poop', 'pee'],
  ['sleep'],
  ['care', 'health', 'growth'],
  ['moment']
]
const measures = {
  length: ['身长', 'cm', 30, 95],
  weight: ['体重', 'kg', 1, 18],
  head: ['头围', 'cm', 22, 55]
}
module.exports = { labels, tones, colors, options, filters, groups, measures }

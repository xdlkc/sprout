const { dateKey, days, round, validDay } = require('./date')
const { canonical, skuOf } = require('./jd-html')

const specs = {
  奶粉: { size: 800, unit: 'g', consumable: true },
  纸尿裤: { size: 68, unit: '片', consumable: true },
  喂养器具: { size: 1, unit: '个', consumable: false },
  洗护医药: { size: 300, unit: 'ml', consumable: true },
  衣物床品: { size: 1, unit: '件', consumable: false },
  出行大件: { size: 1, unit: '辆', consumable: false },
  洗浴日用: { size: 1, unit: '个', consumable: false },
  玩具早教: { size: 1, unit: '件', consumable: false }
}

const categories = Object.keys(specs)
const CATEGORIES = categories
const diapers = ['NB', 'S', 'M', 'L', 'XL', 'XXL']
const clothingSizes = ['52码', '59码', '66码', '73码', '80码', '90码']
const CLOTHING_SIZES = clothingSizes
const units = ['g', 'ml', '片', '包', '袋', '盒', '支', '粒', '瓶', '个', '件', '套', '条', '双', '辆', '台', '本', '次']
const UNITS = units

// Classic 4 starter presets kept intact for seed.js demo babies & quick brand fill.
const presets = [
  {
    cat: '奶粉',
    brand: '爱他美',
    name: '1段配方奶粉',
    size: 800,
    unit: 'g',
    ratio: 30,
    scoop: 4.5,
    temp: ''
  },
  {
    cat: '奶粉',
    brand: '皇家美素佳儿',
    name: '1段配方奶粉',
    size: 800,
    unit: 'g',
    ratio: 30,
    scoop: 4.4,
    temp: ''
  },
  {
    cat: '纸尿裤',
    brand: '好奇',
    name: '小森林纸尿裤',
    size: 68,
    unit: '片',
    diaperSize: 'S',
    maxWeight: 8
  },
  { cat: '洗护医药', brand: '妙思乐', name: '润肤乳', size: 300, unit: 'ml' }
]

const categoryPresets = {
  奶粉: [
    { label: '1段奶粉 800g', brand: '爱他美', name: '1段配方奶粉', size: 800, unit: 'g', ratio: 30, scoop: 4.5, consumable: true },
    { label: '2段奶粉 800g', brand: '皇家美素佳儿', name: '2段配方奶粉', size: 800, unit: 'g', ratio: 30, scoop: 4.5, consumable: true },
    { label: '3段奶粉 900g', brand: '飞鹤', name: '3段配方奶粉', size: 900, unit: 'g', ratio: 30, scoop: 4.5, consumable: true },
    { label: '适度水解 400g', brand: '雀巢', name: '超启能恩适度水解奶粉', size: 400, unit: 'g', ratio: 30, scoop: 4.5, consumable: true },
    { label: '氨基酸奶粉 400g', brand: '纽康特', name: '氨基酸配方粉', size: 400, unit: 'g', ratio: 30, scoop: 4.5, consumable: true }
  ],
  纸尿裤: [
    { label: '一级帮 NB', brand: '帮宝适', name: '一级帮纸尿裤', size: 64, unit: '片', diaperSize: 'NB', maxWeight: 5, consumable: true },
    { label: '皇家佑肌 S', brand: '好奇', name: '皇家佑肌纸尿裤', size: 68, unit: '片', diaperSize: 'S', maxWeight: 8, consumable: true },
    { label: '光羽 M', brand: '大王', name: '光羽纸尿裤', size: 54, unit: '片', diaperSize: 'M', maxWeight: 11, consumable: true },
    { label: '好奇小森林 L', brand: '好奇', name: '小森林纸尿裤', size: 50, unit: '片', diaperSize: 'L', maxWeight: 14, consumable: true },
    { label: '碧芭拉拉裤 XL', brand: '碧芭宝贝', name: '大鱼海棠拉拉裤', size: 42, unit: '片', diaperSize: 'XL', maxWeight: 17, consumable: true },
    { label: '拉拉裤 XXL', brand: '帮宝适', name: '一级帮拉拉裤', size: 38, unit: '片', diaperSize: 'XXL', maxWeight: 20, consumable: true }
  ],
  喂养器具: [
    { label: '玻璃奶瓶', name: '玻璃奶瓶', size: 1, unit: '个', consumable: false },
    { label: 'PPSU奶瓶', name: 'PPSU奶瓶', size: 1, unit: '个', consumable: false },
    { label: '硅胶奶嘴', name: '硅胶奶嘴', size: 2, unit: '个', consumable: false },
    { label: '电动吸奶器', name: '电动吸奶器', size: 1, unit: '台', consumable: false },
    { label: '蒸汽烘干消毒锅', name: '蒸汽烘干消毒锅', size: 1, unit: '台', consumable: false },
    { label: '恒温调奶器', name: '恒温调奶器', size: 1, unit: '台', consumable: false },
    { label: '储奶袋', name: '母乳储奶袋', size: 50, unit: '片', consumable: true },
    { label: '辅食碗勺', name: '辅食碗勺套装', size: 1, unit: '套', consumable: false },
    { label: '学饮杯', name: '防呛学饮杯', size: 1, unit: '个', consumable: false },
    { label: '奶瓶刷', name: '硅胶奶瓶刷', size: 1, unit: '套', consumable: false }
  ],
  洗护医药: [
    { label: '婴儿润肤乳', name: '婴儿润肤乳', size: 300, unit: 'ml', consumable: true },
    { label: '护臀膏', name: '护臀膏（红屁屁膏）', size: 50, unit: 'g', consumable: true },
    { label: '抚触油', name: '婴儿抚触油', size: 150, unit: 'ml', consumable: true },
    { label: '沐浴洗发露', name: '二合一沐浴洗发露', size: 350, unit: 'ml', consumable: true },
    { label: '维生素D3', name: '维生素D3滴剂', size: 36, unit: '粒', consumable: true },
    { label: '维生素AD', name: '维生素AD滴剂', size: 30, unit: '粒', consumable: true },
    { label: '棉柔巾', name: '婴儿纯棉柔巾', size: 1, unit: '包', consumable: true },
    { label: '婴儿湿巾', name: '手口婴儿湿巾', size: 1, unit: '包', consumable: true },
    { label: '生理盐水鼻喷', name: '生理盐水鼻喷', size: 100, unit: 'ml', consumable: true },
    { label: '耳温枪/体温计', name: '耳温枪体温计', size: 1, unit: '个', consumable: false },
    { label: '吸鼻器', name: '婴儿吸鼻器', size: 1, unit: '个', consumable: false },
    { label: '退热贴', name: '医用退热贴', size: 6, unit: '片', consumable: true },
    { label: '碘伏棉签', name: '独立装碘伏棉签', size: 50, unit: '支', consumable: true },
    { label: '肚脐贴', name: '婴儿防水肚脐贴', size: 10, unit: '片', consumable: true }
  ],
  衣物床品: [
    { label: '新生儿和尚服', name: '新生儿和尚服/蝴蝶衣', size: 1, unit: '件', clothSize: '52码', consumable: false },
    { label: '连体衣/哈衣', name: '纯棉连体衣/哈衣', size: 1, unit: '件', clothSize: '59码', consumable: false },
    { label: '分腿睡袋', name: '四季分腿睡袋', size: 1, unit: '件', consumable: false },
    { label: '恒温睡袋', name: '恒温防踢睡袋', size: 1, unit: '件', consumable: false },
    { label: '纯棉包单/抱被', name: '纯棉包单/抱被', size: 1, unit: '条', consumable: false },
    { label: '口水巾/围嘴', name: '纯棉口水巾/围嘴', size: 1, unit: '条', consumable: false },
    { label: '云片枕/定型枕', name: '云片枕/定型枕', size: 1, unit: '个', consumable: false },
    { label: '婴儿袜子', name: '纯棉婴儿袜子', size: 1, unit: '双', consumable: false },
    { label: '胎帽', name: '新生儿护囟门胎帽', size: 1, unit: '个', consumable: false },
    { label: '隔尿垫', name: '可洗透气隔尿垫', size: 1, unit: '条', consumable: false },
    { label: '婴儿床', name: '婴儿床', size: 1, unit: '个', consumable: false },
    { label: '婴儿床垫', name: '护脊婴儿床垫', size: 1, unit: '个', consumable: false },
    { label: '床笠', name: '纯棉婴儿床笠', size: 1, unit: '件', consumable: false },
    { label: '婴儿毛毯', name: '纯棉婴儿毛毯', size: 1, unit: '条', consumable: false }
  ],
  出行大件: [
    { label: '婴儿推车', name: '高景观婴儿推车', size: 1, unit: '辆', consumable: false },
    { label: '轻便伞车', name: '轻便折叠溜娃伞车', size: 1, unit: '辆', consumable: false },
    { label: '安全座椅/提篮', name: '儿童安全座椅/提篮', size: 1, unit: '台', consumable: false },
    { label: '婴儿背带/腰凳', name: '婴儿背带/腰凳', size: 1, unit: '个', consumable: false },
    { label: '妈咪包', name: '多功能妈咪包', size: 1, unit: '个', consumable: false },
    { label: '宝宝餐椅', name: '多功能宝宝餐椅', size: 1, unit: '台', consumable: false },
    { label: '游戏围栏', name: '安全游戏围栏', size: 1, unit: '套', consumable: false },
    { label: '便携折叠床', name: '便携旅行折叠床', size: 1, unit: '个', consumable: false },
    { label: '防风罩/雨罩', name: '推车遮阳防风雨罩', size: 1, unit: '个', consumable: false }
  ],
  洗浴日用: [
    { label: '婴儿折叠澡盆', name: '婴儿折叠澡盆', size: 1, unit: '个', consumable: false },
    { label: '浴架/悬浮浴垫', name: '悬浮浴垫/浴架', size: 1, unit: '个', consumable: false },
    { label: '水温计', name: '洗澡水温计', size: 1, unit: '个', consumable: false },
    { label: '纯棉纱布浴巾', name: '纯棉纱布浴巾', size: 1, unit: '条', consumable: false },
    { label: '小方巾/洗脸巾', name: '纯棉小方巾/洗脸巾', size: 1, unit: '条', consumable: false },
    { label: '婴儿指甲剪', name: '婴儿指甲剪/电动磨甲器', size: 1, unit: '套', consumable: false },
    { label: '婴儿专用洗衣液', name: '婴儿专用洗衣液', size: 1000, unit: 'ml', consumable: true },
    { label: '奶瓶果蔬清洗剂', name: '奶瓶果蔬清洗剂', size: 500, unit: 'ml', consumable: true },
    { label: '婴儿衣架', name: '防滑婴儿衣架', size: 10, unit: '个', consumable: false },
    { label: '收纳推车/整理箱', name: '婴儿收纳推车/整理箱', size: 1, unit: '个', consumable: false }
  ],
  玩具早教: [
    { label: '黑白视觉卡', name: '黑白视觉激发卡', size: 1, unit: '盒', consumable: false },
    { label: '彩色视觉卡', name: '彩色视觉激发卡', size: 1, unit: '盒', consumable: false },
    { label: '安抚奶嘴', name: '硅胶安抚奶嘴', size: 1, unit: '个', consumable: false },
    { label: '硅胶牙胶', name: '硅胶牙胶/磨牙棒', size: 1, unit: '个', consumable: false },
    { label: '手摇铃/抓握球', name: '手摇铃/抓握球', size: 1, unit: '个', consumable: false },
    { label: '安抚巾/玩偶', name: '安抚巾/安抚玩偶', size: 1, unit: '件', consumable: false },
    { label: '钢琴健身架', name: '脚踏钢琴健身架', size: 1, unit: '台', consumable: false },
    { label: '布书', name: '早教撕不烂布书', size: 1, unit: '本', consumable: false },
    { label: '早教绘本', name: '婴幼儿早教绘本', size: 1, unit: '本', consumable: false },
    { label: 'XPE爬行垫', name: '加厚XPE爬行垫', size: 1, unit: '个', consumable: false }
  ]
}
const CATEGORY_PRESETS = categoryPresets

const visuals = {
  奶粉: 'tin',
  纸尿裤: 'pack',
  喂养器具: 'bottle',
  洗护医药: 'lotion',
  衣物床品: 'clothes',
  出行大件: 'stroller',
  洗浴日用: 'bath',
  玩具早教: 'toy'
}

const CONSUMABLE_RE = /奶粉|配方奶|水解|氨基酸|纸尿裤|拉拉裤|尿不湿|成长裤|储奶袋|棉柔巾|云柔巾|湿巾|湿纸巾|一次性|洗衣液|洗衣皂|凝珠|清洗剂|清洁剂|果蔬净|润肤|面霜|保湿霜|身体乳|护臀|红屁屁|紫草膏|抚触油|按摩油|沐浴|洗发|维生素|\bd3\b|\bad\b|益生菌|乳糖酶|\bdha\b|钙铁锌|鼻喷|生理盐水|退热贴|棉签|肚脐贴|护理垫/i
const DURABLE_RE = /耳温枪|体温计|额温枪|水温计|吸鼻器|指甲剪|指甲钳|磨甲器|理发器|奶瓶(?!刷|果蔬|清洗|清洁)|奶嘴|吸奶器|集奶器|消毒|烘干|温奶|暖奶|调奶|恒温壶|辅食机|辅食碗|辅食勺|学饮杯|吸管杯|保温杯|奶瓶刷|奶刷|澡盆|浴盆|洗澡盆|浴架|浴垫|浴网|浴巾|方巾|洗脸巾|毛巾|衣架|收纳|整理箱|推车|婴儿车|伞车|溜娃|遛娃|安全座椅|提篮|背带|腰凳|妈咪包|餐椅|围栏|折叠床|便携床|遮阳棚|防风罩|雨罩|和尚服|蝴蝶衣|连体衣|哈衣|爬服|包屁衣|睡袋|包单|抱被|包被|口水巾|围嘴|围兜|枕|袜|胎帽|帽子|隔尿垫|婴儿床|床垫|床笠|床单|毛毯|盖毯|视觉.*卡|黑白卡|彩卡|安抚|牙胶|磨牙|摇铃|抓握球|健身架|布书|绘本|爬行垫|玩具/i

function isConsumable(item) {
  if (!item || typeof item !== 'object') return false
  if (Number(item.minStock) > 0) return true
  if (item.cat === '奶粉' || item.cat === '纸尿裤') return true
  if (typeof item.consumable === 'boolean') return item.consumable
  const text = (item.name || '') + ' ' + (item.brand || '')
  if (/洗脸巾/.test(text) && ['包', '袋', '盒', '片'].includes(item.unit)) return true
  if (CONSUMABLE_RE.test(text)) return true
  if (DURABLE_RE.test(text)) return false
  return Boolean(specs[item.cat]?.consumable)
}

function blank() {
  return {
    cat: '奶粉',
    brand: '',
    name: '',
    size: specs.奶粉.size,
    unit: specs.奶粉.unit,
    ratio: 30,
    scoop: 4.5,
    temp: '',
    qty: 1,
    remaining: specs.奶粉.size,
    opened: false,
    openDate: '',
    url: '',
    price: '',
    note: '',
    diaperSize: 'S',
    clothSize: '',
    minStock: '',
    maxWeight: 8
  }
}

function number(value, lo, hi, label) {
  const n = Number(value)
  if (value === '' || value == null || !Number.isFinite(n) || n < lo || n > hi)
    throw Error('请检查' + label)
  return n
}

const brands = [
  '皇家美素佳儿', '美素佳儿', '爱他美', '飞鹤', '合生元', 'a2', '惠氏', '雅培', '雀巢', '纽康特',
  '好奇', '皇家佑肌', '帮宝适', '一级帮', '大王', '尤妮佳', 'Moony', '花王', '妙而舒', 'Merries',
  'Babycare', '妙思乐', 'Mustela', '贝亲', 'Pigeon', '星鲨', '童年故事',
  '新贝', '小白熊', '波咯咯', '世喜', '十月结晶', '嫚熙', 'EMXEE', '子初', '良良', '可优比', 'KUB',
  '好孩子', 'gb', '昆塔斯', 'Qtus', 'Bugaboo', '博格步', 'Cybex', '赛百斯', '逸乐途', 'elittle', '丸丫',
  'Stokke', '巧儿宜', 'Joie', '宝得适', 'Britax', '迈可适', 'Maxi-Cosi', '哈卡达', 'hagaday', 'DearMom', '尔哥宝贝', 'Ergobaby', 'Babybjorn',
  '秋田满满', '英氏', 'YeeHoO', '童泰', '蒂乐', '米乐鱼', '巴拉巴拉', '戴维贝拉', '威尔贝鲁', '棉花堂', '丽婴房',
  '小鹿蓝蓝', '海龟爸爸', '戴可思', '松达', '郁美净', '丝塔芙', '艾惟诺', 'Aveeno',
  '顺峰宝宝', '拜耳', 'Bepanthen', 'Ddrops', 'BioGaia', '君乐宝', '伊利', '金领冠', '佳贝艾特',
  '蓝河', '喜宝', 'HiPP', '露安适', '碧芭宝贝', '碧芭', '宜婴', '安儿乐', 'NUK', '飞利浦新安怡', '新安怡', 'Avent',
  '布朗博士', 'Dr.Brown', '兰思诺', '美德乐', 'Medela', 'Hegen', '赫根', '格罗咪咪', 'b.box', '利其尔', '日康',
  '科巢', '孕贝', '全棉时代', 'Purcotton', '曼龙', '火火兔', '澳贝', '费雪', 'Fisher-Price', 'Hape', '伟易达', 'Jollybaby', '博朗', 'Braun'
]

function matchBrand(title, brand, atStart = false) {
  const b = brand.toLowerCase()
  const pureAscii = /^[a-z0-9.+-]+$/i.test(b)
  if (atStart) {
    if (!title.startsWith(b)) return false
    if (!pureAscii || b.length > 3) return true
    const next = title[b.length] || ''
    return !/[a-z0-9]/i.test(next)
  }
  if (pureAscii && b.length <= 3) {
    const escaped = b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp('(?:^|[^a-z0-9])' + escaped + '(?=[^a-z0-9]|$)', 'i').test(title)
  }
  return title.includes(b)
}

const productNoun = /奶瓶|奶嘴|吸奶器|温奶|调奶|消毒|储奶|学饮杯|辅食|纸尿裤|拉拉裤|尿不湿|奶粉|配方奶|湿巾|棉柔巾|面霜|润肤|护臀|耳温枪|体温计|吸鼻器|婴儿车|推车|伞车|溜娃|安全座椅|提篮|背带|腰凳|餐椅|围栏|妈咪包|澡盆|浴盆|浴网|浴垫|浴架|浴巾|方巾|洗衣液|清洗剂|指甲剪|磨甲器|连体衣|哈衣|和尚服|蝴蝶衣|睡袋|包被|抱被|包单|口水巾|围嘴|隔尿垫|婴儿床|床垫|床笠|毛毯|胎帽|袜子|安抚奶嘴|安抚巾|牙胶|磨牙|黑白卡|视觉.*卡|摇铃|健身架|爬行垫|绘本|布书|新生儿|婴儿|宝宝|儿童|纯棉|四季/

function classifyCategory(name) {
  if (/纸尿裤|拉拉裤|尿不湿|成长裤|安心裤/.test(name)) return '纸尿裤'
  if (/澡盆|浴盆|洗澡盆|浴架|浴垫|浴网|浴床|水温计|浴巾|纱布方巾|小方巾|(?:洗衣|衣领)(?:液|皂|凝珠)|(?:奶瓶|果蔬).*(?:清洗|清洁)|清洗剂|指甲剪|指甲钳|磨甲器|婴儿衣架|儿童衣架|收纳推车|收纳箱|整理箱/.test(name))
    return '洗浴日用'
  if (/安抚奶嘴|安抚巾|安抚玩偶|牙胶|磨牙棒|咬咬胶|视觉.*卡|黑白卡|彩卡|追视卡|手摇铃|摇铃|抓握球|曼哈顿球|健身架|脚踏钢琴|布书|绘本|早教书|早教机|故事机|火火兔|爬行垫|爬爬垫|床铃|积木/.test(name))
    return '玩具早教'
  if (/婴儿车|推车|伞车|溜娃神器|遛娃神器|溜娃车|安全座椅|安全提篮|汽车座椅|婴儿提篮|背带|腰凳|背巾|妈咪包|母婴包|餐椅|成长椅|游戏围栏|防护栏|折叠床|便携床|床中床|遮阳棚|防风罩|防雨罩|雨罩/.test(name))
    return '出行大件'
  if (/和尚服|蝴蝶衣|连体衣|哈衣|爬服|包屁衣|婴儿服|内衣套|秋衣|家居服|分腿睡袋|恒温睡袋|睡袋|包单|抱被|包被|口水巾|围嘴|围兜|云片枕|定型枕|婴儿枕|婴儿袜|地板袜|学步袜|袜子|胎帽|婴儿帽|护囟门帽|隔尿垫|婴儿床|拼接床|床垫|床笠|床围|婴儿毛毯|盖毯|豆豆毯/.test(name))
    return '衣物床品'
  if (/奶瓶|奶嘴|吸奶器|集奶器|温奶|暖奶|调奶|恒温壶|消毒|烘干|储奶|辅食机|辅食碗|辅食勺|感温勺|学饮杯|吸管杯|鸭嘴杯|保温杯|奶瓶刷|奶刷|咬咬乐|辅食剪|奶粉盒/.test(name))
    return '喂养器具'
  if (/奶粉|配方奶|适度水解|深度水解|氨基酸配方|[一二三四1-4]段/.test(name)) return '奶粉'
  if (/润肤|霜|乳|护臀|红屁屁|湿巾|湿纸巾|棉柔巾|云柔巾|棉签|肚脐贴|洗发|沐浴|抚触油|按摩油|退热贴|耳温枪|体温计|额温枪|吸鼻器|鼻喷|生理盐水|维生素|D3|AD|益生菌|乳糖酶|DHA/i.test(name))
    return '洗护医药'
  return ''
}

const unitAliases = { 毫升: 'ml', 克: 'g', 抽: '片', 只: '个', 罐: '个', 桶: '瓶' }

const jdExample = '【京东】https://3.cn/2-abcXYZ 「德国爱他美（Aptamil）卓傲1段 婴儿配方奶粉 800g」 点击链接直接打开'

function parseProduct(raw) {
  const text = String(raw || '').trim()
  const link = text.match(/https?:\/\/[^\s，。；【】《》「」『』<>）)"'！￥]+|(?:^|\s)((?:item(?:\.m)?\.jd\.com|3\.cn|u\.jd\.com|(?:www\.)?jingxi\.com)\/[^\s「」『』，。]+)/i)
  let url = link ? (link[1] ? 'https://' + link[1] : link[0]).replace(/[.,;!]+$/, '') : ''
  const host = (url.match(/^https?:\/\/([a-z\d.-]+)(?=[/?#]|$)/i) || [])[1] || ''
  const marker = /^(?:京东(?:商城)?|淘宝(?:网)?|天猫(?:超市)?|拼多多)$/i
  const jdToken = text.match(/(?:\d{1,3}[:：]\/\s*)?[！!]([A-Za-z0-9_-]{4,40})[！!]/)
  const token = jdToken || text.match(/([$￥¥€₴₤₳₵₲₭₽])([A-Za-z0-9_-]{4,40})\1/)
  const bare = text.match(/^(?:JD\s*)?(?:SKU\s*[:：=]?\s*)?(\d{6,16})$/i)
  const param = text.match(/[?&\s](?:wareId|sku)=(\d{6,16})(?!\d)|^(?:wareId|sku)=(\d{6,16})$/i)
  const jdHost = /(?:^|\.)(?:jd\.com|3\.cn|jingxi\.com)$/i.test(host) || /^item\.m\.jd\.hk$/i.test(host)
  const jd = jdHost || /【京东(?:商城)?】/.test(text) ||
    !!bare || !!jdToken || (!!param && !url)
  const jdSku = jdHost ? skuOf(url) : (!url && (bare?.[1] || param?.[1] || param?.[2])) || ''
  const platform = jd ? '京东' : /(?:^|\.)(?:yangkeduo\.com|pinduoduo\.com|pdd\.cn)$/i.test(host) || /【拼多多】/.test(text)
    ? '拼多多' : /(?:^|\.)(?:taobao\.com|tmall\.com|tb\.cn)$/i.test(host) || /【(?:淘宝|天猫).*?】/.test(text) || (!host && token)
      ? '淘宝' : url ? '电商' : ''
  const quoted = text.match(/[「『《]([^」』》]+)[」』》]/)
  let name = quoted ? quoted[1].trim() : ''
  if (!name) {
    const brackets = text.match(/【[^】]+】/g) || []
    name = brackets.map((s) => s.slice(1, -1).trim()).find((s) => !marker.test(s)) || ''
  }
  if (!name && (link || token)) {
    name = text.replace(link ? link[0] : '\u0000', ' ').replace(token ? token[0] : '\u0000', ' ')
      .replace(/【(?:京东(?:商城)?|淘宝(?:网)?|天猫(?:超市)?|拼多多)】/g, ' ')
      .replace(/(?:点击链接|复制(?:本条|这条|此|打开|链接|口令)|打开(?:京东|手机淘宝)|立即抢购).*$/, '')
      .replace(/^[\s:：/！!]+|[\s:：/！!]+$/g, '').trim()
      .replace(/\s+(?:[¥￥]\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*元)$/, '').trim()
    if (/^(?:复制|链接|口令|分享|购买)$/.test(name)) name = ''
  }
  if (!name && !link && !token && !bare && !param && text) {
    name = text.replace(/\s+(?:[¥￥]\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*元)$/, '').trim()
  }
  const title = name.toLowerCase()
  const prefix = brands.find((v) => matchBrand(title, v, true))
  const candidate = (name.match(/^([^\s（(【]{1,20})(?=[\s（(])/) || [])[1] || ''
  const brand = prefix || brands.find((v) => matchBrand(title, v, false)) ||
    (productNoun.test(candidate) ? '' : candidate)
  const cat = classifyCategory(name)
  const multi = name.match(/(\d+(?:\.\d+)?)\s*(ml|g|毫升|克|片|抽|粒|支|包|件|条|双)\s*[*×xX]\s*(\d+)\s*(?:包|袋|盒|罐|桶|瓶|箱|件|套)?/i)
  const single = !multi && name.match(/(\d+(?:\.\d+)?)\s*(ml|g|毫升|克|片|抽|粒|包|袋|盒|支|瓶|个|只|件|套|条|双|辆|台|本|次)(?![a-z])/i)
  const rawUnit = multi ? multi[2] : single ? single[2] : ''
  const parsedUnit = rawUnit ? unitAliases[rawUnit.toLowerCase()] || rawUnit.toLowerCase() : (cat ? specs[cat].unit : '')
  const parsedSize = multi ? Number(multi[1]) : single ? Number(single[1]) : undefined
  const parsedQty = multi ? Number(multi[3]) : undefined
  const total = parsedSize != null ? round(parsedSize * (parsedQty || 1), 2) : (cat ? specs[cat].size : undefined)
  const diaper = cat === '纸尿裤' && name.match(/(?:^|[^A-Za-z])(XXL|XL|NB|S|M|L)(?=[^A-Za-z]|$)/i)
  const cloth = (cat === '衣物床品' || /(?:52|59|66|73|80|90|100)\s*码/.test(name)) &&
    (name.match(/(?:^|[^\d])(52|59|66|73|80|90|100)\s*码/) ||
      (cat === '衣物床品' && name.match(/(?:^|[^\d])(52|59|66|73|80|90|100)\s*cm\b/i)))
  const priceText = text.replace(url || '\u0000', '').replace(token ? token[0] : '\u0000', '')
  const price = priceText.match(/[¥￥]\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*元/)
  if (prefix && (jd || quoted || !/【[^】]+】/.test(text))) {
    const rest = name.slice(prefix.length).replace(/^\s*[（(][A-Za-z0-9.\s&-]{1,24}[）)]/, '').trim()
    const first = rest.split(/\s+/)[0]
    const noun = first.match(productNoun)
    name = noun && rest.slice(first.length).includes(noun[0]) ? first : (rest || name).slice(0, 36).trim()
  }
  url = canonical(jdSku) || url || (token ? token[0] : '')
  return {
    url,
    platform,
    jdSku,
    name,
    brand,
    ...(cat ? { cat } : {}),
    ...(parsedSize != null ? { size: parsedSize } : {}),
    ...(parsedUnit ? { unit: parsedUnit } : {}),
    ...(parsedQty != null ? { qty: parsedQty } : {}),
    ...(total != null ? { total } : {}),
    ...(diaper ? { diaperSize: diaper[1].toUpperCase() } : {}),
    ...(cloth ? { clothSize: cloth[1] + '码' } : {}),
    ...(price ? { price: Number(price[1] || price[2]) } : {})
  }
}

function purchase(item) {
  const p = parseProduct(item.url)
  return {
    platform: item.platform === '京东' ? '京东' : p.platform || item.platform || '',
    jdSku: p.jdSku || item.jdSku || ''
  }
}

function extractClothSize(input, cat) {
  if (typeof input.clothSize === 'string' && input.clothSize.trim()) return input.clothSize.trim()
  if (typeof input.clothingSize === 'string' && input.clothingSize.trim()) return input.clothingSize.trim()
  if (typeof input.sizeTag === 'string' && input.sizeTag.trim()) return input.sizeTag.trim()
  if (cat === '衣物床品' && typeof input.size === 'string' && /^\d{2,3}码$/.test(input.size.trim()))
    return input.size.trim()
  if (cat === '衣物床品' && typeof input.diaperSize === 'string' && /^\d{2,3}码$/.test(input.diaperSize.trim()))
    return input.diaperSize.trim()
  return ''
}

function normalize(input, previous) {
  const cat = input?.cat || previous?.cat || '奶粉'
  const catDefaults = specs[cat] || specs.奶粉
  const i = { ...blank(), size: catDefaults.size, unit: catDefaults.unit, remaining: catDefaults.size, ...input }
  const extractedCloth = extractClothSize(input || {}, i.cat)
  if (typeof i.size === 'string' && /^\d{2,3}码$/.test(i.size.trim())) {
    i.size = catDefaults.size
  }
  i.clothSize = i.cat === '衣物床品' ? extractedCloth : ''
  i.brand = String(i.brand || '').trim()
  i.name = String(i.name || '').trim()
  if (!i.name || (i.cat === '奶粉' && !i.brand)) throw Error('请填写品牌和名称')
  if (!categories.includes(i.cat)) throw Error('请选择品类')
  i.size = number(i.size, 0.1, 1000000, '单件规格')
  i.qty = number(i.qty, 1, 9999, '件数')
  if (!Number.isInteger(i.qty)) throw Error('件数须为整数')
  if (input?.remaining === undefined && !previous) {
    i.remaining = round(i.size * i.qty, 2)
  }
  i.remaining = round(
    number(
      i.remaining,
      0,
      Math.max(round(i.size * i.qty, 2), previous ? previous.remaining : 0),
      '当前余量'
    ),
    2
  )
  if (i.cat === '奶粉') {
    i.unit = 'g'
    i.ratio = number(i.ratio, 0.1, 1000, '每勺水量')
    i.scoop = number(i.scoop, 0.1, 100, '每勺克数')
    if (i.temp !== '') i.temp = number(i.temp, 1, 100, '温度')
  }
  if (i.cat === '纸尿裤') i.maxWeight = number(i.maxWeight, 1, 50, '包装体重上限')
  if (i.minStock !== '' && i.minStock != null) i.minStock = number(i.minStock, 0, 1000000, '补货阈值')
  else i.minStock = ''
  const explicitConsumable = typeof input?.consumable === 'boolean' ? input.consumable : undefined
  delete i.consumable
  i.consumable = explicitConsumable !== undefined ? explicitConsumable : isConsumable(i)
  i.openDate = i.opened ? i.openDate : ''
  if (i.opened && (!validDay(i.openDate) || i.openDate > dateKey())) throw Error('请检查开封日期')
  if (i.price !== '') i.price = number(i.price, 0, 1000000, '购买价')
  i.url = String(i.url || '').trim()
  const parsed = parseProduct(i.url)
  if (i.url && !parsed.url) throw Error('请填写购买链接或口令')
  if (i.url) i.url = parsed.url
  Object.assign(i, i.url ? purchase(i) : { platform: '', jdSku: '' })
  if (i.jdSku) i.url = canonical(i.jdSku) || i.url
  return i
}

function isLowStock(i, consumable, capacity) {
  const minStock = Number(i.minStock) > 0 ? Number(i.minStock) : 0
  if (!consumable) {
    return minStock > 0 && i.remaining <= 0
  }
  if (minStock > 0) return i.remaining <= minStock
  if (i.remaining <= 0) return true
  if (i.cat === '奶粉') return i.remaining <= Math.max((Number(i.scoop) || 4.5) * 10, round((Number(i.size) || 800) * 0.15, 2))
  if (i.cat === '纸尿裤') return i.remaining <= Math.min(12, Math.max(5, Math.round((Number(i.size) || 68) * 0.18)))
  if (capacity >= 10) return i.remaining <= Math.max(1, round(capacity * 0.15, 2))
  return capacity > 1 ? i.remaining <= 1 : i.remaining <= 0
}

function describe(i, weight, day = dateKey()) {
  const consumable = isConsumable(i)
  const clothSize = extractClothSize(i, i.cat)
  const age = i.openDate ? Math.max(0, days(i.openDate, day)) : 0
  const left = 28 - age
  const label = consumable
    ? i.openDate
      ? i.cat === '奶粉'
        ? left > 0
          ? '开封余 ' + left + ' 天'
          : '开封已满 28 天'
        : '已开封 ' + age + ' 天'
      : i.cat === '奶粉'
        ? '点此开罐'
        : '点此开封'
    : i.opened || i.openDate
      ? '在用'
      : '待启用'
  // A historical refund after a manual recount may exceed the nominal pack capacity.
  const numSize = typeof i.size === 'number' && Number.isFinite(i.size) ? i.size : (specs[i.cat]?.size || 1)
  const qty = Number(i.qty) || 1
  const remaining = i.remaining !== undefined ? Number(i.remaining) : round(qty * numSize, 2)
  const capacity = Math.max(round(qty * numSize, 2), remaining)
  const lowStock = isLowStock({ ...i, size: numSize, qty, remaining }, consumable, capacity)
  const useLabel = i.cat === '奶粉'
    ? '−1 勺'
    : ['片', '包', '袋', '粒', '支', '瓶', '盒'].includes(i.unit)
      ? '−1 ' + i.unit
      : '−1 次'
  return {
    ...i,
    size: numSize,
    qty,
    remaining,
    clothSize,
    consumable,
    lowStock,
    useLabel,
    ...purchase(i),
    capacity,
    percent: capacity > 0 ? (remaining * 100) / capacity : 0,
    label,
    warn: i.cat === '奶粉' && Boolean(i.openDate) && left <= 3,
    visual: visuals[i.cat] || 'box',
    upgrade: i.cat === '纸尿裤' && Boolean(weight && i.maxWeight && weight >= i.maxWeight)
  }
}

module.exports = {
  categories,
  CATEGORIES,
  specs,
  diapers,
  clothingSizes,
  CLOTHING_SIZES,
  units,
  UNITS,
  presets,
  categoryPresets,
  CATEGORY_PRESETS,
  visuals,
  isConsumable,
  blank,
  number,
  parseProduct,
  purchase,
  jdExample,
  normalize,
  describe,
  enrichItem: describe
}

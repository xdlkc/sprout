# 安芽记 · Sprout

[English](./README.md) | 简体中文

安芽记是从孕期延续到宝宝第一年的原生微信手记。照护人可以共享日常记录、智能喂奶与排便节律预测、成长相册、WHO 生长曲线、月子餐与物资记录，也可以带着照片，就当前宝宝的手记向芽芽提问。

首次检出时，手记保存在本机。可配置单台自托管 Linux 服务器（[`deploy/selfhost/`](./deploy/selfhost)）或腾讯云 CloudBase 环境，通过 PostgreSQL 17 和私有媒体存储同步，并运行 Rust 助手（`anxinya-harness`）。数据库验证调用者身份与家庭成员关系，每个家庭均有一个同时包含大写字母和数字的八位邀请码。

> [移动端设计规范与调研](./docs/design/README.md) · [逐页截图与复测清单](./docs/design/verification.md)
>
> [设计与交互原型](./docs/pregnancy-care/README.md) · [孕期、育儿与芽芽分项验收记录](./docs/pregnancy-care/verification.md)
>
> [饮食与运动手记、数据来源及离线交互原型](./docs/meal-diary/README.md)

## 快速开始

### 1. 打开手记

1. 使用 Node.js 20 或更高版本，在仓库根目录运行 `npm ci`。`prepare` 脚本会在首次安装时创建 `miniprogram/config.local.js`。要打开手记，请在微信开发者工具中导入仓库根目录。公开项目使用 `touristappid` 进行离线开发。
2. 首次打开是空白手记，欢迎页顶部可切换大字和夜间模式。按自己的情况选择入口。
   - **怀孕中** 可直接选择预产期，或勾选[按末次月经推算预产期](./docs/design/screens/due-lmp.jpg)，选择末次月经第一天并按需调整周期。核对预产期、当前孕周和倒计时后再保存。
   - **宝宝已出生** 选择出生日期和性别。展开「出生孕周与分娩方式」可以调整默认的 40 周和顺产。两种建档方式都可暂时跳过小名，留空时显示为「宝宝」。
   - **加入已有家庭** 粘贴或输入 8 位家庭码，打开微信邀请卡则会自动填入。核对家庭后，选择自己和宝宝的关系，再确认加入。

   同一微信账号换设备时，`bootstrap` 会自动恢复已同步的家庭。之后可在「我的」新增宝宝档案或确认删除档案。
3. 配好云同步后，打开「我的 → 成员」，「家庭空间与身份」卡片会实时展示同步状态（「已同步」及时间、「同步中…」、「当前网络不可用」、含待传条数与照片数的「本地更改待上传」，或带错误分类提示与「立即重试」按钮的异常状态）。在另一台设备上用同一微信账号打开小程序，就能看到已同步的家庭。
   - 在这里可以直接查看、复制 **8 位家庭码**，或转发微信邀请卡片（`?familyCode=XXXXXXXX`）让其他照护人加入。
   - 打开邀请卡片或点「输入家庭码加入」，核对家庭预览并选择自己的家庭身份。显示称呼可以留空，点「确认加入家庭」即可。祖辈身份（`奶奶`/`外婆`/`爷爷`/`外公`）加入后默认开启「关爱视角」与大字版，父母与月嫂默认进入「照护视角」；加入后均可在「我的」页独立修改使用视角与字号，或调整触感震动、瓶喂快捷奶量、默认时间线筛选与芽芽语音自动播报。
   - 家庭空间可打开旧版自定义环境的本机手记。点「打开家庭云空间」即可使用统一云服务。已绑定过旧环境的手记仍保存在原本的本机空间。

使用剪贴板、选照片或录音时，如果微信需要隐私授权，当前抽屉上方会弹出隐私保护指引。点指引名称可阅读全文，点「同意并继续」会接着完成刚才的操作。选择「暂不同意」后，随时可以再点原来的按钮。如果设备阻止复制，弹窗会显示完整内容。也可以直接长按家庭码、购买链接、问诊摘要中的各行文字或助手回复来选取文字。

**切换档案。** 点首页顶部的名字，用阶段、预产期或出生日期区分同名档案。「当前」标出正在看的档案。照护视角可在列表底部新增孕期或添加宝宝。删除宝宝档案需先点「编辑」再确认。关爱视角在这里仅能切换档案。

**日常照护。** 宝宝首页显示上一次瓶喂或亲喂，跨过午夜也能回看昨天的时间。吸奶单独统计。点时间看对应趋势，点项目打开表单。今天可点时钟按标出的侧别开始亲喂，或开始睡眠计时。点瓶喂加号直接记入标出的奶种和奶量，在当前页 6 秒内可撤销，已扣减的奶粉会退回库存。回看往日时，补记须核对时间和奶量再保存。点实时计时条仍能回到正在进行的计时。中间「＋」将「按类型记」和「语音与文字」分开。记录页用短横线表示缺失日，计算均值时排除这些天。

点月亮按钮或在「我的 → 偏好 → 夜间模式」切换配色。选择只保存在这台设备，重启后保留，不影响家人。芽芽有多个可用档案时，点当前名字即可切换。

底栏当前页的图标带实心底，日历选中日的活动点会变亮。夜间查看吸奶汇总、喂养预测和空相册时，信息区会跟随页面切换为深色。[查看夜间配色对照](./docs/design/screens/compare.jpg)

### 2. 配置云同步与上传

1. **小程序客户端。** 在 Git 忽略的 `miniprogram/config.local.js` 中填写 `envId`、已加入微信合法域名的网关地址 `baseUrl`（`https://<your-env-id>.api.tcloudbasegateway.com`）及 CloudBase 匿名公开密钥 `publishableKey`。存储桶默认为 `anxinya`，`cloudRunService` 默认为 `anxinya-harness`。留空 `wxProviderId` 会自动使用当前小程序的 AppID。可按版本覆盖部分字段，例如 `module.exports.envVersions = { trial: { cloudRunService: 'sprout-trial' } }`。客户端根据 `wx.getAccountInfoSync().miniProgram.envVersion` 选择开发版 `develop`、体验版 `trial` 或正式版 `release`。[客户端配置模板](./miniprogram/config.example.js)
2. **微信项目。** 若本机还没有私有项目配置，请将 `project.private.config.example.json` 复制为 Git 忽略的 `project.private.config.json`，将其中的 `appid` 填为自己的 `<your-wechat-appid>`。运行 `npm run upload:mp -- -v <版本号> -d "<版本说明>"` 可上传体验版。上传时可用 `WECHAT_APPID` 覆盖本机 AppID。脚本会检查体验版实际使用的云配置，并在 CLI 退出后恢复原始的 `project.config.json`。[微信私有项目模板](./project.private.config.example.json)
3. **云托管服务端。** 在服务中设置 `CLOUDBASE_GATEWAY_URL`、`CLOUDBASE_PUBLISHABLE_KEY`、`CLOUDBASE_APIKEY`、`ANXINYA_MASTER_KEY` 和 `ANXINYA_ADMIN_PASSWORD`。登录 `https://<your-cloudrun-domain>/admin` 配置模型供应商密钥、端点及路由。服务角色密钥、主密钥、管理密码和供应商凭据只保存在服务端。

### 3. 在命令行静默验证

```bash
npm test
npm run check:mp
```

Node 测试使用模拟网关。静态校验会在已安装独立 WCC/WCSC 编译器时调用它们。也可定向检查单个功能，例如 `node --test tests/calendar.test.mjs`。安装了 docs-sync 的贡献者可用 `python3 ~/.agents/skills/docs-sync/scripts/verify_docs.py . --strict-bilingual` 校验中英文说明。模拟器命令仅供显式调用，运行时可能打开窗口。[仓库开发约定](./AGENTS.md)

### 4. 使用芽芽智能助手

孕期首页的「问芽芽」在日期右侧，回看其他日期时会和「回今天」同时显示。点开后沿用当前孕期的会话和已存草稿，日期跟随所选日。已开通且启用芽芽的关爱视角可询问已共享的安排。照护者关闭个人使用开关后，点「芽芽已关闭」可前往偏好设置。

1. 在宝宝首页或关爱视角的「近况」状态卡右上角点「问芽芽」，即可继续当前对话。空白草稿会预填可修改的推荐问题，按时段轮换，最近 24 小时记过 ≥37.3℃ 体温时优先提示。中间「＋」的「语音与文字」里也有「拿不准？问芽芽」。首页智能预测详情面板的「芽芽解读」、趋势页的「芽芽解读」和月子餐页的「AI识餐」分别打开作息预测、生长和饮食主题的新对话。新建家庭默认关闭 AI 权限，需由管理员在 `/admin` 后台为 8 位家庭码开放权限；尚未开通时，助手页面展示「芽芽 AI 待开通」提示卡，支持一键复制家庭码与「我已开通，刷新状态」，同时日常照护记录与家庭相册同步不受影响。开通后，宝宝摘要显示实足月龄，瓶喂奶量、亲喂时长、便尿次数和睡眠只展示今天已记录的项目，多宝宝家庭可点名字切换。
2. 点输入框上方的模型胶囊，可选 DeepSeek V4.1 Flash、GLM-5.3-Flash、GLM-5.4、Kimi K3、Kimi K3.1 Pro、Kimi K3.2 Flash、MiniMax M4 或 MiniMax M3.1 Flash；点「思考」胶囊可在四档思考强度（关／低／中／高，默认「中」）之间切换；点「播报」胶囊可开启或关闭回复自动朗读（默认关闭，避免夜间惊醒宝宝），本机会记住三项偏好。
3. 可以输入问题、点左侧麦克风切换按住说话或点按说话（支持一键「转文字」回填编辑框或取消录音）、附上最多三张照片，也可以拍便便或产后餐盘、编辑一句话速记示例，或点选今日作息复盘。输入栏精准跟随系统键盘高度，避免双重安全区留白，弹起键盘自动滚至最新消息，点按对话区域即可收起键盘。模型思考期间界面仅展示轻快刷新的「思考中」字符提示而不展开原始英文思考文本，回答完成后默认折叠为「已思考完成」，点按仍可查看详情。回复中途可停止或就地重试。
4. 回复下方的标签显示本次回答的模型。可点「朗读／停止」收听任意已完成回复的语音播报，复制排版好的回复，点追问继续，或核对建议卡片的日期、时间与详情后逐张或全部记入手记。「历史」可以恢复本机为这个宝宝保存的对话，「新对话」另开一段。[产品设计](./docs/ai-assistant-v2.md)

## 核心功能与命令

### 核心模块说明

小程序保留八个原生页面和五个注册主页签（`home`、`trends`、`moments`、`meals`、`mine`）。**照护视角**显示 **今天 · 记录 · ＋ · 家庭 · 我的**。点 ＋ 在原页记录，关闭后保留分区。**关爱视角**保留 **近况 · 相册 · 我的**。单独的物品登记页仍可用于配方奶登记回跳，亲喂与吸奶、芽芽都有独立页面。

「今天」直接展示当前档案的日常记录，日期和「问芽芽」并排放在档案栏下方。育儿期点「＋」或「更多…」可以记吸奶，也能在「给自己记」中填写恢复感受和个人饮水。后两项仅本人可见，点「记录 → 日历」可回看或修改。安排分工和写交班留言请到「家庭 → 任务」。

### 从孕期到出生

- 新建孕期或在「我的 → 档案 → 校正预产期」中勾选「按末次月经推算预产期」，日历会直接展开。选择末次月经第一天，用「−」「＋」调整平时的周期。默认 28 天，可选 20 至 44 天。每调一天，预产期、孕周和倒计时都会同步更新。已有医生核定日期时请以该日期为准，取消勾选即可恢复手动日期。末次月经日期和周期天数仅用于当前表单，家人可见的是确认后的预产期和小名。[推算依据](./docs/design/README.md#孕期建档与校正预产期)
- 在「我的 → 档案」中添加孕期，或在页头切换孕期与已出生的宝宝。孕期档案本人在照护视角的「今天」能看到孕周、下次产检和最近记录。点预约可做就诊准备，检查后切换到「记录结果」。点「全部记录项」填写身体测量，记录下方可以直接打开「就诊问题」和「家庭分工」。用「记录 → 日历」按月、按周查找、筛选、补记和更正，点趋势数据可回看原日。校正预产期会重算孕周，已记日期保持不变。
- 「今天 → 看计划」或「记录 → 产检」会根据预产期自动显示[孕周产检提醒](./docs/design/screens/prenatal-plan.jpg)。本人无需先填预约就能看到当前和下一阶段的检查、对应日期和准备事项。点「查看全孕期」可浏览 11 项参考。日历会显示所选日期的产检参考。医院约好后，从对应项目点「记预约」并确认，状态才会更新。[参考依据和适用范围](./docs/design/README.md#孕周产检提醒)
- 在「今天」点「记饮食」，填入整餐热量即可保存。也可以直接拍照留存、查食物选份量，或在开启芽芽后主动识别并核对。点时间可补记，餐名和备注按需展开。点已保存的记录就能原地修改，也可在日历选一天，点「＋」补记。
- 首页还可直接记体重、饮水、运动和胎动。胎动和宫缩计时收起后可以从首页继续。「饮食与运动」分别统计本人饮水和家庭饮水。
- 体重、血压、胎动、宫缩、私人手记和产检原件由本人管理。产检可单独分享日程和准备事项。归档和预约复诊分别确认，可改期或撤回共享。提醒仅在小程序内显示，不代挂号，也不发送微信通知。
- 在「家庭」管理任务、待产包、物品、饮食与相册。出生后可明确绑定一件纸尿裤，按实际换片扣减，编辑不多扣，删除还原已扣的数量。交班草稿仅本人可见，确认更新后家人才能读取留言。
- 从「我的 → 档案 → 宝宝出生啦」确认实际出生资料。预产期经过不会自动切换。新生儿从零条照护开始，已有家庭成员、相册、待产包和物品保留，孕期资料可以回看。
- 家庭开通芽芽后，在「我的 → 偏好」控制个人使用、历史和本人资料引用。速记卡可选择、核对和改量。整理新产检单需要主动选图。同期瓶喂解读可按日期查看来源，儿保摘要由本人决定是否复制。
- 孕期本人在照护视角开启「允许引用本人近期测量」后，可点「芽芽 → 查产检」，或在已归档的产检详情点「让芽芽帮我看」。可按日期提问，一次最多对比三次结果。发送前核对日期、记录和是否附上原图。点回复下方的来源可核对原文和原图。此轮只读，不带入或写入云端对话历史。开启本机历史后，回复中可能包含报告内容。看到未加密提示时请仅用虚构资料测试。
- 升级服务时，按顺序应用 [档案迁移](./cloudbase/migrations/20261223090000_care_targets.sql) 和 [会话迁移](./cloudbase/migrations/20261223100000_care_dialogs.sql)，再更新 Rust 服务和小程序。私人记录独立于家庭快照。单份原件上限 5 MiB，保存在 PostgreSQL，读取需要本人的 60 秒一次性凭证。未配置云服务仍可手动记录。

| 模块 | 代码入口 | 核心交互控件与联动能力 |
| --- | --- | --- |
| 家庭空间与云隔离 | [miniprogram/utils/family.js](./miniprogram/utils/family.js)、[miniprogram/utils/cloud.js](./miniprogram/utils/cloud.js)、[cloudbase/migrations/](./cloudbase/migrations) | 家人可分享随机生成的 8 位字母数字家庭码或转发微信邀请卡片。祖辈默认开启大字版与「关爱视角」，父母、月嫂等其他身份默认开启标准字号与「照护视角」，视角（`viewMode`）与字号（`large`）支持独立调整。触感震动默认开启，瓶喂快捷奶量为 120 ml，时间线默认显示「全部」。时间线标注记录人，家庭数据通过 CloudBase PostgreSQL RPC 乐观合并同步。 |
| 日常记录与关爱近况 | [miniprogram/pages/home/index.js](./miniprogram/pages/home/index.js)、[miniprogram/utils/forecast.js](./miniprogram/utils/forecast.js)、[miniprogram/utils/viewer.js](./miniprogram/utils/viewer.js) | **照护视角**：「今天」页（上次喂养、日期切换、4 格数据——「瓶喂」卡单独统计摄入量并在有吸奶记录时显示 `吸 X ml` 副标与专用「母乳吸出」汇总行展示吸出 ml、时长与次数，点开「奶量与吸奶」明细卡并列查看并支持「＋ 记吸奶」/「＋ 记瓶喂」，右上角「问芽芽」胶囊，以及有近期记录时显示的「下次喂奶 ~HH:MM（窗口）›」，点开本机零延迟智能预测详情面板：基于近 14 天记录加权推算并自动排除吸奶器场次的昼夜喂养间隔、下次喂奶参考时段、单次瓶喂区间、非目标型近期奶量参考与时刻预估、24 小时环形平滑排便高发时段、每日多次／每日规律／隔日攒肚型识别及喂奶后胃结肠反射提示，当天每分钟静默刷新），计时条紧随其下；快速记录精简为 亲喂／瓶喂／换尿布／睡眠 4 个（「换尿布」点开再选大便或小便）加「更多…」（在类型网格与语音文字之间切换）；紧跟在快速记录下方是一行「成长记录 · N 条 ›」加「＋」；时间线计数改为纯文字、筛选精简为 4 个且可换行，默认显示最近 5 条并支持「展开全部 · 共 N 条」；亲喂入口、5–500 ml 瓶喂滑块/步进器（配方奶支持库存自动扣减回退，瓶喂母乳支持选填左侧／右侧），排便 7 色圆点（含胆道闭锁与果冻血便预警）、照片毛玻璃隐私开关及无预设性状快捷记、湿尿片计数、洗澡水温与日常护理标签、睡眠计时与补记时长预览、无默认临床值编造的打针疫苗/体温（含 `<3月龄 ≥38℃` 急诊强提示）/补剂录入、身长/体重/头围步进录入与自然语言速记。**关爱视角**：状态卡置顶（一句话近况与「进行中」角标、按次数的简明总结且不显示数据格与 ml、整宽「听今日播报」大按钮、未开通 AI 时隐藏的「问芽芽」胶囊）、「新照片」条（最新一条动态与「新」角标）、默认 3 条且行不可点的只读今日动态（可「展开全部」），以及点开查看详情的一行体重与下一针摘要（隐藏删除/编辑按钮与私密便便图）；播报与顶栏的月龄口径统一。日常、趋势和月子餐共享日期，支持前后切换及一键回今天 |
| 成长相册与照片墙 | [成长记录页](./miniprogram/pages/moments/index.js) | 从「家庭 → 相册」、关爱视角的「相册」或首页进入。支持在按时间倒序的「日记流」与按月聚合的「照片墙」之间切换，点击任意照片可全相册连翻预览。每条可写最多 1000 字、添加最多 9 张照片或选择里程碑标签；内置基于 CRDT 独立同步的家人点赞（`♥`）与留言（支持一键暖心快捷短语，以及最长 60 秒的微信式**语音留言**：按住说话松手发送或轻点开始／再点发送，语音气泡点按即播并随家庭媒体目录同步），关爱视角允许长辈上传新照片并仅保护本人所发内容的编辑／删除权限。 |
| 亲喂与吸奶 | [miniprogram/pages/nursing/index.js](./miniprogram/pages/nursing/index.js) | 换侧会保存刚喂完的一侧，另一侧从 `00:00` 开始。左侧喂 10 秒、右侧喂 15 秒，会生成两条记录。当天明细显示次数和左右侧累计时长。点左侧或右侧即可开始。暂停保留时长。重计、放弃和单侧吸奶器换侧均需确认。吸奶器换侧会保留奶量并重新计时。可手动补记 1–45 分钟、选择过去的日期，也可在当天明细里编辑记录或确认删除。 |
| 趋势儿保 | [miniprogram/pages/trends/index.js](./miniprogram/pages/trends/index.js) | 单行日期切换与「芽芽解读」紧凑工具栏直连今日 24 小时分布条（将喝奶与独立「吸奶」轨道分开展示时间与奶量／时长，当天叠加喝奶与便尿虚框智能预测标记、图例、2×2 今日摘要网格并列展示瓶喂摄入与母乳吸出量／时长／次数，以及「智能节律与奶量预测」摘要面板）、7 日柱状图（新增独立「吸奶ml」指标并与「奶量ml」分开统计，附 7 日累计与单日并列明细）、按性别区分的 WHO `P3`/`P50`/`P97` 生长发育曲线（`Canvas 2D` 与矢量双渲染，支持早产纠正月龄切换）、0–12 月龄疫苗接种核对本，以及儿科问诊一页纸摘要卡一键复制 |
| 饮食与运动 | [miniprogram/pages/meals/index.js](./miniprogram/pages/meals/index.js) | 「家庭 → 饮食」可记照片、份量、热量、运动和步数，查看 7 天或 30 天趋势。展开家庭餐单可使用六餐、饮水、分娩方式、产后阶段、月子搭配和敏源关联等功能。 |
| 物品登记（支持京东） | [miniprogram/pages/inventory/index.js](./miniprogram/pages/inventory/index.js)、[miniprogram/utils/inventory-page.js](./miniprogram/utils/inventory-page.js) | 从「家庭 → 物品」直达（保留独立子页面用于配方奶登记回跳）。单行搜索框与「＋ 登记」紧凑操作栏直连八大母婴、看护与孕产月子品类（奶粉、纸尿裤、喂养器具、洗护医药、衣物床品、出行大件、洗浴日用、玩具早教），内置 92 项常用预设、`52码`–`90码` 衣物尺码标记、非奶粉智能回退，以及消耗品与耐用品智能区分（看护摄像机、恒温壶、推车、澡盆、连体衣等单件耐用品展示在用状态与件数步进，绝不误报余量不足）。支持单条及多链接批量智能导入（换行或空格粘贴多条京东、淘宝、拼多多链接或 SKU 时并发解析标题、预览明细，识别中也可逐行移除，并一键批量保存），京东商品可跳转官方小程序（`wx91d27dbf599dff74`），并提供奶粉开罐倒计时与体重联动纸尿裤升码提示 |
| 我的与设置 | [miniprogram/pages/mine/index.js](./miniprogram/pages/mine/index.js)、[miniprogram/utils/version.js](./miniprogram/utils/version.js) | 内联家庭空间与照护身份卡片（实时云同步状态徽章、待传记录与图片计数、错误分类说明与「立即重试」、8 位家庭码复制与微信转发邀请、多家庭切换、输入家庭码加入与新建独立家庭）、多宝宝档案切换与增删改、即点即生效的使用视角切换（「照护视角」／「关爱视角」，关爱视角自动精简录入类偏好）与个性化偏好（标准／长辈字号、触感震动、`90`–`180 ml` 瓶喂快捷奶量、默认时间线筛选、与助手互通的芽芽语音自动播报），以及版本与环境徽章（`v1.5.31` 与正式版／体验版／开发版实时标识）、WHO 非医疗健康参考说明与原生隐私保护指引查看 |

### 浏览手记日历

月历固定为六行，切换月份时按钮位置保持不变。点月份可直接选 1 至 12 月，点年份可按每页 12 年查找，再选月份。表单里点具体日期或「今天」才会填入日期，点「返回」可取消本次年月选择。「记录 → 日历」和「趋势」也可这样跳转。

点日常照护或饮食页的日期可打开手记日历。月汇总展示记录天数、喂养总量、有睡眠记录日的平均睡眠时长，以及成长和月子餐记录数。日期下的圆点标明喂养、便尿、睡眠，以及成长、照护或餐饮。点日期可预览宝宝日龄与当天明细，再点一次或点「查看这一天」即可打开当天手记。表单内可就地展开同款日历。

每条手记计入记录开始的日期。每个已填餐位计一条，当天有饮水也计一条。跨夜睡眠按实际日期拆分时长，暂停时段不计入睡眠。

### 个人饮食与运动

从「家庭 → 饮食」进入。孕期档案本人也可点「今天 → 饮食与运动」。同一时间或同一餐名可以记多笔。可以只存照片、直接填整餐热量，也能逐项挑选食物和调整份量。填写整餐热量后按整餐统计，清空即可恢复明细合计。未知数值显示待补。摄入和活动消耗分开统计。7 天和 30 天的均值会排除所选指标缺失或待补的日期。

**选择食物**　在「记饮食」点最近吃过的食物，或进入[带图食物库](./docs/design/screens/food-overview.jpg)。可以按分类浏览，也可以跨分类搜索。点右侧「＋」连续添加，点对勾移除，点名称调整份量。选完点「核对这餐」，确认后再保存记录。

内置的 2,254 项食物都能[离线看图](./docs/design/screens/food-photos.jpg)。图库包含 933 张 AI 生成的写实示意图，外观相近的品种和规格会共用图片。每张缩略图都直接内置在小程序里，无需联网下载或现场裁切。单张加载失败时，仅该图切换为[内置插画](./docs/design/screens/food-fallback.jpg)或餐碗图标，仍可继续选餐和调整份量。记录时请核对食物名称和份量，配图不参与营养计算。

**我的食物**　点「＋ 自建」填写名称和一份的重量或容量，照片与每 100 克或毫升的热量选填。可以仅存入库，也可同时加入这餐的草稿。在「我的食物」点铅笔可编辑或移除。模板和照片只留在本机，按家庭、成员和档案隔离，修改不影响已保存的饮食。清除本机数据可能会丢失模板。

个人新增记录和照片按成员、档案隔离，孕期档案仅本人可以记录。原有家庭餐单和饮水继续共享。在家庭餐单上补充个人份量只计一次，原餐单保留。离线表含来自 [TFDA](https://data.gov.tw/dataset/8543) 与 [USDA](https://fdc.nal.usda.gov/download-datasets/) 的 2,120 个食物名称。常用份量换算、照片识别和按体重估算的运动消耗均为参考值。

启用芽芽后，可用餐盘照片、包装营养表、运动截图或文字生成草稿。语音先转写，核对后再保存。开启同步前，在原有孕期与照护迁移之后应用[个人手记迁移](./cloudbase/migrations/20261223230000_private_wellness.sql)，再依次更新服务端和小程序。自托管网关可复用微信登录配置读取微信运动，真机测试前需在微信后台核对接口权限和隐私声明。每次由用户主动读取，确认后只保存所选日期的总步数。也可以直接手填。

### 家庭六餐与吸出奶量

家庭餐食选择器覆盖十类共 254 项中式家常与月子餐食物，每项都有独立缩略图，与个人食物库保持一致。可按名称、地域别名、功效标签或拼音首字母搜索，一键套用按餐段推荐的月子搭配，从「最近常吃」选择，或一键直接添加任意自定义菜名。空餐位的「沿用昨日」会复制昨天同一餐位的食物。目录食物在小程序端与 Rust 服务端同步用于五大膳食类别覆盖、蛋白质／铁／钙／膳食纤维估算，以及 48 小时敏源关联分析。[食物目录](./miniprogram/utils/food-catalog.js)

在喂哺页选择「吸奶器」，可按双侧、左侧或右侧记录 5–500 ml 吸出奶量。可实时计时、补记最长 60 分钟的时长，或单记奶量。手记（首页「今日卡」与「奶量与吸奶」并列明细、趋势 24 小时独立「吸奶」轨道与 7 日「吸奶ml」柱状图、日历月／日汇总以及儿科问诊卡）和助手（`pumpedMl`、`pumpedMinutes`、`pumpedCount`）均将母乳吸出量、吸奶时长与次数与宝宝瓶喂摄入分开汇总，避免同一瓶奶吸出后再瓶喂被重复计算；亲喂统计分钟数，宝宝实际喝下的奶量通过瓶喂记录。[喂哺页面](./miniprogram/pages/nursing/index.js)

### 使用芽芽智能助手

小程序通过 `wx.request` 访问已列入微信合法域名的云托管 OpenAPI，服务地址为 `https://<your-env-id>.api.tcloudbasegateway.com/v1/cloudrun/anxinya-harness`。对话、流式对话、长轮询流式任务、语音识别与语音合成分别向该地址下的 `/api/v1/chat`、`/api/v1/chat/stream`、`/api/v1/chat/jobs`（含 `GET /api/v1/chat/jobs/{id}` 与 `POST /api/v1/chat/jobs/{id}/cancel`）、`/api/v1/speech/asr` 与 `/api/v1/speech/tts` 发送请求。对话请求携带 `Authorization: Bearer <wechat_jwt>`、`familyCode`、`sessionId`、`activeBabyId`、`day`、`message`、`images` 和可选的单宝宝本机草稿；语音请求复用同一微信身份与家庭权限门禁，由服务端通过 `/admin` 统一托管的 MiniMax 供应商（`asr-1.0` 与 64 kbps `t2a_v2`，默认使用 `speech-2.8-turbo` 模型与「班味女社畜（`Chinese_worker_female`）」自然原速音色，支持后台音色库拉取与在线试听、自动回退及 HTTPS 中文 MP3 兜底）完成识别与合成，并在小程序端通过 `wx.setInnerAudioOption` 保障 iOS 静音开关开启时扬声器正常播报，客户端零密钥零额外配置。[云托管 HTTP API 访问文档](https://docs.cloudbase.net/run/develop/access/sdk-api)

打开助手时，小程序会在后台向同一服务发送 `GET /health` 唤醒实例，45 秒内最多一次。首次启动后立即发送消息时，助手会等待家庭同步，以便先登记成员身份。网关返回 HTTP 503 或 `SERVICE_NOT_READY` 时，助手会等待 1.2 秒再试一次。遇到 401 时会刷新一次令牌。超时或连接中断时，原问题、附图和部分回复会保留在同一轮对话中，方便手动重试。

对话接口与 `/api/v1/admin/playground*` 均接受可选字段 `provider`、`model`、`thinkingEffort`（`off`｜`low`｜`medium`｜`high`，默认 `medium`）及兼容旧版的布尔字段 `thinking`。服务端按平台已启用的供应商和模型路由：Anthropic 协议将 `low`／`medium`／`high` 映射为 `budget_tokens`（`1024`／`4096`／`12000`），OpenAI 兼容协议发送 `reasoning_effort`（DeepSeek、GLM 与 Kimi 同时携带 `thinking`，并同时兼容上游返回的 `reasoning_content` 与 `reasoning` 字段）。若上游模型对可选思考参数返回 HTTP 400，服务端会先剥离 `reasoning_effort` 再剥离其余思考参数并自动重试。设为 `off` 时不请求上游思考预算，并在流式输出中屏蔽思考片段。

在 HTTPS 网关与开发者工具中，小程序首次对话即请求分块 SSE，iOS 真机也走同一路径；遇到缓冲时直接解析本次请求返回的 SSE 或 JSON。在真机访问明文 `http://` 自托管网关，或遇到 `enableChunked` 首包前被 Cronet／运行环境拒接时，小程序会自动切换为基于游标的 HTTP 长轮询任务（`/api/v1/chat/jobs`，点「停止」会调用 `/cancel`，遇到未升级旧服务端返回 404/405/501 时自动回退至 `POST /api/v1/chat`），依然实时呈现思考与正文输出。`status.stage` 可取 `journal`、`photo`、`thinking` 或 `writing`。`reasoning.text` 传递已脱敏的思考内容，`delta.text` 传递正文增量。`done` 返回 `message`、`sessionId`、`provider`、`model`、`proposedActions` 和可选的 `followUps`。连接旧服务时仍可接收答复，由本机按主题补上追问。

启用历史时，本机按家庭、成员、阶段、档案和授权范围分开保存，每组最多 20 段对话，每段最多 32 条消息，每组历史上限 256 KiB。旧会话无法核实归属时不会自动展示。照片只保留本机引用，失效后须重选。新会话不写入家庭共享记忆。删除本机对话不删除已确认的手记或服务端会话。

模型调用前，家庭 RPC 会核验调用者身份、家庭成员关系及家庭级 AI 开关（`ai_enabled`，默认 `false`）。使用匿名令牌、身份缺失或身份无效时返回 401 `WECHAT_AUTH_REQUIRED`，非成员返回 403 `FAMILY_FORBIDDEN`，尚未开放 AI 权限的家庭返回 403 `AI_NOT_ENABLED`（不影响日常手记同步与家庭相册上传）。运营者可在 `/admin` 后台一键开放或关闭各家庭的 AI 权限（`PUT /api/v1/admin/families/{code}/ai-access`）。在请求上游模型前，确定性儿科安全分诊模块（`harness/src/triage.rs`）会先评估提问文本与手记活跃记录中的危险信号（`<3月龄 ≥38℃` 发热、灰白陶土便、血丝／粘液血丝便、暗红果冻便以及呼吸／意识异常），在回复首行权威前置 `> 就医提醒`，并在上游模型或流式通道异常时立即返回兜底就医指引。本轮选定的对话模型读取当前宝宝的近期照护（喂养与排便投影近 14 天以对齐 `forecast.js`，其余日常记录保留近 7 天）、六餐、生长测量、成长记录的文字和标签，以及八大品类库存，同时 `baby_context_analyze` 输出确定性的近 14 天喂奶参考时段、单次与近期全天奶量参考及 24 小时排便节律统计，并在建议中强调优先按需喂养。对话模型仅支持文本时，由视觉模型读取附图。建议卡片支持带文字与标签的成长记录，以及餐食、生长测量、亲喂与吸奶、瓶喂、睡眠、排便、排尿、护理、健康和库存，由照护人确认后入账。可以只记配方奶喂养量，选定关联奶粉后也会更新库存。[助手页面](./miniprogram/pages/agent/index.js)

家庭对话历史、`USER.md`、`MEMORY.md`、历史检索和反思修订均按已验证的家庭隔离，可跨设备与云托管副本使用。后端校验本轮对话模型，需要时查找配置的视觉模型，运营者在密码保护的控制台管理全局提示词与 `SKILL.md`。[Rust 服务](./harness)

### 写成长记录

首页「成长记录」卡片展示当前宝宝最新一条记录的文字、日期和里程碑标签，并显示最近的最多四张照片。第四张照片的角标显示其余照片数。点缩略图可按原顺序翻看该条记录的照片，点卡片可打开相册。当天时间线也直接显示缩略图。已同步照片的链接按家庭缓存在本机，有效期内重新打开小程序即可使用。

点首页成长记录卡片的「＋ 写记录」打开编辑框。照片可以分次添加、逐张移除，保存后可从相册或时间线编辑。离线时照片保存在本机，所有照片上传到家庭私有存储后，家人即可按原顺序查看整组照片。删除记录前会请你确认。芽芽可以读取里程碑文字和标签，照护人可在聊天时主动附上想讨论的照片。[成长记录页](./miniprogram/pages/moments/index.js)

### 记录生长测量

点首页的日龄标签可打开宝宝档案。记录维生素 D3 时，打开「打针健康」并选择「喂补剂/药」。

在「日常记录」打开「生长测量」。在家称重可点「仅记体重」，体检时可点「三项全记」，也可以分别点选体重、身长和头围。有历史记录时，每项控件会将截至本次记录时间最近一次测得的值显示为未确认参考（「参考上次」，支持一键「确认沿用」），或留空等待手动滑动确认后保存。点开时间线上的记录即可增减测量项目，只有已确认的字段（`weight`、`length`、`head`）才会保存并同步。首页「生长测量」的加号会打开录入抽屉由照护人确认或修改数值，不会静默重复上一条记录。

语音速记会将时间点与数量单位分开识别（如「8点喝奶120毫升」「喝奶85毫升」），支持中文小数体温（如「38度5」），也支持「体重10.4斤」（换算为 5.2 公斤）和「体重5.2 身长58」（5.2 公斤、58 厘米）等说法，且不编造未提及的测量值或便便性状；缺项或超常规数值会在抽屉内给出复核提示。每条 WHO 曲线只显示实际测过该项目的记录，点曲线下方的「＋ 仅记体重」等按钮就能单独记录该项。儿科问诊卡逐条列出实测值。纸尿裤升码提示始终取最近一次实测体重，之后单独记录身长或头围也能继续提醒。

在「趋势儿保 → WHO生长曲线」可选 1 周、1 月、3 月、6 月或 12 月。周视图截至所选日期，出生当天展示完整一周。宝宝日龄在 30 天以内时，月视图展示首月，之后展示截至所选日期的最近 30 天。点曲线上的测量点，或用「上一点」「下一点」逐条查看实测值、日期、时间、日龄和较上次的变化。详情卡按 WHO 月龄表线性插值显示同龄 P3–P97 范围和 P50 中位数，点「编辑」即可修改该条记录。

### 命令行脚本与环境变量

| 命令 | 说明 |
| --- | --- |
| `npm run verify` | 依次执行 `npm run check:mp` 与 `npm test` 全量校验 |
| `npm run harness:test` | 运行 Rust 单元测试与集成测试 |
| `npm run harness:serve` | 构建并按 CloudBase 环境变量启动发布版。使用 `-- --bind 127.0.0.1:9000 --data-dir <dir>` 可在本机独立调试 |
| `npm run check:mp` | 通过 [scripts/check-mp.mjs](./scripts/check-mp.mjs) 校验小程序与云函数结构、页面与组件注册、WXML/WXSS 语法、事件绑定、`< 2 MiB` 主包体积红线，并调用官方 `wcc`/`wcsc` 编译器实测编译 |
| `npm test` | 使用 `node --test` 运行助手对话与手记卡片、页面交互、CloudBase PostgreSQL 与家庭权限隔离、双人并发合并、京东解析与异常恢复测试 |
| `npm run prepare` | 首次使用时从模板生成客户端配置，保留已有的本机设置 |
| `npm run upload:mp -- [-v <版本号>] [-d <版本说明>]` | 使用本机 AppID 和客户端配置上传体验版（未传 `-v` 时默认读取 [miniprogram/utils/version.js](./miniprogram/utils/version.js) 中的 `APP_VERSION`） |
| `npm run devtools:open` | 通过 CLI 自动在微信开发者工具中打开本项目（[scripts/devtools.mjs](./scripts/devtools.mjs)） |
| `node scripts/devtools.mjs calendar` | 使用内存手记，在 390 px 模拟器下用标准与长辈字号检查翻月、活动圆点、每日与每月摘要和布局，结束时回到今天。 |
| `node scripts/devtools.mjs growth-moments` | 使用内存手记，在 390 px 模拟器下用两种字号检查滚动后选中测量点、首页卡片、时间线与相册的照片尺寸，以及页面横向溢出。 |
| `node scripts/devtools.mjs agent` | 在 390 px 模拟器下用标准与长辈字号检查助手标题、六种模型、思考强度选择器与横向溢出，结束后恢复模拟器偏好。 |
| `npm run devtools:e2e` | 验证家庭同步、邀请、照护记录、京东导入、五个页签和 254 项餐食图鉴。在 390 px 模拟器下用两种字号验证四个场景、真实网关回复、历史恢复、跨页入口与临时手记的批量入账。 |
| `npm run cloud:deploy -- <环境ID>` | 维护旧版原生手记云函数的命令 |

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WECHAT_DEVTOOLS_CLI` | `/Applications/wechatwebdevtools.app/Contents/MacOS/cli` | 自定义微信开发者工具 `cli` 可执行文件路径 |
| `WECHAT_DEVTOOLS_AUTO_PORT` | 日历按构建选择本机端口，全量端到端测试使用 `9421` | 指定开发者工具自动化 WebSocket 端口。工作树、小程序文件和项目配置均匹配时，日历检查复用已运行的模拟器。 |
| `ALLOW_TMP_DEVTOOLS` | 未设置 | 显式设为 `1` 后，可在 `/tmp` 或 `/private/tmp` 下的工作树中运行模拟器命令 |
| `WECHAT_APPID` | 本机私有项目 AppID | 为 `npm run upload:mp` 指定本次上传使用的 AppID |
| `PORT` | `9000` | 在所有网卡监听 HTTP，通过 `serve --bind <address:port>` 可覆盖 |
| `DATABASE_URL` | *（未设置）* | 启用单机自托管模式，通过 TCP 直连 PostgreSQL 17（`postgres://...`），替代 `CLOUDBASE_GATEWAY_URL` 与 `CLOUDBASE_APIKEY` |
| `DATABASE_APP_ROLE` | `anxinya_app` | 自托管事务内通过 `SET LOCAL ROLE` 切换的非超级用户 `NOBYPASSRLS` 数据库角色 |
| `SPROUT_PUBLISHABLE_KEY` | 自托管必填 | 用于 `/auth/v1/*` 微信登录换票请求的公开客户端密钥 |
| `SPROUT_ALLOW_ANON_RPC` | 配置 `WECHAT_APPID` 与 `WECHAT_SECRET` 时默认 `false` | 仅在未配置微信密钥的本机离线联调下设为 `true`；`false` 强制要求 `/v1/rdb/rest/rpc/anxinya_rpc` 携带已验证的微信登录 JWT |
| `SPROUT_JWT_SECRET` | 服务端密钥（`>= 32` 字节） | 自托管模式下签发访问／刷新 JWT 与本地媒体下载链接的独立 HMAC-SHA256 密钥 |
| `SPROUT_MEDIA_DIR` | `/var/lib/sprout/media` | 自托管模式未配置 `SPROUT_COS_*` 时，按家庭隔离存储媒体附件（`<familyCode>/<name>`）的本机目录 |
| `SPROUT_PUBLIC_BASE_URL` | *（取自 `Host`）* | 生成 `fullSignedURL` 时可选指定的对外基准域名（如 `https://sprout.example.com`） |
| `SPROUT_COS_BUCKET` | *（未设置）* | 自托管模式下可选配置的腾讯云私有 COS 存储桶名（`<名称>-<appid>`），启用后附件自动上传至 COS 并下发预签名 HTTPS 下载链接 |
| `SPROUT_COS_REGION` | *（未设置）* | 与 `SPROUT_COS_BUCKET` 配套的 COS 地域（如 `ap-beijing`） |
| `SPROUT_COS_SECRET_ID` | *（未设置）* | 仅授予 COS 数据读写权限的最小权限子账号 `SecretId` |
| `SPROUT_COS_SECRET_KEY` | *（未设置）* | 与 `SPROUT_COS_SECRET_ID` 配套的 `SecretKey` |
| `WECHAT_SECRET` | 服务端密钥 | 与 `WECHAT_APPID` 配套的微信小程序 AppSecret，供 `/auth/v1/provider/token` 调用官方 `jscode2session` |
| `CLOUDBASE_GATEWAY_URL` | CloudBase 模式必填 | PostgreSQL 网关地址 `https://<your-env-id>.api.tcloudbasegateway.com` |
| `CLOUDBASE_PUBLISHABLE_KEY` | CloudBase 模式必填 | 家庭 RPC 使用的公开网关密钥 |
| `CLOUDBASE_APIKEY` | 服务端密钥 | CloudBase 模式下管理平台配置及查看指定家庭时使用的 service-role 密钥 |
| `ANXINYA_MASTER_KEY` | 服务端密钥 | 用于派生 AES-256-GCM 加密密钥，须高熵且稳定 |
| `ANXINYA_ADMIN_PASSWORD` | 服务端密钥 | 控制台密码、管理 API 的 Bearer 凭据及会话签名密钥 |
| `ANXINYA_ADMIN_LOCAL_ONLY` | `false`（`deploy/selfhost/` 默认 `true`） | 对携带反向代理头或非本机回环 `Host` 的 `/admin` 及管理 API 请求返回 HTTP `404`，使后台仅可通过本机 SSH 隧道（`127.0.0.1:9000`）访问 |
| `WECHAT_CLOUD_ENV` | *（空）* | 运行 `npm run cloud:deploy` 时默认使用的微信 `wx.cloud` 环境 ID（未通过命令行参数传入时生效） |

### 单台 Linux 服务器自托管部署

无需改动小程序客户端代码，即可在单台 Linux 服务器上运行 PostgreSQL 17、`anxinya-harness` 与 Caddy：

1. 将 [`deploy/selfhost/.env.example`](./deploy/selfhost/.env.example) 复制为 `deploy/selfhost/.env`，执行 `chmod 600 deploy/selfhost/.env`，填写高强度密钥（`POSTGRES_PASSWORD`、`SPROUT_PUBLISHABLE_KEY`、`SPROUT_JWT_SECRET`、`ANXINYA_MASTER_KEY`、`ANXINYA_ADMIN_PASSWORD`）以及小程序 `WECHAT_APPID` 和 `WECHAT_SECRET`。
2. 启动自托管服务栈：
   ```bash
   docker compose -f deploy/selfhost/docker-compose.yml up -d --build
   ```
   [`init-db.sh`](./deploy/selfhost/init-db.sh) 会自动启用 `pgcrypto`，创建非超级用户 `NOBYPASSRLS` 角色（`anxinya_app`、`anxinya_owner`、`anon`、`authenticated`、`service_role`），按文件名顺序执行 [`cloudbase/migrations/*.sql`](./cloudbase/migrations)，并强制开启 `FORCE ROW LEVEL SECURITY`。PostgreSQL 仅监听本机回环地址 `127.0.0.1:5432`。
3. 域名备案完成前可保留 `SPROUT_DOMAIN=:80` 通过公网 IP 先行验证；域名解析生效后，改为 `SPROUT_DOMAIN=sprout.example.com` 与 `SPROUT_PUBLIC_BASE_URL=https://sprout.example.com`，[`Caddyfile`](./deploy/selfhost/Caddyfile) 会自动申请并续期 Let's Encrypt HTTPS 证书，并以 `flush_interval -1` 无缓冲转发 SSE 流式响应。
4. 在 `miniprogram/config.local.js` 中设置 `envId: 'sprout-selfhost'`、`baseUrl: 'https://sprout.example.com'` 及与 `SPROUT_PUBLISHABLE_KEY` 一致的 `publishableKey`，并在微信公众平台将 `https://sprout.example.com` 加入 `request` 和 `downloadFile` 合法域名。自托管默认将 `anxinya-harness` 绑定在宿主机 `127.0.0.1:9000` 并在 `Caddyfile` 公网入口屏蔽 `/admin`；通过 SSH 隧道（`ssh -L 9000:127.0.0.1:9000 user@server`）访问 `http://127.0.0.1:9000/admin` 即可配置大模型密钥、家庭 AI 权限与成员加入锁。家人到齐后也可直接在小程序「我的」页开启「锁定新成员加入」。

### 部署与管理云托管服务

1. 在自己的 CloudBase 环境中使用 PostgreSQL 17。新数据库按文件名顺序执行 SQL 迁移。已有部署只执行尚未应用的迁移，并保留线上函数原有的令牌哈希前缀，以便继续识别临时家庭身份。[SQL 迁移](./cloudbase/migrations)
2. 执行 `docker build -t anxinya-harness harness` 构建镜像。按上表设置环境变量，部署云托管服务 `anxinya-harness`，容器端口设为 `9000`，为小程序启用云托管 OpenAPI 访问。将环境 HTTPS 域名的 `/admin`、`/api/v1/*` 和 `/health` 路由至同一服务，供浏览器访问。健康检查固定返回 `{"ok":true,"service":"anxinya-harness","runtime":"rust"}`。[Dockerfile](./harness/Dockerfile)
3. 打开 `https://<your-cloudrun-domain>/admin`，登录并填写所用供应商签发的 API 密钥。平台对话和视觉模型均默认使用 Kimi `k3.1-pro`。出厂配置中，用户端可选的八种模型都可直接接收图片。Kimi Code 上旧版选项分别对应 `k3` 和 `k3.1-pro`，新选项直接使用 `k3.2-flash`。MiniMax M4 使用 `MiniMax-M4`。服务端访问 `api.deepseek.com` 时，将对外标识 `deepseek-v4.1-flash` 映射为 `deepseek-v4-flash`。使用原始端点且保留出厂模型列表的旧配置会自动获得新预设。已自定义列表的运营者可按需添加并启用模型 ID。控制台也支持自定义 HTTPS OpenAI／Anthropic 端点、HTTP(S) 出站代理和八个 token 的连通测试。供应商密钥加密保存在 PostgreSQL 中，应妥善备份主密钥。
4. 在控制台编辑提示词、全局技能，回滚技能修订，配置 stdio／HTTP MCP，一键开放或关闭指定家庭的芽芽 AI 权限（`AI 已开放`／`AI 未开放`）及新成员加入锁（`PUT /api/v1/admin/families/{code}/join-lock`），或选择家庭查看记忆、搜索历史与回滚修订。多模态试验区使用临时会话，并支持四档思考强度（关／低／中／高）。外部 MCP 供运营试验区或离线 CLI 使用，消费者工具使用已验证的家庭数据。
5. `POST /api/v1/admin/login` 接收 `{"password":"…"}`（内置防暴力破解滑动窗口限流），返回有效期 12 小时的签名 Cookie，带有 `HttpOnly; SameSite=Strict`，HTTPS 下另有 `Secure`。`GET /api/v1/admin/session` 查询登录状态，`POST /api/v1/admin/logout` 清除 Cookie。自动化管理可携带 `Authorization: Bearer <admin-password>`。更换管理密码会使已有会话失效。

消费者使用公开密钥和调用者的微信 JWT 调用 `anxinya_family_agent_rpc`。平台配置与技能使用 service role 调用 `anxinya_platform_admin_rpc`。运营者选择具体家庭后，使用授权的 `adminOverride` 访问家庭 RPC。开发时显式指定 `--data-dir <dir>` 可使用本机 JSON 存储。旧版本机 SQLite 数据缺少可验证的家庭归属，应单独备份。

## 目录结构

### 家庭身份与离线同步

在自己的 CloudBase 环境中启用官方微信小程序登录方式（`WX_MICRO_APP`，小程序 AppID 为 `<your-wechat-appid>`）。客户端通过 CloudBase Auth（`/auth/v1`），用 `wx.login()` 的一次性登录凭证换取访问令牌（JWT）和刷新令牌。家庭 RPC、媒体上传和获取签名链接都使用该 JWT。客户端按云环境缓存会话，并在令牌到期前两分钟内自动刷新。即使签名的微信 JWT 缺少 `app_metadata.provider`，家庭助手 RPC 也会接受该令牌。[CloudBase PostgreSQL 身份认证](https://docs.cloudbase.net/authentication-v2/auth/auth-pg)

首次微信登录成功前，只要能连上网关，设备就能以 `tcb_` 临时身份同步。微信身份验证成功后，RPC 使用原有的 `clientToken` 将家庭成员关系和创建凭据迁移到微信 `OPENID`。当前选中的家庭、尚未同步的记录和待保存的成员偏好都会保留。此后如果登录服务暂时不可用，仍可在本机编辑手记，恢复后会以已绑定的微信账号重试同步。

```text
.
├── project.config.json            # 小程序与云函数目录配置（miniprogramRoot + cloudfunctionRoot）
├── project.private.config.example.json  # 本机私有微信项目配置的模板
├── package.json                   # 验证、模拟器自动化与云函数部署脚本
├── cloudbase/
│   └── migrations/                # PostgreSQL 17 版本化建表与 SECURITY DEFINER RPC 迁移脚本
├── deploy/
│   └── selfhost/                  # 单机自托管 Docker Compose、Caddyfile、.env.example 与 init-db.sh
├── cloudfunctions/
│   └── anxinya-sync/              # 旧版手记云函数，保留供历史部署维护与回归测试
├── harness/                       # 云托管 Dockerfile、Rust 服务、领域数据、内置技能与 API 测试
├── miniprogram/                   # 小程序客户端发布源码目录（小于 2 MiB）
│   ├── app.js                     # 应用生命周期、分享家庭码捕获与云存储启动引导
│   ├── app.json                   # WebView 渲染器、页面路由、全局组件与自定义 tabBar 配置
│   ├── app.wxss                   # 全局样式、日夜配色引入与长辈大字模式样式
│   ├── custom-tab-bar/            # 五槽对称底栏（今天 · 记录 ·「＋」· 家庭 · 我的）
│   ├── assets/                    # 本地插画、内置食物缩略图与示例图片
│   ├── components/                # calendar-picker、date-field、baby-header、bottom-sheet 及手记录入组件
│   ├── pages/                     # home、trends、meals、inventory、mine 五个页签及 moments、nursing、agent 子页面
│   ├── templates/                 # 共享 WXML 模板（手记、日历、产检、家庭与任务）
│   └── utils/                     # 领域模块（family、family-page、workspace、cloud、store、storage、inventory、records、forecast、trends、who、version）
├── scripts/
│   ├── check-mp.mjs               # 结构完整性、AST、云函数语法、主包体积与官方 WCC/WCSC 编译审计
│   └── devtools.mjs               # 微信开发者工具 CLI 启动、云函数部署与真机模拟器 E2E 脚本
└── tests/                         # 自动化测试（home、forecast、trends-meals、inventory、mine、jd、family-client、family-cloud、audit）
```

## 开发者联调与上线准备

<details>
<summary>开启微信开发者工具服务端口、正式版服务器域名配置与隐私指引声明</summary>

1. **显式运行模拟器检查或上传体验版时，开启开发者工具服务端口。**
   - 打开 `微信开发者工具`（`/Applications/wechatwebdevtools.app`）并扫码登录。
   - 进入 **设置 -> 安全设置**，将 **服务端口** 设为 **开启**。
   - 选择宽度为 390 px 的模拟器。日历定向检查只操作首页日历。全量端到端测试向已部署的云托管助手发送问候语，并检查回复排版、重开历史，并在临时手记中确认两张建议卡片、保存并删除 120 ml 吸奶记录，还会在两种字号下创建、编辑、删除多图成长记录，实测三种相册列数，并检查关闭真实手记的餐食选择器后原选择仍然保留。
   - 剪贴板测试会把示例购物链接复制到模拟器剪贴板，再粘贴到物品草稿中。若出现隐私弹窗，脚本会点微信原生的「同意并继续」按钮。助手照片测试使用小程序自带的图片作为草稿附件。
2. **正式版 `request` 合法域名配置**：
   - 助手与手记共用网关域名 `https://<your-env-id>.api.tcloudbasegateway.com`。请在微信公众平台「开发管理 → 开发设置 → 服务器域名 → `request` 合法域名」中配置该域名。新版服务使用 `POST /api/v1/inventory/jd-page` 在服务端读取允许的京东商品页。部署前可粘贴含标题的分享文案，或手动补充名称。[网关路由](./harness/src/server.rs)
3. **微信公众平台用户隐私保护指引**：
   - 正式提审前，请在公众平台后台「设置 -> 服务内容声明 -> 用户隐私保护指引」中声明相册/相机（`wx.chooseMedia`）、麦克风（`wx.getRecorderManager`）及剪贴板（`wx.getClipboardData` / `wx.setClipboardData`）用途。

</details>

---

## 开源协议

基于 [MIT License](./LICENSE) 开源发布。

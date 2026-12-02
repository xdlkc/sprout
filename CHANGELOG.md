# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Fixed

- Items removed from a batch while JD recognition is running stay out of the preview and the saved batch. Removing every item clears the pending import.
  京东批量识别期间移除的商品不再出现在预览或保存结果中；移除全部商品会清除本次导入。

### Security

- Hardened self-hosted authentication, family join controls, brute-force rate limiting, and `/admin` exposure (`20261202160000_harden_family_join_and_auth.sql`, `harness/src/{security,selfhost,server}.rs`, `deploy/selfhost/`, `miniprogram/pages/mine/`):
  - Disabled anonymous `publishable_key` calls on `/v1/rdb/rest/rpc/anxinya_rpc` by default whenever WeChat credentials are configured (`SPROUT_ALLOW_ANON_RPC=false`), requiring a verified `wx.login` JWT while preserving legacy `tcb_` membership migration upon sign-in.
  - Added per-family new-member join locks (`join_locked` / `setJoinLock` in PostgreSQL & CloudBase sync, **锁定新成员加入** switch in the Mini-Program **Mine** tab and Family Space sheet, plus `PUT /api/v1/admin/families/{code}/join-lock` in `/admin`) so locked families reject outsider `previewFamily` (without leaking baby names or member counts) and `joinFamily` with `FAMILY_LOCKED` while keeping existing members' sync uninterrupted.
  - Added bounded sliding-window rate limiters against 8-character family-code enumeration (`previewFamily` / `joinFamily` by rightmost `X-Forwarded-For` IP and caller identity), WeChat login exchange (`/auth/v1/*`), and `/api/v1/admin/login` password brute-force (`HTTP 429`).
  - Restricted self-hosted `/admin` and management APIs to host loopback (`127.0.0.1:9000` via SSH tunnel, `ANXINYA_ADMIN_LOCAL_ONLY=true`) and blocked `/admin*` / management paths at the Caddy public edge.
  加固自托管身份鉴权、家庭空间加入锁、接口防爆破限流与 `/admin` 后台暴露面（`20261202160000_harden_family_join_and_auth.sql`、`harness/src/{security,selfhost,server}.rs`、`deploy/selfhost/`、`miniprogram/pages/mine/`）：配置微信密钥时默认关闭 `/v1/rdb/rest/rpc/anxinya_rpc` 的 `publishable_key` 匿名调用（`SPROUT_ALLOW_ANON_RPC=false`），强制校验真实 `wx.login` JWT 并保留登录后对历史 `tcb_` 成员关系的自动迁移；新增按家庭管控的「锁定新成员加入」开关（数据库 `join_locked`／`setJoinLock`、小程序「我的」页与家庭面板开关及后台 `PUT /api/v1/admin/families/{code}/join-lock`），锁门后外部人员凭家庭码调用 `previewFamily`（不泄露宝宝昵称与成员数）与 `joinFamily` 均返回 `FAMILY_LOCKED`，不影响已有成员正常同步；为家庭码预览／加入、微信登录换票及 `/api/v1/admin/login` 增加防伪造 `X-Forwarded-For` 的滑动窗口限流；自托管默认将 `/admin` 与管理接口收敛至宿主机回环 `127.0.0.1:9000`（仅限 SSH 隧道访问，`ANXINYA_ADMIN_LOCAL_ONLY=true`）并在 Caddy 公网入口返回 `404`。

### Added

- Smart Care Rhythm & Milk Volume Forecast (`miniprogram/utils/forecast.js`, `pages/home/`, `pages/trends/`, `utils/agent-workbench.js`, `harness/src/{domain,tools,prompts}.rs`): deterministic, offline-instant 14-day recency-weighted prediction of daytime (`06:00–21:59`) and nighttime (`22:00–05:59`) feeding intervals (strictly excluding `吸奶器` breast-pump sessions), next-feed window, single-bottle `ml` range, mixed-feeding `bottleShare` full-day milk intake progress & chronological schedule, circular 24-hour stool peak windows (including cross-midnight `23:00–01:00`), stool pattern classification (`每日多次` / `每日规律` / `隔日/攒肚型`), and post-feed gastrocolic reflex correlation (`常在喂奶后 15–45 分钟内排便`); surfaces a once-per-minute **今日智能预测** card and detail bottom-sheet on Daily Care (with one-tap bottle logging and `scene=forecast` Yaya AI handoff), dashed 24-hour `.block24-forecast` track markers + legend + summary panel on Trends, and structured `forecast` grounding inside `baby_context_analyze` for Yaya AI.
  新增智能喂奶时间、奶量与排便规律预测（`miniprogram/utils/forecast.js`、`pages/home/`、`pages/trends/`、`utils/agent-workbench.js`、`harness/src/{domain,tools,prompts}.rs`）：基于近 14 天照护手记与近因权重本机零延迟推算白天（`06:00–21:59`）与夜间（`22:00–05:59`）喂养间隔（严格排除「吸奶器」记录）、下次喂奶参考时段、单次瓶喂毫升区间、兼顾纯母乳／混合喂养 `bottleShare` 的全天预计奶量进度与时刻预估、支持跨零点（`23:00–01:00`）平滑的 24 小时排便高发时段、排便类型识别（`每日多次`／`每日规律`／`隔日/攒肚型`）及喂奶后胃结肠反射关联提示；在日常首页提供每分钟静默刷新的「今日智能预测」卡片与详情抽屉（直达「去记喂奶」与 `scene=forecast`「芽芽解读」），在趋势页今日 24 小时分布轨道叠加虚框预测标记、图例与「智能节律与奶量预测」摘要面板，并在服务端 `baby_context_analyze` 中同步注入结构化 `forecast` 数据以支撑芽芽作息问答并强调优先按需喂养。
- Dedicated **Mine & Settings** tab (`miniprogram/pages/mine/`, `miniprogram/utils/version.js`) and symmetric five-slot bottom navigation (`日常 · 趋势 · [＋] · 后勤 · 我的` in `miniprogram/custom-tab-bar/` and `miniprogram/templates/logistics-switch.wxml`): consolidates Family Space & caregiver identity management (8-character Family Code copy/share, multi-family switching, manual sync, join/create family), inline multi-baby profile switching/editing, instant-apply caregiver preferences (standard/large text, haptics, `90`–`180 ml` quick bottle volume, default timeline filter, and Yaya AI auto-speak synced with the assistant), and version/about metadata (`APP_VERSION` `v1.5.5` with live WeChat `正式版`/`体验版`/`开发版` badge, release highlights, WHO non-diagnostic reference note, and native privacy contract viewer), while **Logistics** (`后勤`) remembers `lastLogisticsTab` and switches instantaneously between Postpartum Meals and Supply Inventory via `wx.switchTab`.
  新增「我的与设置」独立主页签（`miniprogram/pages/mine/`、`miniprogram/utils/version.js`）与对称五槽底部导航栏（`miniprogram/custom-tab-bar/` 与 `miniprogram/templates/logistics-switch.wxml` 中的 `日常 · 趋势 · [＋] · 后勤 · 我的`）：集中承载家庭空间与照护身份管理（8 位家庭码复制与微信转发邀请、多家庭切换、立即同步、输入家庭码加入与新建独立家庭）、多宝宝档案切换与增删改、即点即生效的个性化偏好（标准／长辈字号、触感震动、`90`–`180 ml` 瓶喂快捷奶量、默认时间线筛选、与助手互通的芽芽语音自动播报），以及关于与版本信息（`APP_VERSION` `v1.5.5` 及正式版／体验版／开发版环境徽章、近期版本亮点、WHO 非医疗参考声明与原生隐私保护指引查看）；底栏「后勤」自动记忆上次停留子页并通过顶部分段开关在「月子餐」与「物品登记」间零闪烁秒切。
- End-to-end MiniMax voice input and spoken replies in `芽芽智能助手` (`pages/agent/index`, `miniprogram/utils/recorder.js`, `harness/src/speech.rs`): adds WeChat JWT and family-AI-gated `POST /api/v1/speech/asr` (`asr-1.0` multipart transcription) and `POST /api/v1/speech/tts` (`t2a_v2` Markdown-sanitized MP3 synthesis) using the admin-managed encrypted MiniMax provider in `/admin` (with configurable TTS model and default voice timbre), plus one-handed hold-to-talk / tap-to-speak / speech-to-draft controls, per-reply **朗读 / 停止** playback with bounded local MP3 caching, and a persistent **播报 · 开/关** preference in the Mini-Program.
  「芽芽智能助手」新增端到端 MiniMax 语音提问与语音播报能力（`pages/agent/index`、`miniprogram/utils/recorder.js`、`harness/src/speech.rs`）：复用 `/admin` 后台加密托管的 MiniMax 供应商密钥（支持配置语音合成模型与默认音色），在统一网关下新增受微信 JWT 与家庭 AI 权限保护的 `POST /api/v1/speech/asr`（`asr-1.0` 语音识别）与 `POST /api/v1/speech/tts`（`t2a_v2` 纯文本清洗与 MP3 合成）；小程序端支持按住说话、点按说话、一键「转文字」编辑、单条回复「朗读／停止」（本机环形缓存音频免重复合成）以及本机记忆的「播报 · 开／关」偏好。
- Multi-link batch smart import in Supply Inventory (`pages/inventory/index`): paste multiple JD/Taobao/PDD links, share blocks or SKUs separated by newlines or spaces into the auto-expanding import box, resolve JD product titles concurrently (preferring untruncated embedded `skuName` JSON and filtering JD risk/login/404 placeholder titles), preview parsed brand, name, category, spec × quantity and consumable/durable status with per-row remove buttons, and save the entire batch in one tap (`批量保存 N 件物品`).
  物品登记（`pages/inventory/index`）新增多链接批量智能导入：支持在自适应多行输入框中一次粘贴多条换行或空格分隔的京东／淘宝／拼多多链接、分享文案或 SKU，并发解析京东商品完整标题（优先提取内嵌未截断 `skuName` 并过滤验证页／登录页／下架占位标题），预览品牌、名称、品类、规格 × 数量及消耗品／耐用品属性（支持逐行移除），并可一键「批量保存 N 件物品」。
- Configurable 4-level thinking effort (`off` | `low` | `medium` | `high`, default `medium`) across Mini-Program `芽芽智能助手`, the `/admin` Playground, and Rust `anxinya-harness`: maps to Anthropic `budget_tokens` (`1024` / `4096` / `12000`) and OpenAI-compatible `reasoning_effort` (plus `thinking` for GLM/Kimi), suppresses reasoning SSE chunks when `off`, and automatically strips optional thinking parameters and retries once on upstream HTTP 400 responses.
  小程序「芽芽智能助手」、`/admin` Playground 与 Rust `anxinya-harness` 新增四档可调思考强度（`off`／`low`／`medium`／`high`，默认 `medium`）：映射至 Anthropic `budget_tokens`（`1024`／`4096`／`12000`）与 OpenAI 兼容协议的 `reasoning_effort`（GLM／Kimi 同步携带 `thinking`），关闭时屏蔽思考流片段，并在上游对可选思考参数返回 HTTP 400 时自动剥离重试。
- Per-family admin AI access gate (`ai_enabled`, default `false` in `20261130170000_add_family_ai_access.sql`): enforces HTTP `403 AI_NOT_ENABLED` across CloudBase and Self-Host AI endpoints while keeping journal sync and private family media active, adds `PUT /api/v1/admin/families/{code}/ai-access` and one-click family cards in `/admin`, and surfaces a warm **芽芽 AI 待开通** activation card in the Mini-Program with a copyable 8-character Family Code and live status refresh.
  新增按家庭管控的芽芽 AI 准入开关（`20261130170000_add_family_ai_access.sql` 中 `ai_enabled` 默认 `false`）：CloudBase 与自托管模式的 AI 接口统一返回 HTTP `403 AI_NOT_ENABLED`，同时保持日常手记同步与私有相册上传正常可用；`/admin` 控制台新增 `PUT /api/v1/admin/families/{code}/ai-access` 与家庭卡片一键开关，小程序端展示含可复制 8 位家庭码与状态刷新按钮的「芽芽 AI 待开通」提示卡。
- Expanded Chinese everyday & postpartum (`月子餐`) food catalog to 254 items across 10 shelves (`月子汤饮`, `主食粥面`, `猪牛羊肉`, `禽蛋滋补`, `鱼虾水产`, `豆奶制品`, `时令蔬菜`, `菌菇根茎`, `温和水果`, `坚果加餐`) with compact composable SVG illustrations, pinyin/regional-alias/benefit search, slot-tailored 1-tap meal combos, efficacy filters, a 5-group dietary diversity bar, 1-tap custom dish entry, and full 1:1 nutrient & allergen parity in Rust `domain.rs`.
  月子餐与日常食物图鉴扩容至十类共 254 项，配备轻量组合式 SVG 矢量插画，支持拼音首字母、地域俗称与功效标签检索、按餐段一键套用月子搭配、五大膳食类别覆盖指示及一键添加自定义菜名，并与 Rust `domain.rs` 实现 1:1 营养素及敏源对齐。
- Expanded baby supply inventory to 8 categories (`奶粉`, `纸尿裤`, `喂养器具`, `洗护医药`, `衣物床品`, `出行大件`, `洗浴日用`, `玩具早教`) aligned 1:1 across Mini-Program, AI proposals and JD/Taobao/PDD product parsing, with 78 category presets, `52码`–`90码` clothing size chips, category counts, and smart consumable vs. durable UX so single-unit durables (`1 辆 婴儿推车`, `1 个 婴儿折叠澡盆`, `衣物床品`) display in-use status and quantity steppers without false low-stock warnings.
  物品登记扩展为八大母婴品类（奶粉、纸尿裤、喂养器具、洗护医药、衣物床品、出行大件、洗浴日用、玩具早教），在小程序、AI 建议卡与电商口令解析间 1:1 对齐，内置 78 项分类预设、`52码`–`90码` 衣物尺码选择与分类计数，并智能区分消耗品与耐用品，使婴儿推车、澡盆、衣物等单件耐用品不再误触发低库存提醒。
- Single-server self-hosted mode in `anxinya-harness` (`DATABASE_URL`) and `deploy/selfhost/`: direct PostgreSQL 17 connectivity with transactional `SET LOCAL ROLE` and `request.jwt.claims` RLS enforcement, built-in WeChat Mini-Program `/auth/v1/*` `jscode2session` JWT issuance and refresh rotation, `/v1/rdb/rest/rpc/anxinya_rpc` gateway endpoint, family-scoped HMAC-signed local media storage (`/v1/storages/*`) or optional private Tencent Cloud COS object storage (`SPROUT_COS_*` with V5 pre-signed HTTPS URLs), nested `/v1/cloudrun/anxinya-harness/*` routes for zero-rewrite Mini-Program configuration, and a turnkey Docker Compose + Caddy + `init-db.sh` deployment bundle.
  `anxinya-harness`（`DATABASE_URL`）与 `deploy/selfhost/` 新增单服务器自托管模式：支持通过事务内 `SET LOCAL ROLE` 与 `request.jwt.claims` 强制执行行级安全策略的 PostgreSQL 17 直连、内置微信小程序 `/auth/v1/*` `jscode2session` 登录换票与令牌刷新、`/v1/rdb/rest/rpc/anxinya_rpc` 接口、按家庭鉴权的本机签名媒体存储（`/v1/storages/*`）及可选腾讯云私有 COS 对象存储（`SPROUT_COS_*` V5 预签名 HTTPS 链接）、兼容小程序零改动的 `/v1/cloudrun/anxinya-harness/*` 路由，以及开箱即用的 Docker Compose、Caddy 与 `init-db.sh` 部署套件。
- WHO growth curves now include week and month views. Tap a point or step between readings to see the measurement time, previous-reading change and interpolated WHO reference values.
  WHO 生长曲线新增周视图和月视图。点选或逐条切换测量点，可查看测量时间、较上次的变化及插值得到的同龄 WHO 参考值。
- The Daily Care Growth Moments card shows the latest entry and up to four recent photo thumbnails. Tap a thumbnail to preview that entry’s gallery.
  首页成长记录卡片展示最新一条记录和最多四张近期照片，点缩略图即可预览该条记录的整组照片。
- The Apple Calendar-style journal picker shows monthly totals, activity dots and a selected-day agenda. Caregivers can open a day from the date stepper or timeline and pick dates inline when filling out forms.
  新增 Apple 日历风格的手记日期选择器，可查看月汇总、活动圆点和选中日期的明细。从日期栏或时间线可打开当天手记，填写表单时可就地选日。
- Yaya Assistant shows the baby’s exact age and today’s journal totals, offers four photo and routine scenarios, and streams formatted replies with Stop, Retry, Copy and follow-up questions. Caregivers can resume and delete local threads per family and baby, and confirm several journal cards together. Trends and Meals now open their AI scenes directly from the page title.
  芽芽智能助手展示宝宝实足月龄和今日手记，提供拍照识便、拍餐盘入账、一句话记手记和作息复盘。流式排版回复支持停止、重试、复制和追问。本机按家庭与宝宝恢复、删除对话，可批量确认手记卡。趋势与月子餐页标题旁新增对应场景入口。
- The page title is now Yaya Assistant. Caregivers can choose from six models and toggle live thinking above the message input. The device remembers both choices. Reasoning appears in a collapsible card and completed replies identify the answering model.
  页面标题统一为「芽芽智能助手」。输入框上方可选择六种模型、开关深度思考，本机会记住两项偏好。思考内容在可折叠的卡片中逐步显示，答复下方标明本轮模型。
- The consumer stream adds safe progress stages and optional follow-up questions to the final reply. Older streams and JSON clients remain compatible. JD product-page lookups use the same whitelisted gateway as chat.
  用户端流式接口新增安全进度阶段，最终回复可携带追问。兼容旧版流和 JSON 客户端。京东商品页查询也经过同一白名单网关。

- Growth Moments opens from Daily Care and Quick Entry. Families can save text, up to nine photos or both, browse by milestone, and edit entries from the album or timeline. Offline galleries sync together once all their photos are uploaded. The assistant can read recent milestone text and tags and propose a moment for confirmation.
  首页与快捷添加新增「成长记录」。照护人可单记文字、单放最多 9 张照片，或图文一起保存，按里程碑筛选，从相册或时间线编辑。离线记录在照片全部上传后整组同步。芽芽可读取近期里程碑文字与标签，并生成待照护人确认的成长记录卡。
- The QBB-style meal picker includes 100 individually illustrated SVG foods in eight categories. Search by name, alias or pinyin initials, open frequently eaten foods, enter custom foods, or copy yesterday’s foods into an empty matching meal slot.
  六餐手记新增 QBB 风格食物目录，八类共 100 项，每项都有独立 SVG 插画。支持名称、别名、拼音首字母搜索、「最近常吃」、自定义食物，以及在空餐位点「沿用昨日」复制同餐位食物。
- Breast-pump sessions (`way: "吸奶器"`) record both, left or right sides, 5–500 ml and optional timing up to 60 minutes. The journal and Harness report expressed volume and count separately from direct nursing minutes, feeding count and bottle intake.
  吸奶器可选双侧、左侧或右侧，记录 5–500 ml，支持计时、手动补记最长 60 分钟或单记奶量。手记与 Harness 分别汇总吸出奶量和次数、亲喂分钟数、喂养次数与瓶喂摄入。
- The CloudBase Run Rust service uses shared PostgreSQL 17 for family conversations, memory, recall and guarded reflection. The password-protected `/admin` console manages direct HTTPS Kimi, GLM, MiniMax, DeepSeek and custom providers, chat/vision defaults, prompts, global skills, stdio/HTTP MCP, family inspection and rollback, and a multimodal playground.
  Rust 助手部署在云托管中，共享 PostgreSQL 17 按家庭存储对话、记忆、历史检索与反思。密码保护的 `/admin` 控制台管理 Kimi、GLM、MiniMax、DeepSeek 官方 HTTPS 直连及自定义供应商、对话与视觉模型、提示词、全局技能和 stdio／HTTP MCP，并支持按家庭查看与回滚及多模态试用。
- The Mini-Program assistant authenticates chat with the caregiver’s WeChat JWT. Caregivers can choose a scene-aware starter, attach three photos and confirm individual cards for all eleven journal types.
  小程序助手携带照护人的微信 JWT 发送对话请求。照护人可以点选场景问题、附上最多三张照片，并对十一种手记建议卡片逐张确认入账。

- Growth entries can include any combination of weight, length and head circumference. Caregivers can choose weight only, log directly from a WHO curve, or dictate several measurements together, including weights in jin. Curves and clinic summaries show the measurements taken, and diaper size reminders use the latest recorded weight.
  生长记录可任选体重、身长和头围，也可从 WHO 曲线直接登记，或语音一次输入多项测量（支持斤）。曲线与儿保摘要只显示实际测量值，纸尿裤升码提醒采用最近体重。
- A configured PostgreSQL environment signs in silently with `wx.login()` and the official `WX_MICRO_APP` provider. Family sync and private media use a renewable CloudBase Auth JWT. Family Space shows when WeChat is signed in.
  配好 PostgreSQL 环境后，小程序使用 `wx.login()` 和官方 `WX_MICRO_APP` 身份源静默登录。家庭同步和私有媒体使用可刷新的 CloudBase Auth JWT，家庭空间显示微信登录状态。
- A dedicated Nursing page (`pages/nursing/index`) shows the active side, today’s nursing records and per-side totals in both text sizes. Manual and voice drafts, timeline edits and daily-stat edits open on this page.
  独立喂哺页（`pages/nursing/index`）在两种字号下均显示当前侧、今日记录和分侧合计。手动或语音草稿、时间线和日统计的编辑操作均可进入此页。

- A first-run action converts a sample profile into a real baby, with a choice to clear sample data. Profiles support delivery mode, 16-character nicknames and confirmed deletion. New profiles start in the postpartum stage for their age.
  首次使用可将示例档案改为真实宝宝，并选择是否清空示例。档案支持分娩方式、16 字昵称和删除确认，新宝宝按月龄设置产后阶段。
- Shared date arrows and a return-to-today action on Daily Care, Trends and Meals. Manual sleep entries show their duration and offer four presets.
  日常、趋势和六餐页共用日期箭头及「回到今天」。手动睡眠记录显示时长并提供四种预设。
- Versioned SQL migrations in `cloudbase/migrations/` set up a CloudBase PostgreSQL environment with the atomic `public.anxinya_rpc` function, RLS-protected family tables and private media in the `anxinya` bucket.
  `cloudbase/migrations/` 提供 CloudBase PostgreSQL 的版本化迁移。`public.anxinya_rpc` 提供原子同步，RLS 保护家庭、成员与创建凭据表，私有 `anxinya` 存储桶保存媒体。
- Family isolation using random 8-character uppercase alphanumeric Family Codes (`[A-Z0-9]{8}` with both letters and digits), server-side `OPENID` membership checks, WeChat share-card invites (`?familyCode=XXXXXXXX`), member identity onboarding (`妈妈`/`爸爸`/`奶奶`/`外婆`/`月嫂` + custom nicknames), per-member UI preferences (font size, haptics, quick bottle `ml`, default timeline filter), timeline recorder attribution, and offline-resilient optimistic concurrent merge sync.
  家庭使用同时含大写字母和数字的八位家庭码，由服务端核验 `OPENID` 成员关系。支持微信邀请卡、照护人身份与昵称、个人字号与触感设置、快捷奶量和时间线筛选。时间线显示记录人，离线修改在联网后合并。
- First-class JD.com (`京东`) support in Supply Inventory (`pages/inventory/index`): one-tap clipboard import (`读取剪贴板`), smart parsing for `【京东】` share text, `3.cn`/`u.jd.com`/`item.jd.com` URLs, SKUs, and tokens, short-link redirect SKU resolution (`resolveJdProduct`), `京东` platform badges, and one-tap jump to the official JD WeChat Mini-Program (`wx91d27dbf599dff74`) with copy-link fallback.
  物品登记页（`pages/inventory/index`）支持一键读取剪贴板，识别京东分享文案、短链、商品链接、SKU 和口令。`resolveJdProduct` 解析短链，带京东标记的物品可跳转官方小程序 `wx91d27dbf599dff74`，也可复制链接。
- Native WeChat Mini-Program MVP (`安心芽` / `anxinya`) for 0–12 month infant care with Standard and Elder large-text modes, multi-baby profile isolation, and elevated quick-entry custom tab bar.
  原生微信小程序「安心芽」面向 0–12 月龄宝宝，提供标准与长辈大字模式、独立的多宝宝档案，以及底栏中央快捷记录入口。
- Daily care hub (`pages/home/index`) with eight logging tiles, one-tap tile actions, persistent nursing and sleep timers, formula gram stock deduction/reconciliation, 7-color stool swatches with pediatric alerts and blurred private photos, `<3m` fever urgent warning, and natural-language quick entry.
  日常页（`pages/home/index`）提供八类记录入口、一键快捷操作、亲喂与睡眠计时、奶粉库存扣减与校正、七色便便提示与隐私照片遮挡、三月龄内发热紧急提示及语音速记。
- Trends & clinic page (`pages/trends/index`) with 24-hour distribution lanes, 7-day charts, sex-specific WHO `P3`/`P50`/`P97` growth curves (`Canvas 2D` + SVG fallback) with premature corrected-age switch, 0–12 month immunization checklist, and one-tap clipboard pediatric visit summary card.
  趋势与儿保页（`pages/trends/index`）提供 24 小时分布、七日趋势、分性别 WHO `P3`／`P50`／`P97` 曲线（Canvas 2D 与 SVG）、早产矫正月龄切换、0–12 月龄疫苗清单和一键复制问诊摘要。
- Postpartum meals page (`pages/meals/index`) with delivery-mode & stage dietary guidance, hydration stepper, 6 meal photo/tag slots, live protein/iron/calcium/fiber recalculation, and 48-hour maternal diet to infant symptom correlation.
  月子餐页（`pages/meals/index`）提供分娩方式与产后阶段饮食建议、饮水记录、六餐照片与标签、蛋白质等四项营养估算，以及妈妈饮食与宝宝症状的 48 小时时间关联。
- Supply inventory management with brand presets, 28-day opened-formula countdown, weight-linked diaper size upgrade warning, and stock consume/restock controls.
  物品库存支持品牌预设、奶粉开罐 28 天倒计时、按体重提示纸尿裤升码，以及消耗和补货操作。
- Automated verification & deployment suite (`npm run verify`, `npm run devtools:e2e`, `npm run cloud:deploy`, `scripts/check-mp.mjs`, and `scripts/devtools.mjs`) including official WeChat `wcc`/`wcsc` compilation checks and live WeChat DevTools simulator automation.
  自动化工具包含 `npm run verify`、`npm run devtools:e2e` 与历史部署命令 `npm run cloud:deploy`，覆盖微信官方 `wcc`／`wcsc` 编译与开发者工具模拟器操作。

### Changed

- Slimmed single-line global header (`miniprogram/components/baby-header/`, `miniprogram/app.wxss`) and first-screen toolbars across all main tabs (`pages/home`, `pages/trends`, `pages/meals`, `pages/inventory`, `pages/mine`): aligns `[sprout home mark + active baby & age capsule + single-pill 大字/大字✓ toggle]` on one row beside the WeChat capsule (relocating Family Space to the **Mine** tab and removing duplicate `安心芽` or two-button mode rows), removes redundant `.h1` tab titles (`趋势儿保`, `月子餐`, `物品登记`), and pairs top `[ 月子餐 | 物品登记 ]` segmented switches and single-line `.page-toolbar` rows (date steppers + **芽芽解读** / **AI识餐**, inline search + **＋ 登记**) with zero horizontal overflow at `390px` in both Standard and Elder modes.
  精简全局顶栏（`miniprogram/components/baby-header/`、`miniprogram/app.wxss`）与各主页签首屏工具栏（`pages/home`、`pages/trends`、`pages/meals`、`pages/inventory`、`pages/mine`）：将「嫩芽回首页图标 + 当前宝宝姓名与月龄胶囊 + 单胶囊『大字／大字✓』字号切换」整合为与右上角微信胶囊同行避让的三控件单行顶栏（将家庭空间收敛至底栏「我的」页，去除重复的「安心芽」标题与整排双按钮字号栏），消除「趋势儿保」「月子餐」「物品登记」冗余 `.h1` 页面大标题，并通过顶部 `[ 月子餐 | 物品登记 ]` 分段切换与单行 `.page-toolbar`（日期切换器与「芽芽解读」「AI识餐」、搜索框与「＋ 登记」）在 `390px` 标准与长辈大字模式下实现零横向溢出并大幅上提首屏核心内容。
- **Breaking** for checkouts that used the bundled cloud settings. Run `npm run prepare`, fill in `miniprogram/config.local.js` and set the AppID in `project.private.config.json` to reconnect. Fresh checkouts start with an offline journal. The client supports separate development, trial and release settings. `npm run upload:mp` uses the local AppID for the duration of an upload.
  **原先使用内置云配置的工作区需要迁移。** 运行 `npm run prepare`，填写 `miniprogram/config.local.js`，并在 `project.private.config.json` 中设置 AppID，即可恢复云连接。新检出默认使用离线手记，可分别配置开发版、体验版和正式版。`npm run upload:mp` 仅在上传期间使用本机 AppID。
- Routine verification runs headlessly with `npm test` and `npm run check:mp`. Simulator automation is opt-in and requires `ALLOW_TMP_DEVTOOLS=1` in temporary worktrees.
  日常验证通过 `npm test` 和 `npm run check:mp` 在命令行静默运行。模拟器自动化需显式调用，临时工作树还需设置 `ALLOW_TMP_DEVTOOLS=1`。
- Daily Care’s hero now opens the baby’s profile from the age badge. The adjacent D3 toggle has been removed. Vitamin D3 can be logged under Health.
  首页保留日龄标签作为宝宝档案入口，移除旁边的 D3 开关。维生素 D3 可在健康记录中登记。
- Both GitHub READMEs now use the Sprout (安芽记) name and document the on-demand verification workflow.
  中英文仓库说明统一使用「安芽记 · Sprout」，并记录按功能运行验证的方法。
- **Breaking**: Point assistant clients at CloudRun, sign in to a family, and send its `familyCode` and WeChat Bearer JWT. Configure vendor keys and routes in `/admin`. The explicit `--data-dir` backend uses JSON. Back up legacy SQLite data separately. Apply the follow-up concurrency migration before serving cloud traffic. The Mini-Program preserves journals from older custom environments in local archives.
  **不兼容变更**：客户端改用云托管对话接口，登录家庭并传入 `familyCode` 和微信 Bearer JWT。供应商密钥与模型路由移至 `/admin`。显式指定 `--data-dir` 时使用 JSON 存储，旧版 SQLite 数据应单独备份。接入云端请求前执行后续迁移。旧版自定义环境的手记可在小程序本机归档中打开。

- Joining a family now asks only for the 8-character code, family role and optional display name. Grandparents start with large text and other roles with standard text. Haptics start on, quick bottle feeds use 120 ml and the timeline shows all entries. After joining, members can change these settings under **Family Space → Edit my identity and preferences**.
  加入家庭时只需输入 8 位家庭码、选择家庭身份，显示称呼可选。祖辈默认使用大字版，其他身份使用标准字号。触感震动默认开启，瓶喂快捷奶量为 120 ml，时间线默认显示「全部」。加入后可在「家庭空间」的「修改我的身份与偏好」中调整这些设置。
- On the first verified sign-in, families linked to the provisional device token migrate automatically to the WeChat `OPENID`. The selected family, unsynced records and pending caregiver preferences carry over. A previously bound device keeps edits locally during an authentication outage.
  首次微信验证成功后，临时设备身份所关联的家庭将迁移到微信 `OPENID`，保留选中的家庭、待同步记录和照护人偏好。认证服务暂不可用时，已绑定设备仍可本地编辑。
- Switching nursing sides saves the elapsed time as a separate record and starts the next side at `00:00`, including when the previous side was paused. A zero-time switch, reset or discard creates no record. New feeds suggest the opposite of the last drained side. Existing saved records retain their durations and side totals.
  亲喂换边会单独保存已计时的一侧，另一侧从 `00:00` 开始，暂停后换边同样生效。零时长换边、重置或放弃不会生成记录。新记录建议使用上次排空的另一侧，已有时长与分侧统计保留。

- Inventory folds optional purchase details and shows the remaining-stock unit. Daily quick-add targets are larger, recorded meals offer Edit, and Trends highlights short events and tappable vaccination dates.
  库存页折叠购买信息并显示剩余库存单位。日常快捷操作按钮加大，已记录餐食支持编辑，趋势页突出短时事件和可点选的疫苗日期。
- Press feedback stays anchored while switching text size and tabs. Sliders preview locally during a drag, and navigation and draft choices use silent feedback.
  切换字号和页签时按压反馈保持在原位。拖动滑块就地预览，导航和草稿选择使用静默反馈。

### Fixed

- Yaya Assistant (`miniprogram/utils/cloud.js`, `pages/agent/index.js`, and `anxinya-harness` `/api/v1/chat`) now bypasses WeChat Cronet `enableChunked` streaming when connected to a cleartext `http://` self-hosted gateway on real iOS/Android devices (routing directly to `/api/v1/chat` while preserving redacted `reasoning`, `proposedActions`, `followUps` and model badges, and keeping SSE streaming in DevTools and on `https://`), falls back automatically to `/api/v1/chat` if Cronet fails before delivering any chunk, and surfaces an explicit **打开调试** reminder when WeChat blocks cleartext `http://` requests with `url not in domain list`.
  修复芽芽智能助手（`miniprogram/utils/cloud.js`、`pages/agent/index.js` 与 `anxinya-harness` `/api/v1/chat`）在手机真机连接明文 `http://` 自托管网关时因微信 Cronet 拦截 `enableChunked` 分块流而直接报错的问题：真机 `http://` 环境自动走 `/api/v1/chat` 并完整保留脱敏后的 `reasoning` 深度思考折叠卡、建议卡、追问与模型标记（开发者工具与 `https://` 继续保持 SSE 流式推送），Cronet 在首包到达前报错时自动无感降级至 `/api/v1/chat`，并在体验版未开启「打开调试」触发 `url not in domain list` 时给出明确提示。

- Smart product recognition in Supply Inventory (`miniprogram/utils/inventory.js`, `pages/inventory/index.js`) now extracts concatenated Chinese and English brands without spaces (expanded to 180+ nursery, appliance and postpartum brands), classifies smart-care electronics (baby cameras/monitors, kettles, warmers, humidifiers, night lights), cookware (`汤锅`/`辅食锅`) and maternal/postpartum supplies (`防溢乳垫`, `产褥垫`, `羊脂膏`, `一次性内裤`, `哺乳文胸`, `收腹带`), ignores `2.4G`/`5G`/`32G`/`360°` model tokens when parsing weights and units, and falls back unrecognized non-formula items on new drafts to `洗浴日用` (`1 个`, durable) so non-formula products never remain stuck on the default `奶粉 800g` form.
  修复物品智能识别在无空格商品标题与非奶粉商品上的归类及规格问题（`miniprogram/utils/inventory.js`、`pages/inventory/index.js`）：支持无空格中英文品牌前缀提取（扩展至 180+ 母婴、家电与孕产品牌），覆盖母婴看护摄像机、恒温养生壶、辅食汤锅、小夜灯等智能看护家电与防溢乳垫、产褥垫、羊脂膏、一次性内裤、哺乳文胸、收腹带等待产月子用品，过滤 `2.4G`／`5G`／`32G`／`360°` 等型号参数对克重规格的干扰，并在新建草稿遇到未命中品类的非奶粉商品时自动回退至「洗浴日用」（`1 个` 耐用品），避免误留默认的「奶粉 800g」表单。
- Quick Entry and Voice Entry while viewing another date now surface an explicit **Log to Today / Backfill Selected Day** toggle (defaulting to Today from the center `+` tab-bar button and honoring spoken `今天`/`刚才`/`昨天` date words), logger and nursing forms expose a one-tap **Switch to Today** bar that unlocks live timing, formula bottle entries save cleanly even before registering formula inventory, overnight cross-midnight sleep records appear on both their start and wake-up days (with birth-day midnight start clamping), and saving jumps to the target day while clearing any incompatible timeline filter so newly saved entries never disappear.
  修复浏览其他日期时通过底部「＋ 快速添加」与「语音速记」录入记录不进今天或保存后看不到的问题：新增「记到今天／补记所选日期」切换栏（底栏中央 `＋` 默认记入今天，并识别「今天／刚才／昨天」等口述词），记录抽屉与亲喂页支持一键「改记今天」并解锁实时计时，未登记奶粉库存时可直接保存配方奶记录，跨零点睡眠在入睡日与醒来日时间线同步显示（出生日凌晨自动限制不早于出生日），且保存后自动切至目标日期并重置互斥筛选标签。
- Growth Moments detail, edit and timeline views now render thumbnails reliably using `<view>` cells (avoiding iOS WeChat `wx-button` grid clipping), persist `mediaUrls` before notifying subscribers, refresh signed URLs live inside open sheets, and preserve raw `cloud://` paths when saving edits.
  修复成长记录详情抽屉、编辑抽屉与时间线缩略图显示问题：改用 `<view>` 容器避免 iOS 微信 `wx-button` 网格裁切，在广播状态前持久化 `mediaUrls`，抽屉打开期间实时刷新签名链接，并在编辑保存时保留原始 `cloud://` 路径。
- Yaya Assistant input composer tracks native keyboard height (`adjust-position="{{false}}"`, `show-confirm-bar="{{false}}"`) without double safe-area spacing, auto-scrolls to the latest message on keyboard open, and dismisses the keyboard when tapping the conversation thread; all crooked `﹀` (`U+FE40`) glyphs across date and time pickers are replaced with flex-centered SVG chevrons.
  修复芽芽智能助手输入栏与键盘联动问题（`adjust-position="{{false}}"`、`show-confirm-bar="{{false}}"`），消除安全区双重留白，弹起键盘自动滚至最新消息，点击对话区收起键盘；并将所有日期与时间选择器中偏斜的 `﹀`（`U+FE40`）字符统一替换为垂直居中的 SVG 箭头。
- Moment photos have visible thumbnail grids in the timeline, album and composer. Valid signed photo links survive a cold launch per family, and GIF, HEIC and HEIF uploads retain their image types.
  修复时间线、相册和编辑框中照片缩略图折叠的问题。各家庭可在冷启动时使用仍有效的照片签名链接，GIF、HEIC 和 HEIF 上传时保留原图片类型。
- Chat now requests chunked delivery on real iPhones even when WeChat’s capability probes report otherwise. Chinese replies and reasoning arrive at common punctuation or in short runs of text. The official DeepSeek endpoint receives the supported `deepseek-v4-flash` wire ID for the DeepSeek V4.1 Flash selection.
  修复微信能力检测在 iPhone 真机上误判、导致聊天等待整段回复的问题。中文正文和思考内容按常见标点或短文本片段推送。选择 DeepSeek V4.1 Flash 时，官方接口收到兼容的模型标识 `deepseek-v4-flash`。
- Fixed real-device assistant connections by routing chat through the whitelisted `tcloudbasegateway.com` OpenAPI path `/v1/cloudrun/anxinya-harness`. The first send waits for family sync, and opening the assistant wakes the container. Chat retries a gateway cold-start rejection once. Operators access the console at `https://<your-cloudrun-domain>/admin`.
  修复真机上「智能助手服务暂未连接」的问题。小程序通过合法域名 `tcloudbasegateway.com` 下的 OpenAPI 路径 `/v1/cloudrun/anxinya-harness` 发送对话。首次发送会等待家庭同步，打开助手会预热实例，网关提示实例冷启动时会重试一次。运营控制台地址为 `https://<your-cloudrun-domain>/admin`。

- Family members can use the assistant when their signed WeChat JWT omits `app_metadata.provider`. Anonymous tokens receive `WECHAT_AUTH_REQUIRED`.
  微信登录的家庭成员在 JWT 缺少 `app_metadata.provider` 时也能使用助手。使用匿名令牌时会返回 `WECHAT_AUTH_REQUIRED`。
- Chat sends photos directly to the `MiniMax-M3.1-Flash`, `deepseek-flash`, `glm-5.3-flash` and `glm-5.3` presets.
  选用 `MiniMax-M3.1-Flash`、`deepseek-flash`、`glm-5.3-flash` 或 `glm-5.3` 预设进行对话时，助手会将照片直接发送给所选模型。

- Copying a family code, visit summary or purchase link now opens the privacy guide above the current drawer when WeChat requires consent. Agreeing resumes pending clipboard and media actions. After declining, caregivers can retry immediately. Other copy failures display the full text, and visit-summary lines support long-press selection.
  复制家庭码、问诊摘要或购买链接时，若微信需要授权，会在当前抽屉上方显示隐私保护指引。同意后继续执行等待中的剪贴板和媒体操作，暂不同意后可立即重试。遇到其他复制错误时会显示完整内容，问诊摘要也支持逐行长按选取。

- DevTools E2E opens the AI assistant and Voice Quick Entry independently and waits for Home after navigation. It checks Nursing and assistant layouts at 390 px in both text sizes, a 120 ml pump record on the newborn fixture, and draft-only selection in the 100-food picker. The assistant check sends one live chat to `anxinya-harness` in standard text size. One-tap journal saves are checked in both text sizes.
  开发者工具 E2E 分别打开芽芽AI 和语音速记，并在返回首页后继续操作。覆盖 390 px 下亲喂与助手的两种字号布局、新生儿测试档案中的 120 ml 吸奶记录，以及百项餐食图鉴的草稿选择。助手测试在标准字号下向 `anxinya-harness` 发送一次真实对话请求。两种字号下均验证手记卡片一键入账。

- Kimi accepts the Harness tool schemas during multi-step chat, including skill reads and journal proposals.
  Kimi 已可在多步对话中接受 Harness 的工具参数定义，支持读取技能和生成手记确认卡。

- Direct JD links, short links and SKUs now resolve product titles. Imports remove tracking parameters, infer the brand and appropriate pack size, and report partial matches. Pressing Done or Save also processes pasted text.
  京东商品链接、短链与 SKU 可解析商品标题。导入时移除跟踪参数、推断品牌与规格，并提示部分匹配结果。点确认或保存也会处理已粘贴的内容。
- Converting a demo to a newborn clears its sample records before birth-date validation and removes untouched sample siblings. Existing care records retain their birth-date protection and identify the earliest conflicting day. Concurrent deletions from two devices preserve the last committed family journal.
  将示例档案改为新生儿时，先清除示例记录再验证出生日期，并移除未修改过的其他示例。已有照护记录保留日期保护，遇到冲突会提示最早记录日。两台设备同时删除档案时，仍保留最后提交的家庭手记。
- Sheet footers sit above the safe area and stay clear of the last form controls when scrolled. Background sync preserves open drafts, tab icons and visible WHO charts.
  抽屉底栏位于安全区域之上，滚动到底时不会遮挡末尾表单控件。后台同步保留已打开的草稿、页签图标与 WHO 曲线。

### Security

- Family RPCs verify the caller’s JWT and PostgreSQL membership before a model receives journal data. The service-role API is reserved for platform operations and authenticated family inspection. AES-256-GCM protects vendor credentials at rest. Admin cookies have a 12-hour lifetime and are signed with HMAC-SHA256.
  家庭 RPC 先核验调用者的 JWT 与数据库成员关系，再向模型发送所选宝宝的手记。service role 仅用于平台管理和授权的家庭查看。供应商凭据使用 AES-256-GCM 加密存储，管理 Cookie 使用 HMAC-SHA256 签名，有效期 12 小时。

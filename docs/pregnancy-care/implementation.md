# 实现顺序与代码落点

[总览](README.md) · [交互](interaction.md) · [验收用例](acceptance.md)

以下路径对应设计时的主干。实现前在实际基线上复核。表中 T01–T09 和验收编号是本提案的索引。建议每次取一项，按依赖完成可验证的改动。业务规则与数据迁移应有测试，不能只交付静态界面。

## 任务表

| 编号 | 依赖 | 交付内容与完成条件 | 优先扩展的测试与验收编号 |
| --- | --- | --- | --- |
| T01 档案与访问边界 | 无 | 新增版本化的档案类型、本人绑定和可见性判断。先给旧家庭、纯孕期家庭和无权限成员写读写测试。此步不切换导航 | `onboarding`、`family-client`、`family-cloud`、`privacy`，A01–A03 |
| T02 导航与今天 | T01 | 启用新建孕期档案、四个常驻入口和一个动作，保留关爱视角。按档案切换今天摘要，统一来源与返回行为 | `home`、`perspective`、`mine`，N01–N03 |
| T03 日历与记录 | T01、T02 | 月周、孕周总览、过滤、按日补记与修改、趋势下钻。接通两阶段九宫格和现有计时器 | `calendar`、`home-parts`、`trends-meals`、`breast-pump`，C01–C05 |
| T04 家庭与资源 | T01、T02、T03 | 事项跨页共用、分工、打包、库存、餐饮、相册。提供可编辑的手动交班留言 | `inventory`、`moments`、`meals-catalog`、`voice-comments`，F01–F04 |
| T05 产检闭环 | T03、T04 | 预约、陪诊清单、私人问题、原件归档、复诊与共享撤回，完全可手动完成 | `calendar`、`privacy`、`family-cloud`，P01–P03 |
| T06 出生衔接 | T04、T05 | 核对并确认出生，幂等关联宝宝，归档孕期。接回成长、接种、预测和第一笔照护 | `onboarding`、`growth`、`forecast`、`family-client`，B01–B03 |
| T07 芽芽上下文 | T01、T02、T05、T06 | 两阶段场景、会话隔离、数据引用开关、回到来源，保留现有对话链路 | `yaya-entry`、`agent-v2`、`agent`、`privacy`，Y01–Y02 |
| T08 芽芽确认与解读 | T03、T04、T07 | 报告草稿、待问问题、部分确认、查重、同期比较、来源回看、交班与识餐 | `agent-v2`、`voice-parser`、`inventory`、`family-cloud`，Y03–Y07 |
| T09 联调与回归 | T01–T08 | 多成员、断网、旧客户端、新旧数据混用、大字和键盘验收。同步已实现功能的双语文档 | [测试目录](../../tests/)，R01–R03 及前述全套 |

测试名对应 `tests/<名称>.test.mjs`。可针对新逻辑新增测试文件。T01–T06 的手动闭环应能在 AI 不可用的家庭里独立交付。未完成功能隐藏入口，不放无响应按钮。新增入口的可用条件须同时覆盖设备、家庭权限与后端能力。

## 现有页面与目标职责

当前注册方式见 [app.json](../../miniprogram/app.json) 和 [自定义底栏](../../miniprogram/custom-tab-bar/index.js)。优先复用现有页面，保持兼容入口和导航栈。下面给出一种实现映射，页面路径可在保持行为和历史入口的前提下调整。

| 原有路径 | 推荐做法 |
| --- | --- |
| [home](../../miniprogram/pages/home/index.js) | 照护槽 0 从「日常」改「今天」，按阶段组合摘要。关爱槽 0 保留 [viewer](../../miniprogram/utils/viewer.js) 的近况和朗读。无已出生宝宝时不给 [forecast](../../miniprogram/utils/forecast.js) 喂虚构出生时间 |
| [trends](../../miniprogram/pages/trends/index.js) | 槽 1 承载记录分区。旧趋势入口显式选趋势。复用 [calendar-picker](../../miniprogram/components/calendar-picker/)、[date-field](../../miniprogram/components/date-field/) 与 [calendar.js](../../miniprogram/utils/calendar.js)。保留 [WHO](../../miniprogram/utils/who.js) 和 [接种](../../miniprogram/utils/vaccines.js) |
| [quick-entry](../../miniprogram/components/quick-entry/)、[logger-form](../../miniprogram/components/logger-form/)、[nursing](../../miniprogram/pages/nursing/index.js) | 槽 2 只触发操作。把全局 `openQuick({ preferToday: true })` 改为按入口传日期。接回 [timers](../../miniprogram/utils/timers.js) 和 [records.prepare](../../miniprogram/utils/records.js) |
| [meals](../../miniprogram/pages/meals/index.js)、[inventory](../../miniprogram/pages/inventory/index.js)、[moments](../../miniprogram/pages/moments/index.js) | 槽 3 从「后勤」扩展为「家庭」。可先用 meals 承载任务默认页，物品和饮食复用旧组件。`slotForRoute` 增加照护模式的 moments → 3，关爱模式仍是 1。原「后勤」同页直接返回的逻辑也要响应指定分区 |
| [mine](../../miniprogram/pages/mine/index.js) | 照护槽 4、关爱槽 2。沿用档案、邀请、同步反馈、字号和现有偏好，新增出生确认、个人权限和授权范围说明 |
| [agent](../../miniprogram/pages/agent/index.js) | 独立页面。复用 [工作台](../../miniprogram/utils/agent-workbench.js)、[提问提示](../../miniprogram/utils/ask-hint.js)、[会话](../../miniprogram/utils/agent-sessions.js) 和 [确认卡](../../miniprogram/utils/agent-journal.js)。无独立底栏槽位 |

原生 `switchTab` 目标与底栏可见槽位保持分离。建议在 [page.js](../../miniprogram/utils/page.js) 旁集中消费一次性的跳转意图，包含 `targetId / stage / section / selectedDay / filter / origin`。切换前写入，目标 `onShow` 校验并消费，重复进入同页也生效。禁止把家庭码、报告正文、病历链接或对话塞进路由参数。

## 数据契约

下列英文名用于说明新增概念，并非现有数据库中已存在的表。字段名可以调整，不可省略实体归属、时间、权限与重放语义。

| 实体 | 关键字段与约束 |
| --- | --- |
| 孕期档案 `pregnancy` | 稳定 ID、家庭、本人身份、预产期、状态、可空的关联宝宝 ID、版本。预产期只用于计算。孕期允许没有已出生的宝宝 |
| 当前对象 `activeTarget` | 家庭、当前成员、`pregnancy / baby` 和目标 ID。按档案选择，不能用一个家庭全局的孕期布尔值。已有宝宝与新孕期可以并存 |
| 个人记录 `maternalEntry` | 本人、档案、发生时间、自然日、类型、数值与单位或文本、版本。血压分两项。记录与预约分开。私人内容独立于家人都能读取的快照 |
| 产检 `visit` | 所属孕期、预约日期时间、地点、状态、本人问题、受限原件引用、可选复诊关联。面向陪诊人只发布单独筛选过的安排 |
| 家庭事项 `task` | 所属家庭、目标、可见成员、负责人、时间、完成状态、可选来源关联、版本。跨页复用 ID。负责人用成员 ID，显示称呼可变 |
| 交班 `handoff` | 档案、作者、草稿或已发布、覆盖时段、允许引用的记录、正文、版本和更新时间。草稿随本人保存，家庭只读到确认的版本 |
| 宝宝记录与用品 | 延用 `babies[].records` 和 `items`。新加换片事件关联标识及实际扣减凭证，记录具体用品、数量、事件与撤销状态。用稳定 ID 去重 |
| 芽芽提议 | 每个动作含提议 ID、原始目标、日期时间、类型、结构化字段、来源、可见范围和状态。引用要能按权限回查，提议不能直接成为已保存记录 |

### 读写和迁移

1. 先读 [store.js](../../miniprogram/utils/store.js)、[family.js](../../miniprogram/utils/family.js)、[storage.js](../../miniprogram/utils/storage.js) 和 [cloud.js](../../miniprogram/utils/cloud.js)。当前 `store.baby()` 从 `s.babies` 中按 `s.active` 查找，`transact` 也依赖它。纯孕期走独立目标解析与事务入口。逐一检查启动、切换、今日汇总、快捷面板、计时器和芽芽的数据读取，防止空指针或错误写给上一位宝宝。
2. 已有家庭缺少新字段时按原宝宝档案读取，不重建 ID，不补假孕期。区分未建档占位、已建孕期和已出生档案。升级保留当前宝宝、成员、偏好、历史、物品、媒体引用、修订号、删除标记和待同步操作。重复执行迁移结果一致。
3. 先做向后兼容的读和服务端增量迁移，再开放写。老端整包覆盖不能删除新实体。新模块关闭时旧记录仍可读，回退不反向删除新数据。未配置云时本机记录可用，无法证明身份时私密资料不得向其他本机成员展开。
4. 本地保存成功即可刷新关联页面并显示待同步。落盘失败保留草稿。上传失败保留待传项和重试。冲突用记录 ID、修订号与删除标记处理。出生、改期、库存和交班覆盖涉及同一对象时检查基准版本，冲突后展示新值再确认。两端的不同新增记录都保留。
5. 同一孕期的出生确认以孕期 ID 为幂等边界，同时完成关联宝宝、归档孕期和切换当前目标。双击、断网重放、两个照护端相继同步只能产生一份关联。关联已存在时返回该档案或展示冲突。失败保持孕期可恢复。用户修改出生资料走更正，不能重跑迁移。超过一个新生儿的场景应复用现有多档案管理并显式核对关联，不按同日同名自动合并。

### 日期、指标和联动

- 自然日沿用 [date.js](../../miniprogram/utils/date.js) 的日期键和日期运算，显示采用记录所属的日历时区。预产期前 280 个自然日作为演示孕周起点。天差整除 7 取周，余数取天。预产期过后继续显示实际日期，不用负倒计时，不因此更改阶段。出生当日年龄为 0 天。更正日期须检查会落在有效范围外的旧记录，提示核对，不静默丢弃。
- 保存、编辑、撤销、同步和 AI 确认共用相同的领域校验与汇总。记录时间与写入时间分离。睡眠按 `sleepSegments` 在午夜拆分，跨日两侧各计一次实际分钟数。体重趋势同一天取最后一笔，列表仍保留全部。计算在领域层完成，缺失值不能替换为零。
- 瓶喂只加 `bottle.ml`，按奶源保留明细。`breast` 按 `way` 区分亲喂时长和吸奶量。吸奶不计为宝宝摄入或上次喂养。体温与接种复用 `health`，测量复用 `growth`。个人记录不可按旧共享 `moment` 直接发布。
- 尿布「都有」可兼容 `pee` 与 `poop` 两条原始观察，以同一个换片事件聚合次数。旧记录没有关联标识时不靠时间推测合并。仅明确启用且绑定用品时自动扣减，原型预设已绑定。编辑只应用差额，删除只还原发生过的扣减，无库存允许记录并提示未扣。保留 `formulaStock` 对配方奶的既有校验，换片逻辑不能污染奶粉库存。

## 私密资料和芽芽

| 资料 | 本人 | 同家庭其他成员 | 可进入芽芽的范围 |
| --- | --- | --- | --- |
| 身体记录、孕期手记、产检原件、私人问题、私密恢复记录 | 可管理 | 不可见，包括缩略图、摘要和数量 | 本人明确允许且本次需要的最少字段。原件须本次主动选择 |
| 共享复诊与任务 | 可管理、可撤回 | 只看授权事项，按权限更新任务 | 只引用当前可见安排和分工 |
| 宝宝照护与已分享相册 | 按原家庭权限 | 按原家庭权限及条目可见范围 | 当前对象可见的必要字段。照片由用户主动选择 |
| 对话、待确认卡和交班草稿 | 提问者可见 | 不可见 | 不把私人上下文带入共享输出。交班另建仅含已共享照护与任务的上下文 |

- 「妈妈」是示例中的资料主体。实际授权依据已验证账号与本人绑定。家庭成员关系、称呼、关爱／照护视角、分区开关都不能替代本人校验。新增私密记录须从共享快照、公共媒体列表、家庭记忆、任务标题、日志和推送负载中隔离。原有共享记录保持兼容，不承诺撤回家人已读内容。
- 在 [增量迁移](../../cloudbase/migrations/) 与服务端同步校验调用人、家庭、对象、本人和资源归属。沿用 `anxinya_rpc`、`anxinya_family_agent_rpc`、既有 RLS 和 `anxinya_validate_media`。原件另受本人访问限制，鉴权后再签发短期访问凭证。撤回后禁用新签名，清理派生缓存、摘要与可撤销的提醒。家庭内越权也要拒绝。云端与自托管都需覆盖。
- [现行芽芽](../ai-assistant-v2.md) 的 `journalTarget`、`sameBaby` 和历史键依赖宝宝与家庭。扩展为包含成员、阶段、对象类型和目标 ID 的上下文。发送、恢复、展示引用、确认、重试各校验一次。切换成员后忽略旧流包。旧会话归属无法核实时不得展示给其他成员。
- 服务端 `ai_enabled` 仍为上限。偏好只能收窄范围。关闭后不提交媒体、上下文或模型请求，保留手动入口。服务端沿用 [tools.rs](../../harness/src/tools.rs)、[domain.rs](../../harness/src/domain.rs)、[prompts.rs](../../harness/src/prompts.rs) 的校验与安全约束。保留发送回显、SSE、轮询回退、停止、失败重试、历史和朗读。
- `propose_journal_entry` 仍仅生成 `proposedActions`。经 `replyCards` 展示并核对后，宝宝记录走 `commitAction` 和 `store.saveRecord`。孕期、复诊和交班应有各自合法动作与保存入口，拒绝未知动作。服务端计算或本地重算有依据的汇总，让模型负责说明。正式完成回复后才可提交，未选、否定、重复、缺时间或缺单位的项不能静默写入。
- 区分重复请求和疑似重复事件。相同提议 ID 重放直接返回已保存结果，删除后的历史提议也不能复活。相同对象、类型和时间的不同提议需提示核对。批量部分失败只允许重试未成功项。交班、分享和创建复诊均需独立确认，禁止在生成回复时写入或外发。

## 提交前

按 [仓库约定](../../AGENTS.md) 执行对应检查。产品变更至少跑相关的 `node --test tests/<名称>.test.mjs` 与 `npm run verify`。仅当修改 `harness/` 时额外跑 `cargo test --manifest-path harness/Cargo.toml`。修改数据策略时用两个家庭和同一家两个成员覆盖越权与并发。记录每项通过、失败或未验证的证据。原型预览不能代替真机、云端和迁移测试。

# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## [1.5.32] - 2026-12-25

### Changed

- The album now labels its dated entries Timeline (时间线). Photo Wall groups the same photos by month.

### Fixed

- Keep unavailable photos in their original positions in both views. Retry loading instead of reporting a failed migration or opening the editor.
- Preview the selected photo in order even when an earlier image is unavailable. Preserve captions, attachments and profile isolation during refresh.

## [1.5.31] - 2026-12-24

### Changed

- Today opens directly on the active profile. The date and Yaya stay together. Use quick entry for personal recovery and water, Family for tasks and handoffs, and Calendar to revisit entries.
- Pregnancy owners can open visit questions and family tasks directly. Family members see the shared pregnancy header with the actions available to them.

## [1.5.30] - 2026-12-24

### Added

- Undo a quick bottle entry within six seconds on Today, including any formula deduction. The shortcut shows milk type and volume and ignores repeated taps during that interval.

### Changed

- Distinguish the timer shortcuts from the bottle plus. An empty home leads straight to care actions. Home and Yaya distinguish missing observations from measured values.
- Choose a nursing side in one tap. Each live action appears once. Reset, discard and single-sided pump switches ask for confirmation before elapsed time is lost.

### Fixed

- Review past bottle times and amounts before saving. Opening a running sleep timer from a past date now returns to the live session. Short nursing sessions retain their seconds on Home.
- Keep the age and forecast controls together on narrow screens and enlarge the timer and growth-note controls.

## [1.5.29] - 2026-12-24

### Fixed

- Keep Ask Yaya available on pregnancy home when reviewing another date and in eligible Viewer sessions. Preserve the selected day and keep drafts and permissions separate by profile. Show distinct actions for family activation and personal preferences.

### Changed

- Group pregnancy and baby profiles in a shared switcher. Show dates on a separate line, mark the active profile and put both creation actions below the list. Baby deletion in the switcher goes through Edit and confirmation.
- Align typography, spacing and action sizes across the home screens, quick entry, forms, settings and chat. Keep important controls at least 44 px high while reducing excess padding in the quick grid.

## [1.5.28] - 2026-12-24

### Added

- Ask Yaya about an archived prenatal result from the visit or chat, review date matches, compare up to three visits and reopen the sources. The owner confirms each read-only request, including whether to attach original photos. The picker warns when the configured gateway uses plain HTTP.

## [1.5.27] - 2026-12-24

### Added

- Show in-app prenatal reminders by pregnancy week, with dates calculated from the confirmed due date. Browse 11 topics, check the selected calendar day and record an existing appointment or result without moving previously saved visits.

## [1.5.26] - 2026-12-24

### Added

- Adjust the menstrual cycle from 20 to 44 days when estimating a due date. The default is 28 days. The due date, gestational age and countdown update together. Only the confirmed result is saved.

## [1.5.25] - 2026-12-24

### Added

- Estimate a due date from the first day of the last period during onboarding, when adding a pregnancy or when correcting a due date. Preview the date, pregnancy week and countdown before saving. The period date stays in the open form.

## [1.5.24] - 2026-12-24

### Fixed

- Address blank food thumbnails on phones by rendering standalone, embedded JPEGs in the picker, portion editor and family meals. A failed thumbnail switches to its own fallback without affecting other images or the current selection.

## [1.5.23] - 2026-12-24

### Fixed

- Fix blank food thumbnails in WeChat builds by packaging the 16 JPEG sheets explicitly and generating complete local paths. If a sheet fails to load, show inline food illustrations or a bowl without interrupting meal entry.

## [1.5.22] - 2026-12-24

### Changed

- Give all 2,254 built-in food entries offline thumbnails in a consistent photographic style. Similar variants share images while retaining their own portion and nutrition data.
- Show the same food images in personal meals, family meal cards, category tabs and selections. Prefer the caregiver’s own photos and use a neutral bowl for unillustrated custom entries.

## [1.5.21] - 2026-12-24

### Added

- Browse an illustrated offline food library, add multiple foods in one visit, review portions and reuse recent servings.
- Save personal food templates with optional photos and calories, scoped to the current family, member and profile on this device. Editing or deleting a template keeps existing meals intact.

### Changed

- Show common foods in the meal editor and use the same food images for matching entries in the personal diary and shared meal picker. Keep template photos private.

## [1.5.20] - 2026-12-24

### Changed

- Use warm off-white pages, white cards and neutral text in daylight. Quick-log icons retain their category colors and the current tab has a filled marker in both themes.
- Strengthen the contrast of trend columns, growth curves and calendar dots, including on selected dates.

### Fixed

- Keep the pumping summary, feeding forecasts and the empty album readable at night by matching their backgrounds to the active theme.

## [1.5.19] - 2026-12-24

### Added

- Switch to a device-local night palette from the header or Preferences. The last-feed summary links to bottle or nursing trends and handles midnight, future entries and pumping separately.

- Yaya can select Kimi K3.2 Flash or MiniMax M4 for image and text conversations. Stock catalogs gain both models without changing saved defaults or custom provider lists.
- Record private meals at any time with photos, manual calories, portions, an offline food reference and daily nutrient totals. Yaya can prepare editable drafts from meal photos, package labels, workout screenshots, text or transcribed speech.
- Track workouts and daily steps alongside intake and shared water totals. Review 7- and 30-day trends. The self-hosted gateway supports optional WeRun import with explicit confirmation.

### Changed

- All eight Mini-Program pages now share a paper-and-ink visual system. Today separates quick actions from the timeline. The quick drawer separates type selection from voice and text. Trends show dates, units, sample coverage and daily values. Yaya uses an in-app profile sheet.
- Date fields and journal calendars now keep a six-row month grid. Tap the month or year to jump directly, including in Records and Trends. Browsing preserves the original form date until a day or Today is selected.
- Pregnancy owners can log meals, movement, weight, water and exercise directly from Today, resume timers, and edit entries from the day log or calendar. Meal entry starts with one calorie field and optional photo, food search and Yaya tools. The visit form separates appointments from results, and the diary shows personal hydration separately from family water.
- First launch now starts with pregnancy, newborn or family invitation. Preview the pregnancy week before saving, skip the nickname or open birth details as needed. New invitees choose their role after verifying the family.
- Family → Meals opens the personal diary for eligible members. The shared six-meal planner remains available below it. Apply `20261223230000_private_wellness.sql` after the earlier care migrations, then update the harness before rolling out the client. Existing family records need no conversion.

### Fixed

- Viewer Home identifies text-only growth updates correctly. Timeline times retain their last digit in large type.
- Map existing Kimi K3 and K3.1 Pro choices to the official Kimi Code IDs so the upstream service selects the intended model.

## [1.5.18] - 2026-12-23

### Added

- Pregnancy profiles can coexist with children. A confirmed birth links one newborn to the archived pregnancy while retaining the family, album, supplies and packing progress.
- Add monthly and weekly records, gestational weeks, personal measurements, timers, visit checklists, private reports, follow-ups, family tasks and editable handoffs.
- Link diaper stock to actual changes. Review Yaya suggestions individually, edit measurements and compare bottle totals at the same daily cutoff.

### Changed

- Caregivers navigate Today, Records, Family and Mine with quick entry in place. Viewer navigation, existing journal tools, feeding timers, six meals, growth and vaccine records remain available.
- Apply the two dated 20261223 PostgreSQL migrations in order before deploying the updated harness and client. Existing baby IDs and shared snapshots are retained.

### Security

- Separate member-only rows, report originals and scoped assistant sessions from shared snapshots and family recall. Original reads require a single-use owner ticket. Older chats without verified ownership stay hidden.

## [1.5.17] - 2026-12-08

### Added

- **Separate Expressed Breast Milk Volume & Pumping Duration Across Home, Trends, Calendar & Assistant (`miniprogram/utils/{records,trends,calendar}.js`, `miniprogram/pages/{home,trends,nursing}/*`, `miniprogram/components/calendar-picker/index.wxml`, `harness/src/domain.rs`, `harness/skills/infant-care-routines/SKILL.md`)**: surfaced expressed breast milk volume (`pumpedMl`), pumping duration (`pumpedMinutes` / `pumpedDuration`), and pumping session counts across the journal while keeping baby's bottle intake strictly separate so pumped milk later fed by bottle is never double-counted. Home's Today card adds an `吸 X ml` subtitle on the **奶量** stat plus a tappable **母乳吸出** summary bar (`ml`, duration, and session count) leading to a side-by-side **奶量与吸奶** detail sheet (`宝宝瓶喂（摄入）` vs `母乳吸出（吸奶）`, listing both bottle and pumping entries with **＋ 记吸奶** / **＋ 记瓶喂** shortcuts); Trends separates maternal pumping into a dedicated **吸奶** lane in the 24-hour distribution (`2×2` summary grid for bottle intake vs expressed milk) and adds an independent **吸奶ml** metric to the 7-day bar chart with 7-day totals and daily side-by-side breakdowns; Nursing, Calendar month/day summaries, the pediatric visit card, and `baby_context_analyze` (`daily.pumpedMinutes`) now include pumping duration alongside volume.
  **首页「奶量」卡与趋势页并列展示母乳吸出 ml 与时长（`miniprogram/utils/{records,trends,calendar}.js`、`miniprogram/pages/{home,trends,nursing}/*`、`miniprogram/components/calendar-picker/index.wxml`、`harness/src/domain.rs`、`harness/skills/infant-care-routines/SKILL.md`）**：在手记各统计入口补全母乳吸出量（`pumpedMl`）、吸奶时长（`pumpedMinutes` / `pumpedDuration`）与次数统计，并与宝宝瓶喂实际摄入严格分开统计、避免同一瓶奶吸出又瓶喂被重复计算。日常首页「今日卡」的「奶量」格新增 `吸 X ml` 副标与可点开的「母乳吸出」汇总条（展示吸出 ml、累计时长与次数），点开「奶量与吸奶」明细弹层并列展示「宝宝瓶喂（摄入）」与「母乳吸出（吸奶）」，列出当日瓶喂与吸奶时间明细并提供「＋ 记吸奶」／「＋ 记瓶喂」快捷按钮；趋势页 24 小时分布将吸奶拆入独立「吸奶」轨道（`2×2` 汇总网格并列展示瓶喂摄入与母乳吸出），7 日柱状图新增独立「吸奶ml」指标及 7 日累计与单日并列详情；喂哺页、手记日历月/日汇总、儿科问诊卡与智能助手 `baby_context_analyze`（`daily.pumpedMinutes`）均同步补齐吸奶时长统计。

## [1.5.16] - 2026-12-08

### Added

- **Optional Left/Right Side for Bottle-Fed Breast Milk (`miniprogram/components/logger-form/*`, `miniprogram/utils/{records,voice-parser,agent-journal}.js`, `harness/src/{domain,journal,tools}.rs`, `harness/skills/infant-care-routines/SKILL.md`)**: when `milk` is `瓶喂母乳`, the bottle logger now shows an optional toggleable `母乳侧别（选填）` (`左侧` / `右侧`) segmented selector (hidden for `配方奶` and automatically cleared when switching back to formula or tapping the active side again). The selected side is validated and persisted on bottle records (`records.js`), displayed in timeline/stat tags (`瓶喂母乳 · 左侧`), preserved without altering direct-nursing `lastBreastSide` alternation recommendations, parsed from natural-language quick entry phrases (e.g. `瓶喂左侧母乳120ml`, `瓶喂母乳右侧90毫升`), and supported end-to-end by Yaya AI journal cards, `babyContext`, and the Rust `harness/` proposal schema.
  **瓶喂母乳支持选填左侧或右侧（`miniprogram/components/logger-form/*`、`miniprogram/utils/{records,voice-parser,agent-journal}.js`、`harness/src/{domain,journal,tools}.rs`、`harness/skills/infant-care-routines/SKILL.md`）**：在瓶喂记录中选择「瓶喂母乳」时新增可选的「母乳侧别（选填）」分段按钮（左侧／右侧，再次点击已选侧别可取消选择；选择「配方奶」时自动隐藏并清空）。侧别随记录保存并校验，展示在时间线和统计明细标签（如 `瓶喂母乳 · 左侧`）中，同时不影响亲喂下一次换侧推荐；语音／自然语言速记（如「瓶喂左侧母乳120ml」「瓶喂母乳右侧90毫升」）以及芽芽智能助手的上下文同步与记账卡片均同步支持。

## [1.5.15] - 2026-12-05

### Changed

- **Caregiver Timeline Folding & Growth Notes Placement (`miniprogram/pages/home/index.{js,wxml,wxss}`)**: moved the one-line 「成长记录 · N 条 ›」 + 「＋」 entry directly below Quick Record (above the timeline) so it is never buried under a busy day's entries, and folded the caregiver timeline to the latest 5 rows by default with an 「展开全部 · 共 N 条」 / 「收起」 toggle (preserving expansion when logging within the same day/filter and resetting on filter or day change).
  **照护首页时间线折叠与成长记录入口前置（`miniprogram/pages/home/index.{js,wxml,wxss}`）**：将一行「成长记录 · N 条 ›」加「＋」入口挪到快速记录下方、时间线上方，避免记录多时被压在页面最底；照护时间线默认显示最近 5 条，超过时展示「展开全部 · 共 N 条」／「收起」按钮（同日同筛选内新记一条保持展开状态，切换筛选或日期时自动收起）。

## [1.5.14] - 2026-12-05

### Changed

- **Simplified Daily Care Home (`miniprogram/pages/home/*`)**: removed the hero illustration, title and 「出生 N 天」 tag (the header already shows name and age), the full-width 问芽芽 bar and mic, the 语音速记 header button, the large Smart Forecast card and the photo-strip moments card. A new **Today** card holds the date stepper, four stats, an `ask-yaya-pill` at the top right (「芽芽待开通」 when AI is off, still leading to the activation card) and a one-line 「下次喂奶 ~HH:MM（窗口）›」 row that opens the unchanged forecast sheet. Timer banners follow it. Quick Record shows four tiles, 亲喂／瓶喂／换尿布／睡眠, plus 「更多…」 for the quick-add drawer. 换尿布 opens a 大便／小便 chooser, and the drawer keeps all 8 items. The timeline count is plain text, filters are trimmed to four wrap-safe pills (a clearable pill appears when Trends jumps to another filter), and Growth Notes becomes a one-line 「成长记录 · N 条 ›」 entry with 「＋」.
  **照护视角首页精简（`miniprogram/pages/home/*`）**：去掉首页卡片插画、标题与「出生 N 天」（顶栏已显示名字和月龄），以及整行问芽芽条与麦克风、「语音速记」按钮、大号「今日智能预测」卡和成长记录图片卡。新增「今日卡」：日期切换、4 格数据、右上角「问芽芽」胶囊（未开通 AI 时显示「芽芽待开通」并照样进入开通卡），以及一行「下次喂奶 ~HH:MM（窗口）›」，点开原有预测详情。计时条紧随今日卡。快速记录精简为 亲喂／瓶喂／换尿布／睡眠 4 个加「更多…」（打开快速添加抽屉），「换尿布」点开后选择大便或小便，抽屉里仍保留 8 个项目。时间线计数改为纯文字，筛选精简为 4 个可换行胶囊（从趋势页跳来其他筛选时显示可清除的胶囊）。成长记录收成一行「成长记录 · N 条 ›」加「＋」。
- **Viewer 近况 Home (`miniprogram/templates/home-viewer.{wxml,wxss}`, `miniprogram/utils/viewer.js`)**: viewer markup now lives in its own template. The status card comes first: a one-line headline with a 进行中 badge, a digest of at most 2 lines in plain counts (no stat grid, no ml), a full-width 「听今日播报」 button, and the 问芽芽 pill (hidden when AI is off). A 「新照片」 strip shows the latest moment (1 large photo or up to 3 small ones, a 「新」 badge within 24 h, and 「看相册 ›」). 今日动态 shows 3 rows by default with 「展开全部」 and no filter pills. Growth and vaccine collapse into one line, 「体重 x kg · 下一针 x 约 N 天后 ›」, that expands inline. The daily brief now uses the same age wording as the header.
  **关爱视角「近况」首页（`miniprogram/templates/home-viewer.{wxml,wxss}`、`miniprogram/utils/viewer.js`）**：关爱视角的页面结构拆为独立模板。状态卡放在最上面：一句话近况加「进行中」角标，最多两行的简明总结只说次数（不显示数据格和 ml），下方是整宽「听今日播报」大按钮，右上角是「问芽芽」胶囊（未开通 AI 时隐藏）。「新照片」条展示最新一条动态（1 张大图或最多 3 张小图），24 小时内的显示「新」角标，并提供「看相册 ›」。今日动态默认显示 3 条，可「展开全部」，不再显示筛选。身高体重与疫苗收成一行「体重 x kg · 下一针 x 约 N 天后 ›」，点开就地展开详情。播报改用与顶栏一致的月龄说法。
- **Read-only Rows & Voice-first Quick Add (`miniprogram/components/{record-list,quick-entry}/*`)**: read-only timeline rows render as plain views, so there are no dead taps. The quick-add drawer now starts with a full-width 「语音速记」 button, followed by the text field, examples, all 8 items, 写成长记录 and 拿不准？问芽芽.
  **只读行不可点与语音优先的快速添加（`miniprogram/components/{record-list,quick-entry}/*`）**：只读时间线的行改为普通视图，点了不会再没反应。快速添加抽屉顶部改为整宽「语音速记」按钮，下面依次是文字输入、示例、8 个项目、写成长记录和「拿不准？问芽芽」。

## [1.5.13] - 2026-12-04

### Changed

- **Prominent 问芽芽 Entry (`miniprogram/pages/home/*`, `miniprogram/utils/{ask-hint,page}.js`, `miniprogram/components/quick-entry/*`, `miniprogram/pages/agent/index.js`)**: replaced the small 「芽芽AI」 button in the Quick Record header with an input-style **问芽芽** bar directly below the baby card on both Daily Care and the Viewer 近况 home. Its suggested question rotates by time of day (night waking, milk volume, daytime naps, bedtime), prioritizes a temperature of 37.3 °C or higher logged in the last 24 hours, and pre-fills the assistant draft only when no draft is saved; the mic button opens the assistant in voice mode. Families without AI access see a locked 「芽芽 AI 待开通」 bar that leads to the activation card. The center quick-add drawer gains **拿不准？问芽芽** beside the growth note shortcut.
  **芽芽助手入口前置（`miniprogram/pages/home/*`、`miniprogram/utils/{ask-hint,page}.js`、`miniprogram/components/quick-entry/*`、`miniprogram/pages/agent/index.js`）**：移除「快速记录」标题旁不显眼的「芽芽AI」小按钮，改为在日常首页与关爱视角「近况」页的宝宝卡片下方放置输入框样式的「问芽芽」条。推荐问题按时段轮换（夜醒、奶量、白天小睡、睡前安抚），最近 24 小时记过 ≥37.3℃ 体温时优先提示，且仅在没有已存草稿时预填；点右侧麦克风直接进入语音提问。未开通 AI 的家庭显示「芽芽 AI 待开通」并引导至开通说明。中间「＋」快速添加抽屉新增「拿不准？问芽芽」入口。

## [1.5.12] - 2026-12-04

### Added

- **Album Voice Comments (`miniprogram/pages/moments/*`, `miniprogram/utils/{store,family,cloud,media}.js`, `cloudbase/migrations/20261204213000_support_voice_comment_media.sql`)**: growth moment detail sheets now offer a mic/keyboard toggle for WeChat-style voice comments (hold to talk and release to send, or tap to start and tap again for elders who cannot hold; up to 60 seconds, clips under 1 second are rejected). Voice comments render as duration-scaled play bubbles with one-at-a-time playback that ignores the iOS mute switch, show as `[语音] N″` in feed previews, follow the same own-comment delete rules for Viewer members, and release local audio when a comment or moment is deleted. The audio is uploaded under `anxinya/<familyCode>/` with sync (a comment is published only once its recording uploads), validated by `anxinya_validate_media`, and signed for every family member by `anxinya_extract_media`.
  **相册语音留言（`miniprogram/pages/moments/*`、`miniprogram/utils/{store,family,cloud,media}.js`、`cloudbase/migrations/20261204213000_support_voice_comment_media.sql`）**：成长记录详情新增语音／键盘切换，支持微信式语音留言——按住说话松手发送，或轻点开始、再点发送（方便长辈无需长按），单条最长 60 秒、不足 1 秒会提示重录。语音留言以随时长伸缩的播放气泡展示，同一时间只播放一条且不受 iOS 静音键影响，日记流预览显示为 `[语音] N″`；关爱视角仍只能删除本人留言，删除留言或成长记录时同步清理本机录音。录音随同步上传至 `anxinya/<familyCode>/`（录音上传成功后才发布该条留言），由 `anxinya_validate_media` 校验并经 `anxinya_extract_media` 为每位家人签发播放地址。

## [1.5.11] - 2026-12-04

### Changed

- **MiniMax `speech-2.8-turbo` & 「班味女社畜」 Default Voice (`harness/src/{providers,speech}.rs`, `miniprogram/utils/agent.js`)**: upgraded the default MiniMax TTS model from `speech-02-turbo` to `speech-2.8-turbo`, switched the default voice ID to MiniMax's live-verified `Chinese_worker_female` (「班味女社畜」) with natural `1.0x` cadence for `speech-2.8-*` models (preserving `1.18x` brisk boost for slower child voices), relaxed `valid_voice_id` validation to accept official voice IDs containing spaces/parentheses (e.g., `Chinese (Mandarin)_*`), and rotated the Mini-Program audio cache prefix (`yaya-tts-v3-`) so existing clients refresh cached clips immediately.
  **升级 MiniMax `speech-2.8-turbo` 与「班味女社畜」默认音色（`harness/src/{providers,speech}.rs`、`miniprogram/utils/agent.js`）**：将默认语音合成模型由 `speech-02-turbo` 升级为更自然拟真的 `speech-2.8-turbo`，并将默认音色切换为已在 MiniMax 实时验证的「班味女社畜（`Chinese_worker_female`）」，针对 `speech-2.8-*` 采用自然 `1.0×` 语速（保留童声 `1.18×` 提速），放宽 `valid_voice_id` 对带空格／括号官方音色 ID 的校验，并更新小程序端本地 MP3 缓存前缀（`yaya-tts-v3-`）以即时生效新音色。

### Added

- **Live Voice Catalog, Admin Audition & CLI Diagnostics (`harness/src/{speech,server,main,admin.html}`)**: added admin-only `/api/v1/admin/speech/voices` and `/api/v1/admin/speech/preview` endpoints plus inline voice-list fetching, editable `voice_id` entry, and browser `<audio>` audition controls in `/admin`, along with `anxinya-harness providers voices` and `anxinya-harness providers tts-check` CLI subcommands with sanitized upstream error diagnostics.
  **MiniMax 音色库拉取、后台试听与 CLI 诊断命令（`harness/src/{speech,server,main,admin.html}`）**：在后台 `/admin` 新增仅管理员鉴权可见的 `/api/v1/admin/speech/voices` 与 `/api/v1/admin/speech/preview` 接口，支持一键拉取官网系统音色、手动输入任意合法 `voice_id` 并通过内置播放器直接试听；同时新增 `anxinya-harness providers voices` 与 `tts-check` 运维子命令及脱敏状态码诊断信息。

## [1.5.10] - 2026-12-03

### Changed

- **Brisk TTS Speed & Cache Refresh (`harness/src/speech.rs`, `miniprogram/utils/agent.js`)**: defaults speech synthesis pace by voice (`1.22x` for child voices `lovely_girl`/`cute_boy`/`clever_boy`, `1.15x` for `qiaopi_mengmei`/`female-tianmei`, `1.12x` otherwise), increases the builtin HTTPS TTS fallback speed (`spd = 6` at `1.22x`) with sanitized fallback logs, and rotates local MP3 cache filenames (`yaya-tts-v2-`) so upgraded clients play at the brisk pace right away.
  **提升语音播报语速并刷新本机缓存（`harness/src/speech.rs`、`miniprogram/utils/agent.js`）**：按音色自动匹配更自然轻快的默认语速（`lovely_girl`／`cute_boy`／`clever_boy` 为 `1.22×`，`qiaopi_mengmei`／`female-tianmei` 为 `1.15×`，其余为 `1.12×`），同步将内置 HTTPS 中文兜底语速调整为更利落的 `spd=6` 并记录脱敏日志，同时更新本机 MP3 缓存前缀（`yaya-tts-v2-`）使已缓存语句即时启用新语速。
- **Smooth CJK Streaming & Natural DeepSeek Phrasing (`harness/src/secrets.rs`, `harness/src/prompts.rs`, `miniprogram/pages/agent/index.js`)**: tightens `StreamText` CJK flushing from 14 characters down to 4 characters while preserving credential redaction boundaries, adds a 36 ms adaptive typewriter reveal queue (`scheduleReveal` / `flushPendingText`) on the Mini-Program assistant to eliminate bursty polling/SSE jumps without splitting Markdown markers mid-pair, and softens `prompts::MOBILE` and `prompts::DEFAULT` so DeepSeek replies read naturally like conversational family guidance rather than rigid template headings.
  **优化 DeepSeek 流式顺滑度与自然口语表达（`harness/src/secrets.rs`、`harness/src/prompts.rs`、`miniprogram/pages/agent/index.js`）**：将 `StreamText` 中文流式冲刷阈值由 14 字收紧至 4 字并严格保留密钥脱敏边界，在小程序助手端引入 36 ms 自适应平滑吐字队列（`scheduleReveal`／`flushPendingText`，避免长轮询或 SSE 整段跳出且不截断加粗标记），并去掉 `prompts::MOBILE` 与 `prompts::DEFAULT` 的刻板栏目标题约束，让 DeepSeek 回复像家人面对面沟通一样流畅好读。

## [1.5.9] - 2026-12-03

### Added

- **First-Launch Family-Code Onboarding (`#onboarding-screen`)**: replaced pre-seeded demo babies (`小芽`/`小满`) and fake records with a full-screen welcome screen (`miniprogram/utils/{seed,store,family,page,family-page}.js`, `miniprogram/pages/home/`, `miniprogram/custom-tab-bar/`) guiding new users to paste or type an 8-character Family Code (including `?familyCode=` invite links and auto-Viewer defaults for grandparents) or tap **我是新家庭，录入我的宝宝** to create a clean profile; fresh launches check cloud `bootstrap` to auto-adopt an existing WeChat account's family on a new device without creating orphan cloud families before onboarding finishes.
  **首次进入家庭码引导（零示例数据）**：移除首次启动预置的示例宝宝（「小芽」「小满」）与假手记数据，在 `pages/home` 呈现带字号开关的全屏欢迎页（`#onboarding-screen`），引导用户输入／一键粘贴 8 位家庭码或通过分享邀请（`?familyCode=`）直接加入（祖辈身份自动进入关爱视角与大字模式），或点击「我是新家庭，录入我的宝宝」创建真实宝宝档案；未完成引导前仅执行 `bootstrap` 以自动认领同一微信名下已有云端家庭，绝不向云端创建空占位家庭。

### Changed

- **Elder-Friendly Yaya Prompts, Starter Templates & Daily Voice Brief**: rewrote assistant prompt layers and topic follow-ups (`harness/src/prompts.rs`, keeping `prompts::SAFETY` pediatric guardrails untouched) plus `miniprogram/utils/agent-workbench.js` and `miniprogram/utils/viewer.js` (`buildSpeechText`) to speak in warm, plain everyday Chinese structured as conclusion first + up to three short bullets + gentle reminder so grandparents and new parents understand advice at a glance.
  **芽芽温和口语化表达与模板优化**：升级 `harness/src/prompts.rs`（严格保留 `prompts::SAFETY` 儿科红旗安全防线不变）、`miniprogram/utils/agent-workbench.js` 场景问法与 `miniprogram/utils/viewer.js` 每日语音播报词，采用亲切通俗的大白话和「暖心结论 → 短条提醒 → 小叮嘱」结构，让长辈和新手爸妈一眼听懂看明白。
- **Minimal Live Thinking Indicator (`思考中`)**: updated `miniprogram/pages/agent/index.{js,wxml,wxss}` so raw reasoning chunks never auto-expand during generation; displays a compact cycling character indicator (`思考中 ···` / `✦`) while thinking and keeps completed reasoning collapsed under **已思考完成 ▾** unless tapped manually.
  **隐藏冗长思考过程与精简动态提示**：调整 `miniprogram/pages/agent/index.{js,wxml,wxss}`，生成过程中不再自动展开原始英文／长篇思考过程，仅在回复气泡上方显示带轻快字符刷新的「思考中」单行提示，回答完成后默认折叠在「已思考完成 ▾」中（需要时可手动点开）。
- **Child-Like Default TTS Voice (`lovely_girl`)**: updated MiniMax default TTS timbre in `harness/src/{providers,speech}.rs` and `/admin` (`harness/src/admin.html`) from `female-chengshu` to `lovely_girl` (`萌萌女童`), added child/cute voice options (`cute_boy`, `clever_boy`, `qiaopi_mengmei`) in the console selector, and updated `try_minimax_tts` fallback voices to prefer child/warm voices first.
  **童声默认语音播报与后台音色扩展**：将 `harness/src/{providers,speech}.rs` 与 `/admin` 控制台（`harness/src/admin.html`）的 MiniMax 默认播报音色由 `female-chengshu` 调整为更活泼亲切的「萌萌女童（`lovely_girl`）」，新增 `cute_boy`、`clever_boy`、`qiaopi_mengmei` 等童声与萌妹选项，并优化 `try_minimax_tts` 的兜底音色顺序。

## [1.5.8] - 2026-12-03

### Added

- **Caregiver & Viewer Perspectives (`照护视角` / `关爱视角`)**: added per-member `prefs.viewMode` (`'caregiver' | 'viewer'`, synced via `workspace.js` and `cloudbase/migrations/20261203160000_support_member_view_mode.sql`), independently adjustable from font size (`large`) on **Mine** (`#mine-view-mode-group`), with elder roles (`奶奶`/`外婆`/`爷爷`/`外公`) defaulting to **Viewer** (`关爱视角`) upon joining or switching roles.
  **「照护视角 / 关爱视角」双视角切换**：在 `workspace.js` 与数据库迁移 `cloudbase/migrations/20261203160000_support_member_view_mode.sql` 中新增按成员隔离并云端同步的 `prefs.viewMode`（与「大字版」独立可调），祖辈身份加入或切换时自动默认进入「关爱视角」，并可在「我的」页随时切换。
- **Dynamic Bottom Bar & Native Album Tab**: upgraded `pages/moments/index` into a native `tabBar` page (`app.json`, `custom-tab-bar/`) and unified Postpartum Meals + Supply Inventory in-place inside `pages/meals/index` (`utils/inventory-page.js`, `templates/inventory-*.wxml`) while keeping `pages/inventory/index` as a formula-registration subpage; Caregiver mode renders five slots (`日常 · 趋势 · [＋] · 后勤 · 我的`) and Viewer mode streamlines the bar to three slots (`近况 · 相册 · 我的`) without the logging FAB.
  **动态底部导航与原生「相册」主页签**：将 `pages/moments/index` 升级为原生底栏页签，并将「月子餐」与「物品登记」整合至 `pages/meals/index` 页内零刷新秒切（保留 `pages/inventory/index` 作为配方奶登记回跳子页面）；照护视角展示五槽底栏（`日常 · 趋势 · [＋] · 后勤 · 我的`），关爱视角自动精简为三槽（`近况 · 相册 · 我的`）并移除「＋」快捷添加按钮。
- **Grandparent-Friendly Viewer Home & Daily Voice Brief**: built `miniprogram/utils/viewer.js` and the Viewer layout on `pages/home/index` featuring a live status card (active timer or latest relative-time event), one-tap TTS **Daily Voice Brief** (`听今日播报` via `/api/v1/speech/tts` with local caching), a 6-photo album preview card, a growth & vaccine snapshot card, and a read-only daily timeline (`record-list` `readonly` hiding edit/delete controls and private stool photos).
  **关爱视角「近况」首页与每日语音播报**：新增 `miniprogram/utils/viewer.js` 与首页关爱布局，集中呈现宝宝实时状态头卡、一键「听今日播报」语音总结（复用 `/api/v1/speech/tts` 与本机缓存）、6 图成长相册预览卡、身高体重与疫苗卡，以及隐藏删改按钮与私密便照的只读动态时间线。
- **Photo Wall & CRDT-Safe Family Likes/Comments**: added a `日记流 / 照片墙` segmented toggle on `pages/moments/index` with month-grouped grids and full-album swipe preview, CRDT-safe `reactions` and `comments` (`store.toggleMomentLike`, `addMomentComment`, `deleteMomentComment`, plus one-tap quick replies) that never clobber `record.by`, and author-only edit/delete guards (`canManage`) in Viewer mode while allowing elders to upload new photos.
  **「照片墙」视图与家人点赞留言互动**：成长相册新增按月聚合的「照片墙」网格与全相册连续滑动预览，新增独立 CRDT 同步的家人点赞（`♥`）与留言（支持一键暖心快捷短语，绝不覆盖原记录发布人 `by`），并在关爱视角下允许上传新照片的同时仅保护本人发布内容的编辑／删除权限。

## [1.5.7] - 2026-12-03

### Fixed

- DeepSeek OpenAI thinking parameters and live streaming on real-device `http://` gateways (`harness/src/{providers,wire,jobs,server,agent,store}.rs`, `miniprogram/utils/{cloud,agent-stream}.js`): enables `thinking: {"type": "enabled" | "disabled"}` for DeepSeek alongside `reasoning_effort`, adds a two-stage HTTP 400 parameter fallback and `reasoning` field compatibility, and introduces cursor-based HTTP long-poll streaming jobs (`/api/v1/chat/jobs`, `/api/v1/chat/jobs/{id}`, `/api/v1/chat/jobs/{id}/cancel`) so real iOS/Android WeChat devices on cleartext `http://` gateways or Cronet chunk-fallback paths still stream live thinking and incremental replies (with transparent `/api/v1/chat` fallback on older deployments).
  修复 DeepSeek 思考参数与真机 `http://` 网关下无法流式展示思考及输出过程的问题（`harness/src/{providers,wire,jobs,server,agent,store}.rs`、`miniprogram/utils/{cloud,agent-stream}.js`）：为 DeepSeek 开启与 `reasoning_effort` 并行的 `thinking: {"type": "enabled" | "disabled"}` 控制、增加两段式 HTTP 400 参数回退及 `reasoning` 字段兼容，并新增基于游标的 HTTP 长轮询流式任务接口（`/api/v1/chat/jobs`、`/api/v1/chat/jobs/{id}`、`/api/v1/chat/jobs/{id}/cancel`），使真机在明文 `http://` 自托管网关或 Cronet 分块回退时仍可实时流式呈现思考与正文回复（遇到旧版服务端返回 404/405/501 时自动回退至 `/api/v1/chat`）。

## [1.5.6] - 2026-12-03

### Added

- Pre-LLM deterministic pediatric safety triage and stool-texture alerts (`harness/src/triage.rs`, `harness/src/agent.rs`, `harness/src/domain.rs`, `harness/skills/`): evaluates active symptoms in both the user's message (honoring negation and resolution clauses while keeping independent red flags) and active journal records (`<3m` fever `>= 38℃`, pale/acholic stools, blood/mucus-blood stools in `color` or `texture`, currant-jelly stools, and breathing distress/cyanosis/unresponsiveness/seizures) before any upstream model call, prepends an authoritative single `> 就医提醒` banner, streams/returns deterministic triage guidance even when upstream LLM, vision, or SSE connections fail, and attaches `triage` metadata to non-stream responses.
  新增大模型前置儿科安全分诊与大便性状红旗识别（`harness/src/triage.rs`、`harness/src/agent.rs`、`harness/src/domain.rs`、`harness/skills/`）：在请求上游模型前即对用户提问文本（识别否定与已退烧等缓解子句，同时保留独立危险信号）及手记活跃记录（`<3月龄 ≥38℃` 发热、灰白陶土便、颜色或质地中的血丝／粘液血丝便、暗红果冻便，以及呼吸困难／发绀／叫不醒／惊厥）执行确定性安全分诊，在回复首行权威前置单条 `> 就医提醒`，并在上游模型、视觉识别或 SSE 中断时立即返回兜底就医指引，同时在非流式响应中附带 `triage` 结构化评估。
- Transparent cloud sync status tracking and classified retry UX (`miniprogram/utils/family.js`, `miniprogram/utils/family-page.js`, `miniprogram/pages/mine/`): tracks structured `syncStatus` (`unconfigured` / `syncing` / `offline` / `error` / `pending` / `synced`), `lastSyncedAt`, pending record/photo counts, and `joinLockedPending`, classifies sync errors (`network`, `timeout`, `auth`, `forbidden`, `server`, `unknown`) with actionable Chinese messages, and surfaces live status badges, pending counts, error details, and an adaptive **立即重试** action on the **Mine** tab.
  新增透明云同步状态追踪与错误分类重试体验（`miniprogram/utils/family.js`、`miniprogram/utils/family-page.js`、`miniprogram/pages/mine/`）：实时维护 `syncStatus`（未配置／同步中／离线／异常／待上传／已同步）、最近同步时间、待上传记录与图片计数及 `joinLockedPending`，将同步报错分类为网络、超时、鉴权、权限、服务端与未知错误并给出清晰中文提示，在「我的」页展示状态徽章、待传明细、异常说明与「立即重试」按钮。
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

- Truthful quick logging without unconfirmed clinical defaults (`miniprogram/utils/records.js`, `miniprogram/components/logger-form/`, `miniprogram/pages/home/index.js`): `quickLog('poop')` saves timestamp-only stools with unset `color`/`texture`/`amount` (`便便（未填性状）`), `quickLog('growth')` and `quickLog('health')` open the entry drawer instead of silently writing `4.5 kg`, repeated measurements, `36.7℃`, or unconfirmed `维生素D3`, `records.draft('health')` and `records.draft('growth')` start unconfirmed (`未填 · 滑动录入` / `参考上次` + one-tap `确认沿用`) and require explicit entry or confirmation before saving, and the bottle volume slider spans `5–500 ml` in `5 ml` steps.
  移除快捷录入与表单中未确认的临床默认值（`miniprogram/utils/records.js`、`miniprogram/components/logger-form/`、`miniprogram/pages/home/index.js`）：`quickLog('poop')` 仅保存时间戳而不编造「黄金色／软糊／中量」（展示为「便便（未填性状）」）；`quickLog('growth')` 与 `quickLog('health')` 改为打开录入抽屉由照护人核对填写，不再静默写入 `4.5 kg`、重复上次数值、`36.7℃` 或未确认的「维生素D3」；体温与生长草稿默认留空待确认（展示「未填 · 滑动录入」或「参考上次 · 确认沿用」），且瓶喂滑块范围扩展至 `5–500 ml`（步长 `5 ml`）。
- Neutral, non-target feeding forecast wording and 14-day Rust context alignment (`miniprogram/utils/forecast.js`, `miniprogram/pages/home/`, `miniprogram/pages/trends/index.wxml`, `harness/src/journal.rs`): removes the hardcoded `600 ml` Daily Care bottle progress bar, `ageBottleDefault` fallback volume fabrication, and target/deficit wording (`还需约` / `全天瓶喂进度`), replacing them with non-target historical reference phrasing (`近期全天参考约 ...（非摄入目标，按需喂养）` / `样本积累中`), requires `intervals.length >= 2` for `medium`/`high` forecast confidence, and expands `journal::project()` for `bottle`, `breast`, and `poop` records from 7 days to 14 days to match `forecast.js`.
  将喂养预测调整为非目标型参考表述并对齐服务端 14 天上下文窗口（`miniprogram/utils/forecast.js`、`miniprogram/pages/home/`、`miniprogram/pages/trends/index.wxml`、`harness/src/journal.rs`）：移除日常页硬编码 `600 ml` 奶量进度条、无瓶喂样本时的 `ageBottleDefault` 兜底编造及「还需约／全天瓶喂进度」目标导向文案，改为「近期全天参考约 ……（非摄入目标，按需喂养）」与「样本积累中」；要求至少 `2` 段喂养间隔才进入 `medium`／`high` 置信度；并将 Rust `journal::project()` 对瓶喂、亲喂、排便记录的投影窗口由 7 天扩展至 14 天以对齐 `forecast.js`。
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

- Semantic voice quick-entry parsing and abnormal-value review hints (`miniprogram/utils/voice-parser.js`, `miniprogram/components/quick-entry/`): extracts clock times (`8点`, `上午8点`, `8:30`, `两点`) independently of quantities (`ml`, `minutes`, `℃`), supports Chinese decimal temperatures (`38度5` -> `38.5℃`), preserves exact bottle volumes (`85 ml`) and out-of-range temperatures (`35.2℃`, `41℃`) without silent rounding or clamping, never fabricates missing temperatures (`发烧了` -> `temp: null`), bottle volumes, or unmentioned stool color/texture (`拉了便便`), and surfaces an adaptive `reviewHint` banner for missing or extreme values (`<10` or `>300 ml`, `<36` or `>40.5℃`) in both Standard and Elder modes.
  修复语音速记语义解析与异常值复核提示（`miniprogram/utils/voice-parser.js`、`miniprogram/components/quick-entry/`）：将时间点（如 `8点`、`上午8点`、`8:30`、`两点`）与数量单位（毫升、分钟、体温）解耦提取，支持中文小数体温（`38度5` -> `38.5℃`），原样保留非整十奶量（`85 ml`）与超常规体温（`35.2℃`、`41℃`）而不再静默取整或截断；缺失体温（`发烧了` -> `temp: null`）、缺失奶量及未提及的大便颜色／质地（`拉了便便`）不再编造默认值，并在缺项或极端值（`<10` 或 `>300 ml`、`<36` 或 `>40.5℃`）时于标准与长辈模式下清晰展示 `reviewHint` 复核提示。
- Stale branding, AI family-gate navigation, and prompt/skill alignment (`miniprogram/app.json`, `miniprogram/pages/agent/`, `harness/src/prompts.rs`, `harness/skills/`): updates `navigationBarTitleText` from `"安心芽"` to `"安芽记"`, routes the unconfigured-family gate card (`goFamilySetup`) to `/pages/mine/index` with updated copy, replaces `"安心芽"` with `"安芽记"` in `prompts::SAFETY` and `postpartum-diet-lactation/SKILL.md` (`254 项预设`), and aligns meal-photo prompt rules with `multimodal-photo-intake/SKILL.md` so replies state visible food categories and uncertainties without inventing gram weights or allergens.
  修复残留旧称、家庭入口跳转与提示词／技能对齐问题（`miniprogram/app.json`、`miniprogram/pages/agent/`、`harness/src/prompts.rs`、`harness/skills/`）：将小程序默认标题 `navigationBarTitleText` 由「安心芽」更正为「安芽记」；修复未绑定家庭时 `goFamilySetup` 文案与跳转目标，改为引导至底栏「我的」页；将 `prompts::SAFETY` 与 `postpartum-diet-lactation/SKILL.md` 中的旧称及目录规模更新为「安芽记」与「254 项预设」；并使餐盘照片识别提示词与 `multimodal-photo-intake/SKILL.md` 一致，仅陈述可见食材类别与不确定性而不凭照片编造克数、过敏原或宝宝摄入量。
- Fixed Yaya AI voice playback (`朗读` / `播报 · 开`) across real-device iOS/Android WeChat and `POST /api/v1/speech/tts` (`miniprogram/pages/agent/index.js`, `miniprogram/utils/{agent,cloud}.js`, `harness/src/{speech,providers}.rs`): configures `wx.setInnerAudioOption({ obeyMuteSwitch: false, speakerOn: true })` so speech plays through the speaker even when the iPhone hardware silent switch is enabled or after voice recording, writes binary `ArrayBuffer` MP3 clips via `wx.base64ToArrayBuffer` with 6-clip ring eviction and storage-quota retry, guards deferred `InnerAudioContext` `onCanplay`/`onPlay` startup and corrupted-file eviction on `onError`, encodes compact 64 kbps (`32 kHz`) mono MP3s, and adds multi-tier backend TTS recovery (configured MiniMax -> stock `speech-02-turbo`/`female-chengshu` -> alternate MiniMax origin -> sentence-chunked HTTPS Mandarin MP3 fallback).
  修复芽芽智能助手真机语音播报（`朗读`／`播报 · 开`）与服务端 `POST /api/v1/speech/tts` 稳定性（`miniprogram/pages/agent/index.js`、`miniprogram/utils/{agent,cloud}.js`、`harness/src/{speech,providers}.rs`）：播放前调用 `wx.setInnerAudioOption({ obeyMuteSwitch: false, speakerOn: true })` 解决 iOS 物理静音键开启及录音后听筒占用导致的无声问题；优先通过 `wx.base64ToArrayBuffer` 写入二进制 MP3 文件，内置 6 条环形缓存上限与存储空间不足时的自动清理重试；补全 `InnerAudioContext` 的 `onCanplay`／`onPlay` 启动防竞态与 `onError` 损坏音频淘汰重合成；服务端切换为紧凑的 64 kbps（`32 kHz`）单声道 MP3 编码，并新增多级语音合成容灾回退（配置音色／模型 -> 默认 `speech-02-turbo`／`female-chengshu` -> 备用域名 -> 按句切分的 HTTPS 中文语音合成兜底）。
- Items removed from a batch while JD recognition is running stay out of the preview and the saved batch. Removing every item clears the pending import.
  京东批量识别期间移除的商品不再出现在预览或保存结果中；移除全部商品会清除本次导入。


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

- Hardened self-hosted authentication, family join controls, brute-force rate limiting, and `/admin` exposure (`20261202160000_harden_family_join_and_auth.sql`, `harness/src/{security,selfhost,server}.rs`, `deploy/selfhost/`, `miniprogram/pages/mine/`):
  - Disabled anonymous `publishable_key` calls on `/v1/rdb/rest/rpc/anxinya_rpc` by default whenever WeChat credentials are configured (`SPROUT_ALLOW_ANON_RPC=false`), requiring a verified `wx.login` JWT while preserving legacy `tcb_` membership migration upon sign-in.
  - Added per-family new-member join locks (`join_locked` / `setJoinLock` in PostgreSQL & CloudBase sync, **锁定新成员加入** switch in the Mini-Program **Mine** tab and Family Space sheet, plus `PUT /api/v1/admin/families/{code}/join-lock` in `/admin`) so locked families reject outsider `previewFamily` (without leaking baby names or member counts) and `joinFamily` with `FAMILY_LOCKED` while keeping existing members' sync uninterrupted.
  - Added bounded sliding-window rate limiters against 8-character family-code enumeration (`previewFamily` / `joinFamily` by rightmost `X-Forwarded-For` IP and caller identity), WeChat login exchange (`/auth/v1/*`), and `/api/v1/admin/login` password brute-force (`HTTP 429`).
  - Restricted self-hosted `/admin` and management APIs to host loopback (`127.0.0.1:9000` via SSH tunnel, `ANXINYA_ADMIN_LOCAL_ONLY=true`) and blocked `/admin*` / management paths at the Caddy public edge.
  加固自托管身份鉴权、家庭空间加入锁、接口防爆破限流与 `/admin` 后台暴露面（`20261202160000_harden_family_join_and_auth.sql`、`harness/src/{security,selfhost,server}.rs`、`deploy/selfhost/`、`miniprogram/pages/mine/`）：配置微信密钥时默认关闭 `/v1/rdb/rest/rpc/anxinya_rpc` 的 `publishable_key` 匿名调用（`SPROUT_ALLOW_ANON_RPC=false`），强制校验真实 `wx.login` JWT 并保留登录后对历史 `tcb_` 成员关系的自动迁移；新增按家庭管控的「锁定新成员加入」开关（数据库 `join_locked`／`setJoinLock`、小程序「我的」页与家庭面板开关及后台 `PUT /api/v1/admin/families/{code}/join-lock`），锁门后外部人员凭家庭码调用 `previewFamily`（不泄露宝宝昵称与成员数）与 `joinFamily` 均返回 `FAMILY_LOCKED`，不影响已有成员正常同步；为家庭码预览／加入、微信登录换票及 `/api/v1/admin/login` 增加防伪造 `X-Forwarded-For` 的滑动窗口限流；自托管默认将 `/admin` 与管理接口收敛至宿主机回环 `127.0.0.1:9000`（仅限 SSH 隧道访问，`ANXINYA_ADMIN_LOCAL_ONLY=true`）并在 Caddy 公网入口返回 `404`。


- Family RPCs verify the caller’s JWT and PostgreSQL membership before a model receives journal data. The service-role API is reserved for platform operations and authenticated family inspection. AES-256-GCM protects vendor credentials at rest. Admin cookies have a 12-hour lifetime and are signed with HMAC-SHA256.
  家庭 RPC 先核验调用者的 JWT 与数据库成员关系，再向模型发送所选宝宝的手记。service role 仅用于平台管理和授权的家庭查看。供应商凭据使用 AES-256-GCM 加密存储，管理 Cookie 使用 HMAC-SHA256 签名，有效期 12 小时。

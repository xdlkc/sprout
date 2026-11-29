# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added

- The QBB-style meal picker includes 100 individually illustrated SVG foods in eight categories. Search by name, alias or pinyin initials, open frequently eaten foods, enter custom foods, or copy yesterday’s foods into an empty matching meal slot.
  六餐手记新增 QBB 风格食物目录，八类共 100 项，每项都有独立 SVG 插画。支持名称、别名、拼音首字母搜索、「最近常吃」、自定义食物，以及在空餐位点「沿用昨日」复制同餐位食物。
- Breast-pump sessions (`way: "吸奶器"`) record both, left or right sides, 5–500 ml and optional timing up to 60 minutes. The journal and Harness report expressed volume and count separately from direct nursing minutes, feeding count and bottle intake.
  吸奶器可选双侧、左侧或右侧，记录 5–500 ml，支持计时、手动补记最长 60 分钟或单记奶量。手记与 Harness 分别汇总吸出奶量和次数、亲喂分钟数、喂养次数与瓶喂摄入。
- The dedicated Rust service `anxinya-harness` in `harness/` connects to local Loom on port `4319` for `kimi`, `glm`, `minimax` and `deepseek`. Its loopback API on port `4399` includes `/health` and the `/admin` console. It supports multimodal vision routing, Codex-style tools, on-demand `SKILL.md`, composable prompts, stdio/HTTP MCP, Hermes-style `USER.md` and `MEMORY.md`, SQLite FTS5 recall and guarded self-evolution with SHA-256-verified rollback.
  独立 Rust 服务 `harness/`（`anxinya-harness`）连接本地 Loom 的 `4319` 端口，支持 `kimi`、`glm`、`minimax`、`deepseek`。本机 `4399` 端口提供 API、`/health` 与 `/admin` 控制台。支持多模态视觉路由、Codex 风格工具、按需读取 `SKILL.md`、提示词组合、stdio／HTTP MCP、Hermes 风格 `USER.md` 与 `MEMORY.md`、SQLite FTS5 检索，以及带护栏和 SHA-256 回滚校验的自进化。
- The assistant (`pages/agent/index`) opens from Daily Care, Meals and the WHO chart. Send the selected baby’s journal context and up to three photos, inspect tool and skill traces, and confirm individual meal, growth, feeding, diaper, sleep, care, health or inventory cards. The settings drawer switches, syncs and tests models, browses skills, searches memory and rolls back revisions. DevTools can connect on loopback or over LAN with `ANXINYA_LAN_TOKEN`. Use `npm run harness:serve` and `npm run harness:test` to run and test the service.
  「芽芽智能助手」（`pages/agent/index`）可从日常记录、六餐手记和 WHO 曲线进入。提问时可附上当前宝宝的手记上下文和最多三张照片，查看工具与技能轨迹，并逐张确认餐食、生长、喂哺、便尿、睡眠、护理、健康或库存卡片。设置抽屉可切换、同步和测试模型，查看技能、检索记忆、回滚修订。开发者工具支持本机连接，也支持携带 `ANXINYA_LAN_TOKEN` 通过局域网连接。可用 `npm run harness:serve` 启动服务，`npm run harness:test` 运行测试。

- Growth entries can include any combination of weight, length and head circumference. Caregivers can choose weight only, log directly from a WHO curve, or dictate several measurements together, including weights in jin. Curves and clinic summaries show the measurements taken, and diaper size reminders use the latest recorded weight.
- The default PostgreSQL environment signs in silently with `wx.login()` and the official `WX_MICRO_APP` provider. Family sync and private media use a renewable CloudBase Auth JWT. Family Space shows when WeChat is signed in.
- A dedicated Nursing page (`pages/nursing/index`) shows the active side, today’s nursing records and per-side totals in both text sizes. Manual and voice drafts, timeline edits and daily-stat edits open on this page.

- A first-run action converts a sample profile into a real baby, with a choice to clear sample data. Profiles support delivery mode, 16-character nicknames and confirmed deletion. New profiles start in the postpartum stage for their age.
- Shared date arrows and a return-to-today action on Daily Care, Trends and Meals. Manual sleep entries show their duration and offer four presets.
- Bound Tencent CloudBase PostgreSQL environment (`<your-env-id>`) out of the box via versioned SQL migrations (`cloudbase/migrations/`), `SECURITY DEFINER` atomic RPC (`public.anxinya_rpc`), RLS-protected tables (`anxinya_families`, `anxinya_members`, `anxinya_creation_receipts`) and private PG Storage (`anxinya` bucket), while preserving full dual-mode compatibility with native WeChat `wx.cloud` (`cloudfunctions/anxinya-sync`).
- WeChat CloudBase (`cloudfunctions/anxinya-sync`) multi-tenant family isolation using random 8-character uppercase alphanumeric Family Codes (`[A-Z0-9]{8}` with both letters and digits), server-side `OPENID` membership checks, WeChat share-card invites (`?familyCode=XXXXXXXX`), member identity onboarding (`妈妈`/`爸爸`/`奶奶`/`外婆`/`月嫂` + custom nicknames), per-member UI preferences (font size, haptics, quick bottle `ml`, default timeline filter), timeline recorder attribution, and offline-resilient optimistic concurrent merge sync.
- First-class JD.com (`京东`) support in Supply Inventory (`pages/inventory/index`): one-tap clipboard import (`读取剪贴板`), smart parsing for `【京东】` share text, `3.cn`/`u.jd.com`/`item.jd.com` URLs, SKUs, and tokens, server-side short-link redirect SKU resolution (`resolveJdProduct`), `京东` platform badges, and one-tap jump to the official JD WeChat Mini-Program (`wx91d27dbf599dff74`) with copy-link fallback.
- Native WeChat Mini-Program MVP (`安心芽` / `anxinya`) for 0–12 month infant care with Standard and Elder large-text modes, multi-baby profile isolation, and elevated quick-entry custom tab bar.
- Daily care hub (`pages/home/index`) with eight logging tiles, one-tap tile actions, persistent nursing and sleep timers, formula gram stock deduction/reconciliation, 7-color stool swatches with pediatric alerts and blurred private photos, `<3m` fever urgent warning, and natural-language quick entry.
- Trends & clinic page (`pages/trends/index`) with 24-hour distribution lanes, 7-day charts, sex-specific WHO `P3`/`P50`/`P97` growth curves (`Canvas 2D` + SVG fallback) with premature corrected-age switch, 0–12 month immunization checklist, and one-tap clipboard pediatric visit summary card.
- Postpartum meals page (`pages/meals/index`) with delivery-mode & stage dietary guidance, hydration stepper, 6 meal photo/tag slots, live protein/iron/calcium/fiber recalculation, and 48-hour maternal diet to infant symptom correlation.
- Supply inventory management with brand presets, 28-day opened-formula countdown, weight-linked diaper size upgrade warning, and stock consume/restock controls.
- Automated verification & deployment suite (`npm run verify`, `npm run devtools:e2e`, `npm run cloud:deploy`, `scripts/check-mp.mjs`, and `scripts/devtools.mjs`) including official WeChat `wcc`/`wcsc` compilation checks and live WeChat DevTools simulator automation.

### Changed

- Joining a family now asks only for the 8-character code, family role and optional display name. Grandparents start with large text and other roles with standard text. Haptics start on, quick bottle feeds use 120 ml and the timeline shows all entries. After joining, members can change these settings under **Family Space → Edit my identity and preferences**.
  加入家庭时只需输入 8 位家庭码、选择家庭身份，显示称呼可选。祖辈默认使用大字版，其他身份使用标准字号。触感震动默认开启，瓶喂快捷奶量为 120 ml，时间线默认显示「全部」。加入后可在「家庭空间」的「修改我的身份与偏好」中调整这些设置。
- On the first verified sign-in, families linked to the provisional device token migrate automatically to the WeChat `OPENID`. The selected family, unsynced records and pending caregiver preferences carry over. A previously bound device keeps edits locally during an authentication outage.
- Switching nursing sides saves the elapsed time as a separate record and starts the next side at `00:00`, including when the previous side was paused. A zero-time switch, reset or discard creates no record. New feeds suggest the opposite of the last drained side. Existing saved records retain their durations and side totals.

- Inventory folds optional purchase details and shows the remaining-stock unit. Daily quick-add targets are larger, recorded meals offer Edit, and Trends highlights short events and tappable vaccination dates.
- Press feedback stays anchored while switching text size and tabs. Sliders preview locally during a drag, and navigation and draft choices use silent feedback.

### Fixed

- Copying a family code, visit summary or purchase link now opens the privacy guide above the current drawer when WeChat requires consent. Agreeing resumes pending clipboard and media actions. After declining, caregivers can retry immediately. Other copy failures display the full text, and visit-summary lines support long-press selection.
  复制家庭码、问诊摘要或购买链接时，若微信需要授权，会在当前抽屉上方显示隐私保护指引。同意后继续执行等待中的剪贴板和媒体操作，暂不同意后可立即重试。遇到其他复制错误时会显示完整内容，问诊摘要也支持逐行长按选取。

- DevTools E2E opens the AI assistant and Voice Quick Entry independently and waits for Home after navigation. It checks Nursing and assistant layouts at 390 px in both text sizes, four Loom providers, a 120 ml pump record on the newborn fixture, and draft-only selection in the 100-food picker.
  开发者工具 E2E 分别打开芽芽AI 和语音速记，并在返回首页后继续操作。新增 390 px 下亲喂与助手的两种字号布局检查，覆盖四个 Loom 服务、新生儿测试档案中的 120 ml 吸奶记录，以及百项餐食图鉴的草稿选择。

- Kimi accepts the Harness tool schemas during multi-step chat, including skill reads and journal proposals.
  Kimi 已可在多步对话中接受 Harness 的工具参数定义，支持读取技能和生成手记确认卡。

- Direct JD links, short links and SKUs now resolve product titles in both cloud modes. Imports remove tracking parameters, infer the brand and appropriate pack size, and report partial matches. Pressing Done or Save also processes pasted text.
- Converting a demo to a newborn clears its sample records before birth-date validation and removes untouched sample siblings. Existing care records retain their birth-date protection and identify the earliest conflicting day. Concurrent deletions from two devices preserve the last committed family journal.
- Sheet footers sit above the safe area and stay clear of the last form controls when scrolled. Background sync preserves open drafts, tab icons and visible WHO charts.

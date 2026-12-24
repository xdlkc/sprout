# Sprout (安芽记)

English | [简体中文](./README.zh-CN.md)

Sprout is a native WeChat journal from pregnancy through a baby’s first year. Caregivers share daily records, smart feeding & diaper rhythm forecasts, photo memories, WHO growth charts, postpartum meals and supplies, and can ask a photo-aware assistant about the selected baby’s journal.

A fresh checkout keeps the journal on the device. Configure either a single self-hosted Linux server ([`deploy/selfhost/`](./deploy/selfhost)) or a Tencent CloudBase environment to sync through PostgreSQL 17 and private media storage and to run the Rust assistant (`anxinya-harness`). PostgreSQL verifies the caller and family membership. Each family has an eight-character invitation code containing both uppercase letters and digits.

> [Mobile design system and research](./docs/design/README.md) · [Screen gallery and test checklist](./docs/design/verification.md) (Chinese)
>
> [Design and interactive prototype](./docs/pregnancy-care/README.md) · [Pregnancy, care and Yaya acceptance results](./docs/pregnancy-care/verification.md) (Chinese)
>
> [Meal and exercise diary, data sources and offline design prototype](./docs/meal-diary/README.md) (Chinese)

## Quick Start

### 1. Open the journal

1. With Node.js 20 or newer, run `npm ci` from the repository root. The `prepare` hook creates `miniprogram/config.local.js` on first install. To open the journal, import the repository root in WeChat DevTools. The public project uses `touristappid` for offline development.
2. The welcome screen opens an empty journal with large-text and night-mode controls. Pick the path that fits you.
   - **怀孕中** (Pregnant) lets you enter a due date or [estimate it from the first day of the last period](./docs/design/screens/due-lmp.jpg). Adjust the cycle length if needed, then review the date, week and countdown before saving.
   - **宝宝已出生** (Baby born) asks for the birth date and sex. Expand the birth details to review or change the defaults of 40 weeks and vaginal delivery. Both paths use **宝宝** until you choose a nickname.
   - **加入已有家庭** (Join a family) accepts a pasted or typed 8-character Family Code. A shared invitation fills it in for you. Check the family preview, choose your relationship to the baby and confirm.

   Returning WeChat users recover their synced family on a new device during `bootstrap`. Use **Mine** to add a separate baby or confirm profile deletion.
3. Once cloud sync is configured, open **Mine → Members** (`我的 → 成员`). Its **Family Space & Identity** card displays live sync state (`已同步` with timestamp, `同步中…`, `当前网络不可用`, `本地更改待上传` with pending record/photo counts, or classified retry errors with a **立即重试** button). Open the Mini-Program with the same WeChat account on another device to find your synced families.
   - The card shows your 8-character Family Code and lets you copy it or share an invite card (`?familyCode=XXXXXXXX`) with another caregiver.
   - To join, open an invite or tap **输入家庭码加入** (Enter Family Code to Join), check the family preview and choose your role. Add a display name if you like, then tap **确认加入家庭** (Join family). Elder roles (`奶奶`/`外婆`/`爷爷`/`外公`) default to **Viewer** (`关爱视角`) with large text, while parents and nannies start in **Caregiver** (`照护视角`); both `viewMode` and font size remain independently adjustable on the **Mine** tab alongside haptics, quick bottle volume, default timeline filter, and Yaya auto-speak.
   - Family Space keeps journals from earlier custom environments in local archives. Open the family cloud space to use the shared service. Previously linked journals retain their original local scope.

When WeChat asks for privacy consent to use the clipboard, choose a photo or record audio, the privacy guide opens above the current drawer. Tap its title to read it. Agreeing continues the action you started. If you decline, tap the same action whenever you want to try again. If the device blocks a copy, a dialog displays the full text. You can also long-press the family code, purchase link, visit-summary lines or assistant replies to select text.

**Switch profiles.** Tap the name at the top of Today. Each row shows the stage and either a due date or a birth date. The current profile is marked **当前**. Caregivers can add a pregnancy or baby below the list. Open **Edit** on a baby to find the deletion confirmation. Viewer mode only offers switching here.

**Everyday care.** Today shows the last bottle or nursing session, including yesterday’s when a feed spans midnight. Pumping is tracked separately. Tap the time to review that metric. Tap a tile to open its form. On today’s date, the clock starts nursing on the indicated side or starts sleep timing. The bottle plus logs the displayed milk type and volume once. Undo is available on that screen for six seconds and returns any deducted formula to inventory. For past dates, review the time and amount before saving. The live timer banner still opens the running session. The center **＋** separates **按类型记** (by type) from **语音与文字** (voice and text). In Records, missing days appear as dashes and are excluded from averages.

Use the moon button or **Mine → Preferences → Night mode** to switch the palette on this device. The setting survives restarts and leaves the rest of the family’s preferences unchanged. In Yaya, tap the current name to switch between available profiles.

The active tab has a filled background behind its icon. Calendar dots switch to a lighter shade on the selected date. At night, pumping totals, feeding forecasts and the empty album use dark backgrounds. [Compare the night views](./docs/design/screens/compare.jpg)

### 2. Configure cloud sync and uploads

1. **Mini-Program client.** In the ignored `miniprogram/config.local.js`, set `envId`, the whitelisted gateway origin `baseUrl` (`https://<your-env-id>.api.tcloudbasegateway.com`), and the anonymous `publishableKey` from CloudBase. The storage bucket defaults to `anxinya` and `cloudRunService` defaults to `anxinya-harness`. An empty `wxProviderId` uses the running Mini-Program’s AppID. To override individual fields by channel, add, for example, `module.exports.envVersions = { trial: { cloudRunService: 'sprout-trial' } }`. The resolver selects `develop`, `trial` or `release` from `wx.getAccountInfoSync().miniProgram.envVersion`. [Client template](./miniprogram/config.example.js)
2. **WeChat project.** Copy `project.private.config.example.json` to the ignored `project.private.config.json` if you do not already have it. Set its `appid` to `<your-wechat-appid>`. For an experience upload, run `npm run upload:mp -- -v <version> -d "<description>"`. The wrapper accepts a `WECHAT_APPID` override, checks the effective trial cloud settings, and restores the original `project.config.json` when the CLI exits. [Private project template](./project.private.config.example.json)
3. **CloudRun server.** Set `CLOUDBASE_GATEWAY_URL`, `CLOUDBASE_PUBLISHABLE_KEY`, `CLOUDBASE_APIKEY`, `ANXINYA_MASTER_KEY` and `ANXINYA_ADMIN_PASSWORD` on the service. Sign in to `https://<your-cloudrun-domain>/admin` to configure vendor keys, endpoints and model routes. The service-role key, master key, admin password and vendor credentials belong on the server.

### 3. Run the headless checks

```bash
npm test
npm run check:mp
```

The Node tests use a synthetic gateway. The static check also runs the standalone WCC/WCSC binaries when installed. For a focused check, run, for example, `node --test tests/calendar.test.mjs`. Contributors using docs-sync verify both READMEs with `python3 ~/.agents/skills/docs-sync/scripts/verify_docs.py . --strict-bilingual`. Simulator commands are opt-in and can open a window. [Repository workflow](./AGENTS.md)

### 4. Ask Yaya

On the pregnancy home screen, **Ask Yaya** stays beside the date even when **Back to today** appears. It opens the selected pregnancy’s conversation for that date and keeps any saved draft. Viewers with access can ask about shared arrangements. If personal access is off, caregivers can tap **芽芽已关闭** to open Preferences.

1. On the baby home screen or Viewer status card, tap **Ask Yaya** (`问芽芽`) to resume the active conversation. An empty draft gets an editable suggestion based on the time of day or a temperature of 37.3 °C or higher logged in the last 24 hours. The voice and text tab of the center quick-add drawer also offers **Unsure? Ask Yaya** (`拿不准？问芽芽`). The Daily Care forecast sheet, Trends, and Meals buttons open fresh forecast, growth, and food conversations. New families start with AI access disabled until an administrator enables the family’s 8-character code in `/admin`; when locked, the assistant shows a **Yaya AI Pending Activation** card with a one-tap Family Code copy button and a **Refresh Status** action while daily care records and photo sync remain fully usable. Once enabled, the baby strip shows age and only the bottle, nursing, diaper and sleep measurements recorded today. Tap the name to switch babies.
2. Tap the model pill above the input to choose DeepSeek V4.1 Flash, GLM-5.3-Flash, GLM-5.4, Kimi K3, Kimi K3.1 Pro, Kimi K3.2 Flash, MiniMax M4 or MiniMax M3.1 Flash, tap the **Thinking** pill to choose from four thinking effort levels (**Off**, **Low**, **Medium**, **High**; default **Medium**), or tap the **Voice** pill to toggle automatic spoken replies (off by default so quiet nursery rooms stay undisturbed). The device remembers all three preferences.
3. Type a question, switch to the microphone button to hold-to-talk or tap-to-speak (with one-tap **To text** draft conversion or cancellation), attach up to three photos, or choose a starter for stool photos, postpartum meals, multi-entry logging or a routine review. The input tracks native keyboard height smoothly without double safe-area gaps, scrolls to the latest message when the keyboard opens, and dismisses the keyboard when tapping the conversation thread. While thinking, Yaya shows a compact cycling `思考中` status indicator instead of streaming raw reasoning text; after completion, tap **已思考完成** if you want to inspect the reasoning details. You can stop a reply or retry it in place.
4. The badge below the reply identifies the model. Tap **Speak** / **Stop** to listen to any completed reply aloud, copy a formatted reply, tap a suggested follow-up, or check the date, time and details on proposed cards. Save one card or all outstanding cards. **History** restores earlier conversations for this baby. **New chat** starts another. [Product design](./docs/ai-assistant-v2.md)

## Core Capabilities & Scripts

### Feature Modules

The eight native pages keep the five registered tabs (`home`, `trends`, `moments`, `meals`, `mine`). **Caregiver** navigation offers **Today · Records · ＋ · Family · Mine**. The center button opens a quick-entry sheet and preserves the current section. **Viewer** navigation keeps **Status · Album · Mine**. The inventory subpage still supports formula registration, with dedicated pages for nursing, pumping and Yaya.

**Today** opens the active profile’s daily view. The date and Yaya stay together below the profile header. For a child profile, use **＋** or **More** for pumping, personal recovery notes and your own water intake. Only you can see the last two, including when you reopen them in **Records → Calendar**. Use **Family → Tasks** for shared plans and handoffs.

### From pregnancy to birth

- When creating a pregnancy or correcting its due date under **Mine → Profiles**, check **按末次月经推算预产期** to open the calendar. Select the first day of the last period. Use **−** and **＋** to adjust your usual cycle from 20 to 44 days. The default is 28 days. Each step immediately updates the estimated due date, pregnancy week and countdown. Use the date confirmed by your clinician when available. Uncheck the option to restore the manual date. The period date and cycle length stay in the open form. Only the confirmed due date and nickname are shared with family. [Dating guidance](./docs/design/README.md#孕期建档与校正预产期)
- Add a pregnancy under **Mine → Profiles**, or switch between a pregnancy and a child in the header. In the pregnancy owner’s caregiver view, **Today** shows the pregnancy week, next visit and recent entries. Open a visit to prepare, then choose **Record results** after the checkup. Use **All entries** for measurements. Below the log, open **Questions for the visit** or **Family tasks** directly. Use **Records → Calendar** to browse months and weeks, filter entries and correct earlier dates. Trend points open their source day. Correcting a due date recalculates gestation while keeping appointments and journal dates intact.
- **Today → View plan** and **Records → Prenatal visits** show [week-by-week reminders](./docs/design/screens/prenatal-plan.jpg) without requiring a booking. The owner can review the current and next checks or expand all 11 topics. Dates follow the confirmed due date. Calendar shows guidance for the selected day separately from actual visits. Use **Record appointment** after booking with the clinic. Only explicitly linked visits change the status. [Sources and scope](./docs/design/README.md#孕周产检提醒)
- Tap **Log meal** on Today to enter calories and save. You can also take a photo, save it on its own, search for portions or ask Yaya to prepare a draft when enabled. Review the draft before saving. Expand the timestamp to backdate the entry, or add a meal name and notes if needed. Open a saved row to edit it in place. For earlier dates, select a day in Calendar and tap **＋**.
- Today also offers weight, personal water intake, exercise and fetal movement. Resume a movement or contraction timer from Today. The diary keeps personal hydration separate from the family water log.
- The owner manages measurements, fetal movements, contractions, private notes and original reports. Share the appointment and preparation tasks separately. Archiving a visit and scheduling a follow-up each need confirmation. Reschedule or withdraw sharing at any time. Reminders appear in the app. They do not book hospital visits or send WeChat notifications.
- **Family** contains tasks, packing, supplies, meals and the album. After birth, optionally link a diaper item. A change debits one available unit once. Deletion reverses only an actual debit. Handoff drafts remain private until you confirm the shared message.
- Confirm the actual birth under **Mine → Profiles → 宝宝出生啦**. Passing the due date does not switch stages. The newborn starts with an empty care journal. Members, album, supplies and packing progress carry over, and the pregnancy archive remains available.
- Once the family has Yaya access, **Mine → Preferences** controls individual access, history and permission to use personal measurements. Review, edit and select suggestions before saving. Choose a report explicitly for each analysis. Open source dates from same-time bottle comparisons and copy pediatric summaries at your discretion.
- For a saved prenatal report, use **Yaya → Look up visits** or open an archived visit and tap **Ask Yaya**. The pregnancy owner needs caregiver mode and permission to reference personal measurements. Ask by date or compare up to three saved results. Confirm the dates, text and optional original images before sending. Reopen a source below the answer to check the original. This read-only turn omits cloud dialogue history. Local history, when enabled, can contain report details in the reply. Use only fictional data if the transport warning is shown.
- Apply the [profile migration](./cloudbase/migrations/20261223090000_care_targets.sql) and [dialog migration](./cloudbase/migrations/20261223100000_care_dialogs.sql) in order before updating the Rust service and Mini-Program. Personal rows are separate from family snapshots. Private originals up to 5 MiB each live in PostgreSQL and require an owner-bound, single-use 60-second grant. Manual logging also works offline.

| Module | Entry | Core Interactive Controls |
| --- | --- | --- |
| Family Space & Isolation | [miniprogram/utils/family.js](./miniprogram/utils/family.js), [miniprogram/utils/cloud.js](./miniprogram/utils/cloud.js), [cloudbase/migrations/](./cloudbase/migrations) | Families share random 8-character alphanumeric codes or WeChat invite cards. Grandparents start with large text and **Viewer** perspective (`关爱视角`), while parents and nannies start with standard text and **Caregiver** perspective (`照护视角`). Both perspective (`viewMode`) and font size (`large`) are independently editable per member; haptics start on, quick bottle feeds use 120 ml and the timeline shows all entries. Timeline entries name the recorder, and family data syncs through optimistic merges over CloudBase PostgreSQL RPC. |
| Daily Care & Viewer Status | [miniprogram/pages/home/index.js](./miniprogram/pages/home/index.js), [miniprogram/utils/forecast.js](./miniprogram/utils/forecast.js), [miniprogram/utils/viewer.js](./miniprogram/utils/viewer.js) | In **Caregiver** mode: the **Today** view with a last-feed summary, a date stepper, four stats (keeping bottle intake separate from expressed breast milk while surfacing `吸 X ml` + a dedicated expressed-milk summary row with total volume, duration, and session count whenever pumping is logged, plus a side-by-side **奶量与吸奶** detail sheet with **＋ 记吸奶** / **＋ 记瓶喂** actions), an **Ask Yaya** pill at the top right, and a **Next feed ~HH:MM (window) ›** row when recent samples exist that opens the offline-instant Smart Forecast detail sheet (14-day recency-weighted daytime/nighttime feeding intervals excluding breast-pump sessions, next-feed window, single-bottle range, non-target recent bottle volume reference & schedule, circular 24-hour stool peak windows, daily/multi-day stool pattern detection, and post-feed gastrocolic reflex hints, refreshed once per minute on today), active timer banners right below, four primary quick tiles (**Nursing / Bottle / Diaper Change / Sleep**, where Diaper Change asks for stool or pee) plus **More…** that opens the type grid and a separate voice and text tab, a one-line **Growth Notes · N ›** entry with **＋** right below Quick Record, a timeline with plain record count, four wrap-safe filters, and a 5-row default preview with **展开全部 · 共 N 条**, nursing entry, 5–500 ml bottle logger (with automatic stock gram deduction for formula and optional left/right side selection for bottle-fed breast milk), 7-color stool swatches (biliary atresia & blood-stool alerts) with private blurred photos and unconfirmed quick-log support, wet-diaper counter, bath/care chips, sleep timer and manual duration preview with 30-minute to 3-hour presets, vaccine/fever (`<3m` urgent alert)/supplement logger without fabricated defaults, length/weight/head circumference steppers, and semantic natural-language quick entry. In **Viewer** mode: a status card on top (one-line headline with a live badge, a plain-count digest of feeds, sleep and diaper changes without stat grids or ml, a full-width **Daily Voice Brief** button, and an **Ask Yaya** pill hidden when AI is off), a **New Photos** strip with the latest moment and a **New** badge, a non-tappable read-only timeline showing 3 rows with **Show all**, and a one-line weight and next-vaccine summary that expands to details (hiding edit/delete buttons and private stool photos). The brief now uses the same age wording as the header. Daily Care, Trends and Meals share date arrows and a return-to-today action |
| Growth Moments & Photo Wall | [Growth Moments page](./miniprogram/pages/moments/index.js) | Open from **Family → Album**, the Viewer **Album** tab or Today. Toggle between chronological **Journal Feed** (`日记流`) and month-grouped **Photo Wall** (`照片墙`) with full-album swipe preview. Save a note of up to 1,000 characters, up to nine photos, or both with milestone tags. Supports CRDT-safe family likes (`♥`) and comments (with quick-reply chips and WeChat-style **voice comments** up to 60 seconds: hold to talk or tap to start/stop, with tap-to-play bubbles that sync through the family's media folder), and restricts Viewer edit/delete actions strictly to the member's own entries while allowing everyone to upload new photos. |
| Nursing | [miniprogram/pages/nursing/index.js](./miniprogram/pages/nursing/index.js) | Switching sides saves the completed side and starts the other at `00:00`. Ten seconds on the left and fifteen on the right produce two records. The daily list shows the count and time on each side. Tap either side to start. Pausing keeps the elapsed time. Resetting, discarding or switching a single-sided pump requires confirmation. Switching a pump keeps its volume and restarts the clock. Manual entry supports 1–45 minutes, including past dates. Use the daily list to edit a record or confirm its deletion. |
| Trends & Clinic | [miniprogram/pages/trends/index.js](./miniprogram/pages/trends/index.js) | Single-line date stepper + **芽芽解读** toolbar above 24-hour daily distribution lanes (separating feeding from a dedicated **吸奶** pumping lane with volume & duration, dashed upcoming feeding & stool forecast overlays, legend, 2×2 daily summary grid showing bottle intake vs expressed milk ml/duration/count, and smart rhythm & milk volume summary panel on today), 7-day bar charts (including independent **奶量ml** and **吸奶ml** views with 7-day totals and side-by-side daily breakdowns), sex-specific WHO `P3`/`P50`/`P97` growth curves (`Canvas 2D` + SVG fallback) with premature corrected-age switch, 0-12 month immunization checklist, and one-tap clipboard export of a pediatric clinic summary card |
| Meals and exercise | [miniprogram/pages/meals/index.js](./miniprogram/pages/meals/index.js) | **Family → Meals** opens a personal diary with meal photos, portions, calories, workouts, steps and 7/30-day charts. Expand the shared planner for six postpartum meals, hydration, delivery and stage settings, meal suggestions and allergen correlations. |
| Supply Inventory (JD Supported) | [miniprogram/pages/inventory/index.js](./miniprogram/pages/inventory/index.js), [miniprogram/utils/inventory-page.js](./miniprogram/utils/inventory-page.js) | Available in **Family → Supplies** (plus standalone subpage entry for formula round-trips). Single-line inline search + **＋ 登记** toolbar above all 8 baby, nursery & postpartum categories (formula, diapers, feeding gear, skincare & meds, apparel & bedding, travel gear, bath & household, toys & early learning) with 92 presets, clothing size tags (`52`–`90`), non-formula fallback, and smart consumable vs. durable UX so single-unit durables (baby cameras, kettles, strollers, bathtubs, clothes) show in-use status and quantity steppers without false low-stock alerts. Supports both single-item and multi-link batch smart import (concurrently resolving multiple pasted JD/Taobao/PDD links or SKUs with per-row preview, removal even while recognition is running, and one-tap batch save), opens JD items in the official WeChat Mini-Program (`wx91d27dbf599dff74`), and tracks opened-formula countdowns and weight-linked diaper warnings |
| Mine & Settings | [miniprogram/pages/mine/index.js](./miniprogram/pages/mine/index.js), [miniprogram/utils/version.js](./miniprogram/utils/version.js) | Inline Family Space & caregiver identity card (live cloud sync status badge, pending record/photo counts, classified error hints & **立即重试**, 8-character Family Code copy/share, multi-family switch, join/create family), multi-baby profile switcher & editor, instant-apply perspective selector (**Caregiver** / **Viewer**, streamlining Viewer preferences by hiding logger-only controls) and preferences (standard/large text, haptics, `90`–`180 ml` quick bottle volume, default timeline filter, and Yaya auto-speak synced with the assistant), plus brand/release info (`v1.5.30` with live WeChat `正式版`/`体验版`/`开发版` badge), WHO non-diagnostic disclaimer, and native privacy guide viewer |

### Browse the journal calendar

Month views reserve six rows so the controls stay put as you browse. Tap the month to choose from all twelve months. Tap the year to browse twelve years at a time, then select a month. On forms, only tapping a day or **Today** changes the field. **Back** cancels the year or month selection. The same shortcuts work in **Records → Calendar** and **Trends**.

Tap the date in daily care or meals to open the journal calendar. Its monthly summary shows active days, feeding totals, average sleep on days with sleep, and growth and meal counts. Dots mark feeding, diapers, sleep, and growth, care or meals. Tap a date to preview the baby’s age and that day’s entries. Tap the date again or choose **View this day** to open it. Forms use the same calendar inline.

An entry counts on its logged date. Each filled meal slot and each day with recorded water adds one entry. Overnight sleep contributes time to each day it spans, and paused intervals are excluded.

### Personal meals and exercise

Open **Family → Meals**. The pregnancy owner can also open **Diet and exercise** from **Today**. Log any number of entries at the same time or under the same name. Save a photo alone, type the meal’s calories or pick foods and adjust quantities. A meal total overrides its items. Unknown values stay pending. Daily intake and activity energy are separate. The 7- and 30-day averages exclude missing and incomplete days for the selected metric.

**Pick foods.** In the meal editor, tap a recent food or open the [illustrated library](./docs/design/screens/food-overview.jpg). Browse by category or search the entire library. Tap **＋** to add several items in succession, the checkmark to remove one, or a name to change the portion. Review the meal, then save it.

All 2,254 built-in foods have [offline, AI-generated illustrations](./docs/design/screens/food-photos.jpg). Similar varieties and serving formats share some of the 933 images. Each thumbnail is embedded in the app and displays without a download or cropping a larger image. If one fails, only that thumbnail switches to a [built-in illustration](./docs/design/screens/food-fallback.jpg) or a bowl icon. You can still select foods and edit portions. Use the food name and portion fields to check what you are logging. The pictures do not determine quantities or nutrition.

**My foods.** Tap **＋ 自建** and enter a name and a serving in grams or milliliters. A photo and calories per 100 units are optional. Save the template alone or add a serving to the draft. Use the pencil in **我的食物** to edit or remove a template. Templates and their photos stay on this device, scoped to the family, member and profile. Changes leave saved meals intact. Clearing local data can remove templates.

Each member’s additions and photos are private to that account and profile. During pregnancy, only the owner can use the personal diary. Existing meal slots and the water tracker stay shared. Adding a personal portion to a shared meal counts it once and keeps the family entry intact. The offline table includes 2,120 food names from [TFDA](https://data.gov.tw/dataset/8543) and [USDA](https://fdc.nal.usda.gov/download-datasets/). Portion conversions, photo estimates and weight-based exercise estimates are approximate.

When Yaya is enabled, request a draft from a meal photo, a nutrition label, a workout screenshot or a description. Voice input uses transcription first. Review before saving. For sync, apply [the private diary migration](./cloudbase/migrations/20261223230000_private_wellness.sql) after the earlier care migrations, then update the harness before the client. The self-hosted gateway also supports optional WeRun import using the existing WeChat login settings. Configure WeRun and its privacy disclosure in WeChat before device testing. Each import requires user action and saves only a confirmed daily total. Steps can always be entered by hand.

### Shared meals and expressed milk

The shared meal picker covers 254 everyday Chinese and postpartum foods in ten categories. Each has a distinct thumbnail that matches the personal library. Search by name, regional alias, benefit tag or pinyin initials, apply a slot-tailored postpartum combo, pick a frequently used food from **最近常吃**, or enter any custom dish name in one tap. In an empty meal slot, **沿用昨日** copies the foods from yesterday’s matching slot. Catalog servings contribute to the 5-group dietary diversity bar, protein, iron, calcium and fiber estimates, and 48-hour allergen correlation in both the Mini-Program and the Rust harness. [Food catalog](./miniprogram/utils/food-catalog.js)

Choose **吸奶器** in Nursing to record 5–500 ml expressed from both, left or right sides (`双侧`, `左侧`, `右侧`). Use the timer, enter a duration of up to 60 minutes, or save volume alone. The journal (Home Today card & **奶量与吸奶** sheet, Trends 24-hour **吸奶** lane & 7-day **吸奶ml** chart, Calendar month/day summaries, and Pediatric Visit card) and assistant (`pumpedMl`, `pumpedMinutes`, `pumpedCount`) total expressed volume, duration, and sessions separately from baby's bottle intake so milk pumped and later bottle-fed is never double-counted. Direct nursing contributes minutes, and bottle intake is recorded when the baby drinks the milk. [Nursing page](./miniprogram/pages/nursing/index.js)

### Using the AI assistant

The Mini-Program uses `wx.request` to send `POST /api/v1/chat`, `POST /api/v1/chat/stream`, `POST /api/v1/chat/jobs` (plus `GET /api/v1/chat/jobs/{id}` and `POST /api/v1/chat/jobs/{id}/cancel`), `POST /api/v1/speech/asr` and `POST /api/v1/speech/tts` under the whitelisted CloudRun OpenAPI URL `https://<your-env-id>.api.tcloudbasegateway.com/v1/cloudrun/anxinya-harness`. Chat requests carry `Authorization: Bearer <wechat_jwt>`, `familyCode`, `sessionId`, `activeBabyId`, `day`, `message`, `images` and an optional single-baby draft; speech requests carry the same `Authorization` and `familyCode`, routing voice input and 64 kbps reply speech synthesis through the admin-managed MiniMax provider (`asr-1.0` and `t2a_v2`, defaulting to `speech-2.8-turbo` with the crisp 「班味女社畜」 `Chinese_worker_female` voice, `/admin` voice catalog lookup & inline audio audition, and automatic stock-profile and HTTPS Mandarin MP3 fallback for TTS) while configuring `wx.setInnerAudioOption` so iOS silent-mode devices play replies audibly without exposing vendor credentials on the device. [CloudBase HTTP API access](https://docs.cloudbase.net/en/run/develop/access/sdk-api)

Opening the assistant sends a background `GET /health` to the same service at most once every 45 seconds. On cold launch, the first message waits for family sync so membership can be registered. If the gateway reports HTTP 503 or `SERVICE_NOT_READY`, chat retries once after 1.2 seconds. A 401 triggers one token refresh. A timeout or interrupted connection keeps the original question, attachments and partial answer together for manual retry.

Chat routes and `/api/v1/admin/playground*` accept optional `provider`, `model`, `thinkingEffort` (`off` | `low` | `medium` | `high`, default `medium`) and legacy boolean `thinking` fields. The server resolves the selection against the platform’s enabled providers and models. Anthropic routes map `low` / `medium` / `high` to `budget_tokens` (`1024` / `4096` / `12000`), and OpenAI-compatible routes send `reasoning_effort` (plus `thinking` for DeepSeek, GLM and Kimi, while accepting either `reasoning_content` or `reasoning`). If an upstream model rejects optional thinking parameters with HTTP 400, the harness strips `reasoning_effort` first and then any remaining thinking parameters and retries automatically. Setting `thinkingEffort` to `off` omits upstream thinking budgets and suppresses reasoning chunks from the stream.

Over HTTPS and in DevTools, the Mini-Program requests chunked SSE on the first turn, including on iOS, and reads a buffered SSE or JSON body from that same request when needed. On real devices over cleartext `http://` gateways or when `enableChunked` triggers a pre-chunk Cronet/unsupported error, the client automatically streams live `status`, `reasoning`, `delta` and `done` events via cursor-based HTTP long-poll jobs (`/api/v1/chat/jobs`, with `/cancel` on Stop and transparent fallback to `POST /api/v1/chat` if the server returns 404/405/501). SSE and job `status.stage` can be `journal`, `photo`, `thinking` or `writing`. Redacted reasoning arrives in `reasoning.text` and answer text in `delta.text`. The final `done` contains `message`, `sessionId`, `provider`, `model`, `proposedActions` and optional `followUps`. Older deployments can still supply the answer while the device suggests follow-ups.

When enabled, local history is scoped to the family, member, stage, profile and permission scope. Each scope holds up to 20 threads, 32 messages per thread and 256 KiB in total. Older conversations with unverified ownership stay hidden. Photos use local references and require re-selection after expiry. New scoped conversations do not write shared family memory. Deleting a local thread leaves confirmed records and server-side conversations intact.

The family RPC checks the caller’s identity, family membership and per-family AI access (`ai_enabled`, default `false`) before any model call. Anonymous tokens and missing or invalid identities receive 401 `WECHAT_AUTH_REQUIRED`, nonmembers receive 403 `FAMILY_FORBIDDEN`, and families not yet enabled for AI receive 403 `AI_NOT_ENABLED` while regular journal sync and private photo storage stay unaffected. Operators grant or revoke family AI access in `/admin` (`PUT /api/v1/admin/families/{code}/ai-access`). Before contacting an upstream model, deterministic pediatric safety triage (`harness/src/triage.rs`) checks active red-flag symptoms in the caregiver’s message and journal records (`<3m` fever `>= 38°C`, pale/acholic stools, blood or mucus-blood stools, currant-jelly stools, and breathing/consciousness emergencies), prepending an authoritative `> 就医提醒` banner and providing immediate fallback guidance if upstream models or streams fail. The active baby’s recent care (14 days for feeding and stool records to align with `forecast.js`, 7 days for general entries), meals, growth measurements, milestone text and tags, and 8-category inventory go to the selected chat model, and `baby_context_analyze` computes deterministic 14-day feeding windows, single/daily milk-volume references, and circular 24-hour stool rhythm forecasts while emphasizing responsive on-demand feeding. The vision model reads attachments when the chat model accepts text only. Replies can propose text-and-tag growth moments, meals, measurements, nursing or pumping, bottle feeds, sleep, stool, urine, care, health and inventory. Saving a card requires caregiver confirmation. Formula volume can be logged without selecting stock. A linked formula item also updates inventory. [Assistant page](./miniprogram/pages/agent/index.js)

Family histories, `USER.md`, `MEMORY.md`, recall and reflection revisions share the verified family scope across devices and CloudRun replicas. The backend checks the chat selection and looks up the configured vision route when needed. Operators manage global prompts and `SKILL.md` in the password-protected console. [Rust Harness](./harness)

### Sharing a growth moment

The Growth Moments card on Daily Care shows the active baby’s latest note, date and milestone tag, plus up to four recent photos. The badge on the fourth photo counts the remaining photos. Tap a thumbnail to browse that entry’s photos in order, or tap the card to open the album. The daily timeline also shows thumbnails. Synced photo links are cached per family and can be used on startup while still valid.

Use **Write a moment** on the Daily Care banner to open the composer. You can add photos in several batches, remove individual images, and edit a saved entry from the album or timeline. Photos stay on the device while offline. Family sync publishes the gallery in its original order when every photo is available in private Storage. Deleting a moment asks for confirmation. The assistant receives milestone text and tags. Gallery images go to chat only when a caregiver attaches them there. [Growth Moments page](./miniprogram/pages/moments/index.js)

### Recording growth measurements

On Daily Care, tap the age badge to open the baby’s profile. To record vitamin D3, open **Health → Supplements/medicine**.

Open **Growth measurements** in Daily Care. Choose **Weight only** for a home weigh-in, **All three** for a checkup, or tap weight, length and head circumference individually. Each control displays the previous measurement as an unconfirmed reference (`参考上次` with one-tap **确认沿用**) or starts blank until you adjust and save. Tap a timeline entry to add or remove a measurement. Only confirmed fields (`weight`, `length`, `head`) are saved and synced. The ＋ on the growth tile opens the measurement drawer so caregivers explicitly confirm or enter values instead of silently repeating previous entries.

Voice quick entry separates clock times from quantities (such as `8点喝奶120毫升` or `喝奶85毫升`), parses Chinese decimal temperatures (`38度5`), and accepts phrases such as `体重10.4斤` (5.2 kg) and `体重5.2 身长58` (5.2 kg and 58 cm) without fabricating missing measurements or stool attributes; missing or extreme readings surface a review hint in the drawer. Each WHO curve plots entries containing its measurement and has a shortcut to log that measurement alone. The pediatric visit card lists the values recorded in each entry. Diaper size reminders use the latest recorded weight, even after a newer length or head measurement.

In **Trends → WHO growth curve**, choose 1 week, 1 month, 3 months, 6 months or 12 months. The weekly window ends on the selected day and shows a full week on the day of birth. The monthly view shows the first month through day 30, then the most recent 30 days. Tap a point or step between readings to see its exact value, date, time, age and change since the previous measurement. The inspector shows the P3–P97 range and P50 median interpolated from the monthly WHO table, with an **Edit** button for that entry.

### CLI Commands & Environment Variables

| Command | Purpose |
| --- | --- |
| `npm run verify` | Runs `npm run check:mp` followed by `npm test` |
| `npm run harness:test` | Runs the Rust unit and integration tests |
| `npm run harness:serve` | Builds and starts the release binary using the CloudBase runtime variables. Use `-- --bind 127.0.0.1:9000 --data-dir <dir>` for isolated local development |
| `npm run check:mp` | Validates Mini-Program & Cloud Function structure, page/component registration, WXML/WXSS syntax, handler bindings, `< 2 MiB` client bundle budget, and WeChat `wcc`/`wcsc` compilation via [scripts/check-mp.mjs](./scripts/check-mp.mjs) |
| `npm test` | Executes the assistant chat and journal-card tests, behavioral tests, CloudBase PostgreSQL and family isolation, concurrent merge, JD parser, and compiler-fixture tests via `node --test` |
| `npm run prepare` | Copies the client template on first use and preserves existing local settings |
| `npm run upload:mp -- [-v <version>] [-d <description>]` | Uploads an experience build using the local AppID and client settings (defaults `-v` to `APP_VERSION` in [miniprogram/utils/version.js](./miniprogram/utils/version.js)) |
| `npm run devtools:open` | Opens this project in WeChat DevTools via CLI ([scripts/devtools.mjs](./scripts/devtools.mjs)) |
| `node scripts/devtools.mjs calendar` | Checks month navigation, activity dots, daily and monthly summaries, and 390 px layout in both text sizes with an in-memory journal. Returns to today. |
| `node scripts/devtools.mjs growth-moments` | Checks growth point selection after scrolling, photo sizes on Daily Care, the timeline and the album, and horizontal overflow at 390 px in both text sizes using an in-memory journal. |
| `node scripts/devtools.mjs agent` | Checks the assistant title, six model choices, thinking effort selector and horizontal overflow at 390 px in both text sizes. Restores the simulator’s preferences. |
| `npm run devtools:e2e` | Checks family sync, invites, care entry, JD imports, five tabs and the 254-food picker. At 390 px both text sizes exercise the four scenarios, a live gateway reply, history restoration, contextual entries and confirmed batch saves in a disposable journal. |
| `npm run cloud:deploy -- <env-id>` | Maintenance command for the archived native journal function |

| Environment Variable | Default | Description |
| --- | --- | --- |
| `WECHAT_DEVTOOLS_CLI` | `/Applications/wechatwebdevtools.app/Contents/MacOS/cli` | Custom path to the WeChat DevTools `cli` binary |
| `WECHAT_DEVTOOLS_AUTO_PORT` | Local port selected per calendar build, `9421` for the full suite | Overrides the DevTools automation WebSocket port. Calendar checks reuse a running simulator when its checkout, Mini-Program files and project configuration match. |
| `ALLOW_TMP_DEVTOOLS` | unset | Set to `1` to explicitly allow simulator commands from a checkout under `/tmp` or `/private/tmp` |
| `WECHAT_APPID` | Local private project AppID | Overrides the AppID for `npm run upload:mp` |
| `PORT` | `9000` | HTTP listener on all interfaces. Override with `serve --bind <address:port>` |
| `DATABASE_URL` | *(unset)* | Enables single-server self-hosted mode via direct PostgreSQL 17 TCP (`postgres://...`), replacing `CLOUDBASE_GATEWAY_URL` and `CLOUDBASE_APIKEY` |
| `DATABASE_APP_ROLE` | `anxinya_app` | Non-superuser `NOBYPASSRLS` PostgreSQL role assumed via `SET LOCAL ROLE` inside every self-hosted transaction |
| `SPROUT_PUBLISHABLE_KEY` | required in self-hosted mode | Public client bearer token for `/auth/v1/*` WeChat login exchange |
| `SPROUT_ALLOW_ANON_RPC` | `false` when `WECHAT_APPID` & `WECHAT_SECRET` are set | Set to `true` only in headless local setups without WeChat credentials; `false` requires a verified WeChat JWT on `/v1/rdb/rest/rpc/anxinya_rpc` |
| `SPROUT_JWT_SECRET` | server secret (`>= 32` bytes) | Distinct HMAC-SHA256 secret signing access/refresh JWTs and local media download URLs in self-hosted mode |
| `SPROUT_MEDIA_DIR` | `/var/lib/sprout/media` | Local directory storing per-family attachments (`<familyCode>/<name>`) in self-hosted mode when `SPROUT_COS_*` is unset |
| `SPROUT_PUBLIC_BASE_URL` | *(derived from `Host`)* | Optional canonical external origin (e.g. `https://sprout.example.com`) for `fullSignedURL` responses |
| `SPROUT_COS_BUCKET` | *(unset)* | Optional Tencent Cloud COS bucket name (`<name>-<appid>`) for offloading self-hosted family media to private COS with pre-signed HTTPS URLs |
| `SPROUT_COS_REGION` | *(unset)* | Tencent Cloud COS region paired with `SPROUT_COS_BUCKET` (e.g. `ap-beijing`) |
| `SPROUT_COS_SECRET_ID` | *(unset)* | Least-privilege CAM `SecretId` for COS object upload and V5 URL signing |
| `SPROUT_COS_SECRET_KEY` | *(unset)* | Least-privilege CAM `SecretKey` paired with `SPROUT_COS_SECRET_ID` |
| `WECHAT_SECRET` | server secret | Official WeChat Mini-Program AppSecret paired with `WECHAT_APPID` for `/auth/v1/provider/token` `jscode2session` exchange |
| `CLOUDBASE_GATEWAY_URL` | required in CloudBase mode | PostgreSQL gateway origin, `https://<your-env-id>.api.tcloudbasegateway.com` |
| `CLOUDBASE_PUBLISHABLE_KEY` | required in CloudBase mode | Public gateway key for caller-scoped RPCs |
| `CLOUDBASE_APIKEY` | server secret | Service-role key for platform settings and selected-family admin operations in CloudBase mode |
| `ANXINYA_MASTER_KEY` | server secret | Stable, high-entropy secret used to derive the AES-256-GCM key for vendor credentials |
| `ANXINYA_ADMIN_PASSWORD` | server secret | Console password, admin API Bearer credential and session signing secret |
| `ANXINYA_ADMIN_LOCAL_ONLY` | `false` (`true` in `deploy/selfhost/`) | Rejects proxied or non-loopback `Host` requests to `/admin` and management APIs with HTTP `404` so `/admin` is reachable only via local SSH tunnel (`127.0.0.1:9000`) |
| `WECHAT_CLOUD_ENV` | *(empty)* | Default `wx.cloud` environment ID used by `npm run cloud:deploy` when not passed as a CLI argument |

### Self-Host on a Single Linux Server

Run PostgreSQL 17, `anxinya-harness` and Caddy on one server with zero Mini-Program code changes:

1. Copy [`deploy/selfhost/.env.example`](./deploy/selfhost/.env.example) to `deploy/selfhost/.env`, run `chmod 600 deploy/selfhost/.env`, and set strong secrets (`POSTGRES_PASSWORD`, `SPROUT_PUBLISHABLE_KEY`, `SPROUT_JWT_SECRET`, `ANXINYA_MASTER_KEY`, `ANXINYA_ADMIN_PASSWORD`), plus `WECHAT_APPID` and `WECHAT_SECRET`.
2. Start the stack from `deploy/selfhost/`:
   ```bash
   docker compose -f deploy/selfhost/docker-compose.yml up -d --build
   ```
   [`init-db.sh`](./deploy/selfhost/init-db.sh) enables `pgcrypto`, creates non-superuser `NOBYPASSRLS` roles (`anxinya_app`, `anxinya_owner`, `anon`, `authenticated`, `service_role`), applies [`cloudbase/migrations/*.sql`](./cloudbase/migrations) in order, and enforces `FORCE ROW LEVEL SECURITY`. PostgreSQL binds strictly to `127.0.0.1:5432`.
3. Leave `SPROUT_DOMAIN=:80` during initial IP bootstrap before ICP filing finishes; once DNS resolves to your server, set `SPROUT_DOMAIN=sprout.example.com` and `SPROUT_PUBLIC_BASE_URL=https://sprout.example.com` so [`Caddyfile`](./deploy/selfhost/Caddyfile) enables automatic Let's Encrypt HTTPS with unbuffered SSE (`flush_interval -1`).
4. In `miniprogram/config.local.js`, set `envId: 'sprout-selfhost'`, `baseUrl: 'https://sprout.example.com'` and `publishableKey` matching `SPROUT_PUBLISHABLE_KEY`, then add `https://sprout.example.com` to WeChat `request` and `downloadFile` legal domains (`mp.weixin.qq.com`). By default `anxinya-harness` binds `127.0.0.1:9000` on the host and `Caddyfile` blocks `/admin` on the public edge; open an SSH tunnel (`ssh -L 9000:127.0.0.1:9000 user@server`) and visit `http://127.0.0.1:9000/admin` to configure LLM vendor keys, AI access, and family join locks. Caregivers can also lock new-member joins directly from the **Mine** tab once all family members have joined.

### Deploy and administer CloudBase Run

1. Use PostgreSQL 17 in your CloudBase environment. For a fresh database, apply the SQL migrations in filename order. For an existing deployment, apply only outstanding migrations and retain the deployed token-hash prefix so provisional family identities still resolve. [SQL migrations](./cloudbase/migrations)
2. Build with `docker build -t anxinya-harness harness`. Deploy as CloudBase Run service `anxinya-harness` with the variables above and container port `9000`. Enable CloudRun OpenAPI access for the Mini-Program. Route the environment HTTPS domain’s `/admin`, `/api/v1/*` and `/health` paths to the same service for browser access. The health response is exactly `{"ok":true,"service":"anxinya-harness","runtime":"rust"}`. [Dockerfile](./harness/Dockerfile)
3. Open `https://<your-cloudrun-domain>/admin`, sign in and enter the API key issued by each vendor you use. The platform defaults for chat and vision are Kimi `k3.1-pro`. All eight models in the stock picker accept images. On Kimi Code the harness maps the existing picker names to `k3` and `k3.1-pro` and calls `k3.2-flash` directly. MiniMax M4 uses `MiniMax-M4`. The harness sends the public ID `deepseek-v4.1-flash` as `deepseek-v4-flash` on `api.deepseek.com`. Older saved factory catalogs on the original endpoints gain the new presets automatically. For a customized model list, add and enable the IDs you want to offer. The console also supports custom HTTPS OpenAI/Anthropic endpoints, HTTP(S) outbound proxies and an eight-token connectivity probe. Vendor keys are encrypted in PostgreSQL. Preserve the master key with backups.
4. Edit prompts and global skills, roll back skill revisions, configure stdio/HTTP MCP, toggle per-family Yaya AI access (`AI Enabled` / `AI Disabled`) or new-member join locks (`PUT /api/v1/admin/families/{code}/join-lock`), or select a family for memory inspection, recall and revision rollback. The multimodal playground uses temporary conversation state and supports four thinking effort levels (`Off` / `Low` / `Medium` / `High`). External MCP servers run in the operator playground and offline CLI. Consumer tools receive the verified family’s data.
5. `POST /api/v1/admin/login` takes `{"password":"…"}` (protected by sliding-window brute-force rate limiting) and returns a signed 12-hour `HttpOnly; SameSite=Strict` cookie with `Secure` over HTTPS. `GET /api/v1/admin/session` reports authentication and `POST /api/v1/admin/logout` clears the cookie. Automation can use `Authorization: Bearer <admin-password>` on management endpoints. Password rotation invalidates existing sessions.

Consumer calls go to `anxinya_family_agent_rpc` with the publishable key and the caller’s WeChat JWT. Platform settings and skills go to `anxinya_platform_admin_rpc` with the service role. Selecting a family in the console enables its authorized `adminOverride` RPC. The explicit `--data-dir <dir>` development backend stores JSON on disk. Keep a separate backup of legacy local SQLite data, which lacks a verified family association.

## Architecture & Directory Layout

### Family identity and offline sync

Enable the official WeChat Mini-Program provider (`WX_MICRO_APP`, AppID `<your-wechat-appid>`) in your CloudBase environment. The client exchanges a one-time `wx.login()` code through CloudBase Auth (`/auth/v1`) for an access JWT and a refresh token. Family RPC calls, media uploads and signed URL requests use the JWT. The client caches the session per environment and refreshes it silently within two minutes of expiry. The family agent RPC accepts a signed WeChat JWT even when it omits `app_metadata.provider`. [CloudBase PostgreSQL authentication](https://docs.cloudbase.net/en/authentication-v2/auth/auth-pg)

Before the first successful WeChat sign-in, a device can sync under a provisional `tcb_` identity when the gateway is reachable. On verified sign-in, the RPC uses the existing `clientToken` to migrate family memberships and creation receipts to the WeChat `OPENID`. The app keeps the selected family, unsynced records and pending member preferences. If authentication later becomes unavailable, the journal stays editable locally and retries sync under the bound account.

```text
.
├── project.config.json            # Mini-Program & CloudBase config (miniprogramRoot + cloudfunctionRoot)
├── project.private.config.example.json  # Template for the ignored private WeChat project settings
├── package.json                   # Verification, DevTools E2E & cloud deploy scripts
├── cloudbase/
│   └── migrations/                # Versioned PostgreSQL 17 schema & SECURITY DEFINER RPC migrations
├── deploy/
│   └── selfhost/                  # Turnkey single-server Docker Compose, Caddyfile, .env.example & init-db.sh
├── cloudfunctions/
│   └── anxinya-sync/              # Archived journal function for older deployments and regression fixtures
├── harness/                       # CloudRun Dockerfile, Rust service, domain data, built-in skills and API tests
├── miniprogram/                   # Shippable Mini-Program client package (under 2 MiB)
│   ├── app.js                     # App lifecycle, invite query capture & family/cloud bootstrap
│   ├── app.json                   # WebView renderer, routes, global components & custom tabBar
│   ├── app.wxss                   # Shared styling, day and night palette import & large-text rules
│   ├── custom-tab-bar/            # Symmetric 5-slot bar (Today · Records · "+" · Family · Mine)
│   ├── assets/                    # Local illustrations, embedded food thumbnails and sample media
│   ├── components/                # calendar-picker, date-field, baby-header, bottom-sheet and journal entry controls
│   ├── pages/                     # home, trends, meals, inventory, mine (tabs), moments, nursing and agent (subpages)
│   ├── templates/                 # Shared WXML templates (journal, calendar, visits, family & tasks)
│   └── utils/                     # Domain modules (family, family-page, workspace, cloud, store, storage, inventory, records, forecast, trends, who, version)
├── scripts/
│   ├── check-mp.mjs               # Structural, AST, cloud function, bundle-size & WCC/WCSC compiler audit
│   └── devtools.mjs               # WeChat DevTools CLI launcher, cloud deployer & live simulator E2E runner
└── tests/                         # Automated tests (home, forecast, trends-meals, inventory, mine, jd, family-client, family-cloud, audit)
```

## Developer Verification & Release Setup

<details>
<summary>Enabling Live WeChat DevTools Automation, Domain Allowlist & Privacy Declarations</summary>

1. **Enable the IDE service port for an explicitly requested simulator run or upload.**
   - Open WeChat DevTools (`/Applications/wechatwebdevtools.app`) and sign in via WeChat QR code.
   - Open **Settings -> Security Settings** and turn **Service Port** **On**.
   - Use a 390 px simulator. The calendar check exercises the calendar on Daily Care. The full end-to-end runner sends a greeting to the deployed CloudRun assistant, checks the rendered reply, reopens its history, confirms two fixture cards, and saves and deletes a 120 ml pump record in a disposable fixture. In both text sizes it creates, edits and deletes a multi-photo moment and measures all three gallery layouts. It also checks that dismissing the live meal picker preserves the selected foods.
   - The clipboard test copies a sample shopping link to the simulator clipboard and pastes it into an inventory draft. The runner taps the native agreement button if the privacy prompt appears. The assistant photo check uses a bundled image in a draft.
2. **Production request domains**:
   - The assistant and journal share the gateway origin `https://<your-env-id>.api.tcloudbasegateway.com`. List it under **Development Management → Development Settings → Server Domain → `request` Legal Domains** on `mp.weixin.qq.com`. For JD imports, the updated harness fetches allowed product pages through `POST /api/v1/inventory/jd-page`. Until it is deployed, caregivers can paste a share title or fill the item name manually. [Gateway routes](./harness/src/server.rs)
3. **WeChat Console Privacy Declarations**:
   - Declare album/camera (`wx.chooseMedia`), microphone (`wx.getRecorderManager`), and clipboard (`wx.getClipboardData` / `wx.setClipboardData`) usage in the WeChat Mini-Program console privacy settings.

</details>

---

## License

Released under the [MIT License](./LICENSE).

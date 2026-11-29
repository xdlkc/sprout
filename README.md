# Anxinya (`anxinya`)

English | [简体中文](./README.zh-CN.md)

A native WeChat Mini-Program MVP for 0-12 month infant daily care logging, WHO growth & immunization tracking, postpartum meal nutrition, and baby supply inventory management, with Tencent CloudBase PostgreSQL & WeChat CloudBase dual-mode family-code isolation and JD.com product import. An optional assistant connects the journal to a dedicated Rust Agent Harness.

**Scope & Boundaries**: Runs natively in WeChat Mini-Program (`miniprogramRoot: "miniprogram/"`, `cloudfunctionRoot: "cloudfunctions/"`) with a local-first + CloudBase optimistic-merge store. Out of the box, the client connects to the Tencent CloudBase PostgreSQL environment (`<your-env-id>`) through a `SECURITY DEFINER` RPC boundary (`public.anxinya_rpc`) and PG Storage (`anxinya` bucket) while retaining full compatibility with native WeChat CloudBase (`wx.cloud` + `cloudfunctions/anxinya-sync`). Every family workspace is isolated by a random 8-character uppercase alphanumeric Family Code (`[A-Z0-9]{8}` containing both letters and digits) and server-side caller identity verification, while the journal remains readable and editable offline. Zero community feed clutter, ads, or mall distractions.

## Quick Start

### 1. Open in WeChat DevTools & Sync Across Devices

1. Launch **WeChat DevTools** (`/Applications/wechatwebdevtools.app`) and import this repository root (`.`).
2. On the Daily Care sample banner, choose **录入我的宝宝** (Enter my baby) to set a nickname, birth date, sex, gestational age and delivery mode. Saving clears the selected sample journal and removes untouched sample siblings. Turn off the clear-samples switch to keep the example. The profile list also supports adding a separate baby and confirming profile deletion.
3. Open **Family Space** at the top left. The badge confirms when WeChat has signed in silently and cloud sync is connected. Open the Mini-Program with the same WeChat account on another device to find your synced families.
   - The drawer shows your 8-character Family Code and lets you share an invite card (`?familyCode=XXXXXXXX`) with another caregiver.
   - To join, open an invite or enter the code, check the family preview and choose your role. Add a display name if you like, then tap **确认加入家庭** (Join family). After joining, open **Family Space → Edit my identity and preferences** to change your settings.
   - Optional WeChat `wx.cloud` mode: if you prefer a native WeChat DevTools `wx.cloud` environment (`cloud1-...`), run `npm run cloud:deploy -- <your-env-id>` to deploy `cloudfunctions/anxinya-sync` and enter that environment ID in the **Family Space** drawer.

When WeChat asks for privacy consent to use the clipboard, choose a photo or record audio, the privacy guide opens above the current drawer. Tap its title to read it. Agreeing continues the action you started. If you decline, tap the same action whenever you want to try again. If the device blocks a copy, a dialog displays the full text. You can also long-press the family code, purchase link, visit-summary lines or assistant replies to select text.

### 2. Run Automated Verification

Requires Node.js `>=20`:

```bash
npm install
npm run verify
```

### 3. Connect the optional AI assistant

1. Start local Loom on the same computer at `http://127.0.0.1:4319` with a configured model. With Rust and Cargo installed, run `npm run harness:serve` from the repository root. The dedicated `anxinya-harness` service listens at `http://127.0.0.1:4399`. Its `GET /health` response is `{"ok":true,"service":"anxinya-harness","runtime":"rust"}`.
2. In DevTools, open **芽芽AI** beside Voice Quick Entry, **AI 识餐/营养** in Meals, or **AI 解读曲线** under the WHO chart. Tap the model pill in **芽芽智能助手** to select a provider and model, sync Loom’s catalog, or test the selected model. The project’s DevTools settings permit local HTTP requests.
3. For LAN debugging, set `ANXINYA_LAN_TOKEN` on the computer before starting `npm run harness:serve -- --bind 0.0.0.0:4399`. Enter the computer’s LAN IP and port in the assistant settings and paste the token into the LAN token field. The client stores these settings on the device and sends the token in the Bearer authorization header. Full desktop management is available on loopback. [Harness admin console](http://127.0.0.1:4399/admin)

## Core Capabilities & Scripts

### Feature Modules

The app has six native pages. Daily Care, Trends, Meals and Inventory are tabs. Nursing and the AI assistant open as subpages.

| Module | Entry | Core Interactive Controls |
| --- | --- | --- |
| Family Space & Isolation | [miniprogram/utils/family.js](./miniprogram/utils/family.js), [miniprogram/utils/cloud.js](./miniprogram/utils/cloud.js), [cloudbase/migrations/](./cloudbase/migrations), [cloudfunctions/anxinya-sync/index.js](./cloudfunctions/anxinya-sync/index.js) | Families share random 8-character alphanumeric codes or WeChat invite cards. Grandparents start with large text. Other roles, including parents and nannies, start with standard text. Haptics are on, quick bottle feeds use 120 ml and the timeline shows all entries. All four settings are also editable when adding a caregiver on this device. Timeline entries name the recorder, and family data syncs through optimistic merges over CloudBase PostgreSQL RPC or `wx.cloud`. |
| Daily Care | [miniprogram/pages/home/index.js](./miniprogram/pages/home/index.js) | Nursing entry and active timer controls, formula/expressed milk logger with automatic stock gram deduction, 7-color stool swatches (biliary atresia & blood-stool alerts) with private blurred photos, wet-diaper counter, bath/care chips, sleep timer and manual duration preview with 30-minute to 3-hour presets, vaccine/fever (`<3m` urgent alert)/supplement logger, length/weight/head circumference steppers, and natural-language quick entry. Daily Care, Trends and Meals share date arrows and a return-to-today action |
| Nursing | [miniprogram/pages/nursing/index.js](./miniprogram/pages/nursing/index.js) | Switching sides saves the completed side and starts the other at `00:00`. Ten seconds on the left and fifteen on the right produce two records. The daily list shows the count and time on each side. Start on the suggested side opposite the last drained side, pause, reset the current side, or discard it. Manual entry supports 1–45 minutes, including past dates. Use the daily list to edit a record or confirm its deletion. |
| Trends & Clinic | [miniprogram/pages/trends/index.js](./miniprogram/pages/trends/index.js) | 24-hour daily distribution lanes, 7-day bar charts, sex-specific WHO `P3`/`P50`/`P97` growth curves (`Canvas 2D` + SVG fallback) with premature corrected-age switch, 0-12 month immunization checklist, and one-tap clipboard export of a pediatric clinic summary card |
| Postpartum Meals | [miniprogram/pages/meals/index.js](./miniprogram/pages/meals/index.js) | Vaginal vs. C-section delivery toggle, 4 postpartum stages initially selected from the baby’s age, `-200ml` / `+200ml` hydration tracker, 6 meal slots with preset/custom food chips & photos, live protein/iron/calcium/fiber recalculation, and 48-hour maternal diet to infant symptom correlation |
| Supply Inventory (JD Supported) | [miniprogram/pages/inventory/index.js](./miniprogram/pages/inventory/index.js) | Import JD links, short links, SKUs or share text from the clipboard, keyboard or Save action. Both cloud modes fill the brand, name and category-specific pack size and retain a canonical link when the SKU is known. If a title is unavailable, the form shows what it found. Optional purchase fields expand on demand. JD items open in the official WeChat Mini-Program (`wx91d27dbf599dff74`) with a copy-link fallback. Inventory also supports Taobao and PDD share text, opened-formula countdowns and weight-linked diaper warnings |

### Meals and expressed milk

The QBB-style picker has 100 foods across eight categories, each with its own SVG illustration. Search by name, alias or pinyin initials, pick a frequently used food from **最近常吃**, or enter a custom name. In an empty meal slot, **沿用昨日** copies the foods from yesterday’s matching slot. Catalog servings contribute to the protein, iron, calcium and fiber estimates. [Food catalog](./miniprogram/utils/food-catalog.js)

Choose **吸奶器** in Nursing to record 5–500 ml expressed from both, left or right sides (`双侧`, `左侧`, `右侧`). Use the timer, enter a duration of up to 60 minutes, or save volume alone. The journal and assistant total expressed volume and sessions separately. Direct nursing contributes minutes, and bottle intake is recorded when the baby drinks the milk. [Nursing page](./miniprogram/pages/nursing/index.js)

### Using the AI assistant

Choose a feeding, meal-photo or growth prompt, or write a question. Each JSON request to `POST /api/v1/chat` includes the active baby, selected day, recent care and meals, growth measurements through that day, and inventory. Attach up to three camera or album photos to ask about a meal, a package or a care observation. Large selections are compressed on the device to fit the gateway request. For a text-only model the Harness routes images to its configured vision model and passes visual observations to the selected model. [Assistant page](./miniprogram/pages/agent/index.js)

Replies show tool calls, the skills read and any `vision.routed` event. Review a card and tap **一键记入手记** to save it to that baby’s journal. Cards support catalog and custom foods, individual growth measurements, direct nursing, pumping, bottles, sleep, dirty and wet diapers, care, health and inventory. The settings drawer also opens installed `SKILL.md` files, displays `USER.md` and `MEMORY.md`, searches past conversations and rolls back eligible revisions.

Local Loom supplies `kimi`, `glm`, `minimax` and `deepseek` through `http://127.0.0.1:4319/v1`. The Rust Harness uses Codex-style tool calling, loads skill instructions on demand, composes prompts and connects MCP servers over stdio or HTTP. Each Harness data directory (default `.anxinya-harness/`) holds its own Hermes-style persistent memory and SQLite FTS5 conversation index. Guarded self-evolution checks proposed edits, records revisions in an append-only ledger and verifies SHA-256 hashes before rollback. The desktop console manages providers, skills, MCP, prompts, memory and evolution. [Rust Harness](./harness)

### Recording growth measurements

Open **Growth measurements** in Daily Care. Choose **Weight only** for a home weigh-in, **All three** for a checkup, or tap weight, length and head circumference individually. Each control starts at the last known value for that measurement as of the entry time. Tap a timeline entry to add or remove a measurement. Only selected fields (`weight`, `length`, `head`) are saved and synced. The ＋ on the growth tile repeats the previous entry’s measurements and values.

Voice quick entry accepts phrases such as `体重10.4斤` (5.2 kg) and `体重5.2 身长58` (5.2 kg and 58 cm). Each WHO curve plots entries containing its measurement and has a shortcut to log that measurement alone. The pediatric visit card lists the values recorded in each entry. Diaper size reminders use the latest recorded weight, even after a newer length or head measurement.

### CLI Commands & Environment Variables

| Command | Purpose |
| --- | --- |
| `npm run verify` | Runs `npm run check:mp` followed by `npm test` |
| `npm run harness:test` | Runs the Rust unit and integration tests |
| `npm run harness:serve` | Builds the release binary and starts the local API and admin console |
| `npm run check:mp` | Validates Mini-Program & Cloud Function structure, page/component registration, WXML/WXSS syntax, handler bindings, `< 2 MiB` client bundle budget, and WeChat `wcc`/`wcsc` compilation via [scripts/check-mp.mjs](./scripts/check-mp.mjs) |
| `npm test` | Executes the assistant chat and journal-card tests, behavioral tests, CloudBase PostgreSQL & `wx.cloud` isolation, concurrent merge, JD parser, and compiler-fixture tests via `node --test` |
| `npm run devtools:open` | Opens this project in WeChat DevTools via CLI ([scripts/devtools.mjs](./scripts/devtools.mjs)) |
| `npm run devtools:e2e` | Checks sign-in, live CloudBase PG sync, family invites and preferences, all four tabs, seven logger drawers, Voice Quick Entry, JD clipboard import and sheet footers. At 390 px it checks Nursing and the AI assistant in both text sizes, all four Loom provider options, and the 100-food illustrated picker including pinyin search. |
| `npm run cloud:deploy -- <env-id>` | Deploys `cloudfunctions/anxinya-sync` with remote dependency installation to a native WeChat `wx.cloud` environment |

| Environment Variable | Default | Description |
| --- | --- | --- |
| `WECHAT_DEVTOOLS_CLI` | `/Applications/wechatwebdevtools.app/Contents/MacOS/cli` | Custom path to the WeChat DevTools `cli` binary |
| `WECHAT_DEVTOOLS_AUTO_PORT` | `9421` | WebSocket automation port used by `npm run devtools:e2e` |
| `ANXINYA_LAN_TOKEN` | *(unset)* | Bearer token required for assistant API calls from a LAN peer |
| `WECHAT_CLOUD_ENV` | *(empty)* | Default `wx.cloud` environment ID used by `npm run cloud:deploy` when not passed as a CLI argument |

## Architecture & Directory Layout

### Family identity and offline sync

The default PostgreSQL environment uses the official WeChat Mini-Program provider (`WX_MICRO_APP`, app ID `<your-wechat-appid>`). The client exchanges a one-time `wx.login()` code through CloudBase Auth (`/auth/v1`) for an access JWT and a refresh token. Family RPC calls, media uploads and signed URL requests use the JWT. The client caches the session per environment and refreshes it silently within two minutes of expiry.

Before the first successful WeChat sign-in, a device can sync under a provisional `tcb_` identity when the gateway is reachable. On verified sign-in, the RPC uses the existing `clientToken` to migrate family memberships and creation receipts to the WeChat `OPENID`. The app keeps the selected family, unsynced records and pending member preferences. If authentication later becomes unavailable, the journal stays editable locally and retries sync under the bound account.

```text
.
├── project.config.json            # Mini-Program & CloudBase config (miniprogramRoot + cloudfunctionRoot)
├── project.private.config.json    # Local IDE compile settings
├── package.json                   # Verification, DevTools E2E & cloud deploy scripts
├── cloudbase/
│   └── migrations/                # Versioned CloudBase PostgreSQL schema & SECURITY DEFINER RPC migrations
├── cloudfunctions/
│   └── anxinya-sync/              # Native wx.cloud function: OPENID auth, family isolation, merge & JD resolver
├── harness/                       # Dedicated Rust binary, domain data, built-in skills and API tests
├── miniprogram/                   # Shippable Mini-Program client package (under 2 MiB)
│   ├── app.js                     # App lifecycle, invite query capture & family/cloud bootstrap
│   ├── app.json                   # WebView renderer, routes, global components & custom tabBar
│   ├── app.wxss                   # Design tokens, sage-and-cream palette & elder large-text rules
│   ├── custom-tab-bar/            # 4-tab bar with elevated center "+" quick-entry trigger
│   ├── assets/                    # Local SVG illustrations & sample WebP media
│   ├── components/                # baby-header, bottom-sheet, logger-form, number-control, choice-group, quick-entry, record-list
│   ├── pages/                     # home, trends, meals, inventory (tabs), nursing and agent (subpages)
│   ├── templates/                 # Shared WXML templates (journal, family & date stepper)
│   └── utils/                     # Domain modules (family, family-page, workspace, cloud, store, storage, inventory, records, who)
├── scripts/
│   ├── check-mp.mjs               # Structural, AST, cloud function, bundle-size & WCC/WCSC compiler audit
│   └── devtools.mjs               # WeChat DevTools CLI launcher, cloud deployer & live simulator E2E runner
└── tests/                         # Automated tests (home, trends-meals, inventory, jd, family-client, family-cloud, audit)
```

## Developer Verification & Release Setup

<details>
<summary>Enabling Live WeChat DevTools Automation, Domain Allowlist & Privacy Declarations</summary>

1. **Enable IDE Service Port (for `npm run devtools:open`, `npm run devtools:e2e`, and `npm run cloud:deploy`)**:
   - Open WeChat DevTools (`/Applications/wechatwebdevtools.app`) and sign in via WeChat QR code.
   - Open **Settings -> Security Settings** and turn **Service Port** **On**.
   - For E2E, choose a 390 px simulator and start the local Harness with `npm run harness:serve`. The runner reads the provider catalog, converts an in-memory demo profile to a newborn, and saves and deletes a 120 ml pump entry there. On the connected journal it dismisses the meal picker and checks that the saved foods still match the original selection.
   - The clipboard test copies a sample shopping link to the simulator clipboard and pastes it into an inventory draft. The runner taps the native agreement button if the privacy prompt appears. The assistant photo check uses a bundled image in a draft.
2. **Production request domains**:
   - Before submitting the Mini-Program for production release on `mp.weixin.qq.com`, add `https://<your-env-id>.api.tcloudbasegateway.com` to **Development Management -> Development Settings -> Server Domain -> `request` Legal Domains**. JD lookup in PostgreSQL mode also uses `https://item.m.jd.com`. Allow the JD short-link and redirect hosts used by your imports from the [JD resolver allowlist](./miniprogram/utils/jd-html.js).
3. **WeChat Console Privacy Declarations**:
   - Declare album/camera (`wx.chooseMedia`), microphone (`wx.getRecorderManager`), and clipboard (`wx.getClipboardData` / `wx.setClipboardData`) usage in the WeChat Mini-Program console privacy settings.

</details>

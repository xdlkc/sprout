# Anxinya (`安心芽`)

English | [简体中文](./README.zh-CN.md)

A local-first native WeChat Mini-Program MVP for 0–12 month infant daily care logging, WHO growth & immunization tracking, postpartum meal nutrition, and baby supply inventory management.

**Scope & Boundaries**: Runs directly inside WeChat Mini-Program (`miniprogramRoot: "miniprogram/"`) using durable chunked local storage (`wx.setStorageSync` + saved media files) with zero backend server dependency, zero community feed clutter, and zero ad or mall distractions.

## Quick Start

### 1. Open in WeChat DevTools (Direct Use)

1. Launch **WeChat DevTools** (`/Applications/wechatwebdevtools.app`) and sign in via WeChat QR code.
2. Click **Import Project** and select this repository root (`.`).
3. Keep the configured `touristappid` for immediate local preview, or replace `"appid"` in [project.config.json](./project.config.json) and [project.private.config.json](./project.private.config.json) with your registered Mini-Program AppID to test on a physical phone via **Preview**.

### 2. Run Automated Verification

Requires Node.js `>=20`:

```bash
npm install
npm run verify
```

## Core Capabilities & Scripts

### Feature Modules

| Tab | Page | Core Interactive Controls |
| --- | --- | --- |
| Daily Care | [miniprogram/pages/home/index.js](./miniprogram/pages/home/index.js) | Dual L/R breastfeeding live timers & retroactive sliders, formula/expressed milk logger with automatic stock gram deduction, 7-color stool swatches (biliary atresia & blood-stool alerts) with private blurred photos, wet-diaper counter, bath/care chips, sleep timer, vaccine/fever (`<3m` urgent alert)/supplement logger, length/weight/head circumference steppers, natural-language quick entry, and Standard vs. Elder large-text toggle |
| Trends & Clinic | [miniprogram/pages/trends/index.js](./miniprogram/pages/trends/index.js) | 24-hour daily distribution lanes, 7-day bar charts, sex-specific WHO `P3`/`P50`/`P97` growth curves (`Canvas 2D` + SVG fallback) with premature corrected-age switch, 0–12 month immunization checklist, and one-tap clipboard export of a pediatric clinic summary card |
| Postpartum Meals | [miniprogram/pages/meals/index.js](./miniprogram/pages/meals/index.js) | Vaginal vs. C-section delivery toggle, 4 postpartum stage dietary chips, `-200ml` / `+200ml` hydration tracker, 6 meal slots with preset/custom food chips & photos, live protein/iron/calcium/fiber recalculation, and 48-hour maternal diet to infant symptom correlation |
| Supply Inventory | [miniprogram/pages/inventory/index.js](./miniprogram/pages/inventory/index.js) | Category search & filters, quick brand presets, smart e-commerce link/paste parser, 28-day opened-formula countdown, diaper weight-limit upgrade alert linked to latest infant weight, `-1` consume / `+` restock actions, and one-tap purchase link copy |

### CLI Commands & Environment Variables

| Command | Purpose |
| --- | --- |
| `npm run verify` | Runs `npm run check:mp` followed by `npm test` |
| `npm run check:mp` | Validates Mini-Program config, page/component registration, WXML/WXSS syntax, handler bindings, `< 2 MiB` bundle budget, and WeChat `wcc`/`wcsc` compilation via [scripts/check-mp.mjs](./scripts/check-mp.mjs) |
| `npm test` | Executes all 39 behavioral & compiler-fixture tests via `node --test` |
| `npm run devtools:open` | Opens this project in WeChat DevTools via CLI ([scripts/devtools.mjs](./scripts/devtools.mjs)) |
| `npm run devtools:e2e` | Drives all 4 tab pages and 8 logger drawers inside live WeChat DevTools via `miniprogram-automator` |

| Environment Variable | Default | Description |
| --- | --- | --- |
| `WECHAT_DEVTOOLS_CLI` | `/Applications/wechatwebdevtools.app/Contents/MacOS/cli` | Custom path to the WeChat DevTools `cli` binary |
| `WECHAT_DEVTOOLS_AUTO_PORT` | `9421` | WebSocket automation port used by `npm run devtools:e2e` |

## Architecture & Directory Layout

```text
.
├── project.config.json            # WeChat Mini-Program project config (miniprogramRoot: miniprogram/)
├── project.private.config.json    # Local IDE compile settings
├── package.json                   # Verification & automation scripts (excluded from upload bundle)
├── miniprogram/                   # Shippable Mini-Program package (< 300 KB)
│   ├── app.js                     # App lifecycle & global store bootstrap
│   ├── app.json                   # WebView renderer, routes, global components & custom tabBar
│   ├── app.wxss                   # Design tokens, sage-and-cream palette & elder large-text rules
│   ├── custom-tab-bar/            # 4-tab bar with elevated center "+" quick-entry trigger
│   ├── assets/                    # Local SVG illustrations & sample WebP media
│   ├── components/                # baby-header, bottom-sheet, logger-form, number-control, choice-group, quick-entry, record-list
│   ├── pages/                     # home, trends, meals, inventory
│   ├── templates/                 # Shared WXML templates (journal.wxml)
│   └── utils/                     # Pure domain modules (store, storage, records, timers, inventory, nutrition, who, vaccines, voice-parser)
├── scripts/
│   ├── check-mp.mjs               # Structural, AST, bundle-size & WCC/WCSC compiler audit
│   └── devtools.mjs               # WeChat DevTools CLI launcher & miniprogram-automator E2E runner
└── tests/                         # Node test suite & Mini-Program runtime simulator harness
```

## Developer Verification & Release Setup

<details>
<summary>Enabling Live WeChat DevTools Automation & Preparing for Upload</summary>

1. **Enable IDE Service Port (for `npm run devtools:open` and `npm run devtools:e2e`)**:
   - Open `微信开发者工具` (`/Applications/wechatwebdevtools.app`) and sign in by scanning the QR code with WeChat.
   - Open **Settings -> Security Settings** (`设置 -> 安全设置`) and turn **Service Port** (`服务端口`) **On**.
   - Run `npm run devtools:e2e` to execute live UI automation across all pages and bottom sheets.
2. **Production AppID & Privacy Declarations**:
   - Replace `"touristappid"` with your real `wx...` AppID in [project.config.json](./project.config.json) and [project.private.config.json](./project.private.config.json).
   - Before submitting for WeChat review, declare album/camera (`wx.chooseMedia`), microphone (`wx.getRecorderManager`), and clipboard (`wx.setClipboardData`) usage in the WeChat Mini-Program console privacy settings.

</details>

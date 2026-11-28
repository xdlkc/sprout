# Anxinya (`安心芽`)

English | [简体中文](./README.zh-CN.md)

A native WeChat Mini-Program MVP for 0–12 month infant daily care logging, WHO growth & immunization tracking, postpartum meal nutrition, and baby supply inventory management, with WeChat CloudBase (`微信云开发`) family-code isolation and first-class JD.com (`京东`) product import.

**Scope & Boundaries**: Runs natively in WeChat Mini-Program (`miniprogramRoot: "miniprogram/"`, `cloudfunctionRoot: "cloudfunctions/"`) with a dual-engine local-first + CloudBase sync store: every family is strictly isolated by a random 8-character uppercase alphanumeric Family Code (`[A-Z0-9]{8}` containing both letters and digits) and authenticated server-side via WeChat `OPENID`, while remaining 100% functional offline or before CloudBase deployment. Zero community feed clutter, ads, or mall distractions.

## Quick Start

### 1. Open in WeChat DevTools & Deploy Cloud Sync

1. Launch **WeChat DevTools** (`/Applications/wechatwebdevtools.app`) and import this repository root (`.`).
2. To enable multi-WeChat-account cloud sync across family phones:
   - Click the **CloudBase (`云开发`)** button in the WeChat DevTools top toolbar to provision or select your CloudBase environment (`cloud1-...`).
   - In the left Explorer, right-click `cloudfunctions/anxinya-sync` and select **Upload and Deploy: Cloud Install Dependencies** (`上传并部署：云端安装依赖`), or run `npm run cloud:deploy -- <your-env-id>`.
   - Even before deploying the cloud function, all features—including 8-character Family Code isolation, local multi-caregiver switching, and JD clipboard import—work immediately in local mode and automatically sync queued records once CloudBase is connected.

### 2. Run Automated Verification

Requires Node.js `>=20`:

```bash
npm install
npm run verify
```

## Core Capabilities & Scripts

### Feature Modules

| Module | Entry | Core Interactive Controls |
| --- | --- | --- |
| Family Space & Isolation | [miniprogram/utils/family.js](./miniprogram/utils/family.js), [cloudfunctions/anxinya-sync/index.js](./cloudfunctions/anxinya-sync/index.js) | Random 8-char alphanumeric Family Code generation, WeChat invite card sharing (`?familyCode=XXXXXXXX`), family preview & join onboarding, member identity roles (`妈妈`/`爸爸`/`奶奶`/`外婆`/`月嫂` + custom nickname), per-member UI preferences (Standard vs. Elder large-text, haptics, quick bottle `ml`, default filter), timeline recorder attribution, and optimistic concurrent merge sync |
| Daily Care | [miniprogram/pages/home/index.js](./miniprogram/pages/home/index.js) | Dual L/R breastfeeding live timers & retroactive sliders, formula/expressed milk logger with automatic stock gram deduction, 7-color stool swatches (biliary atresia & blood-stool alerts) with private blurred photos, wet-diaper counter, bath/care chips, sleep timer, vaccine/fever (`<3m` urgent alert)/supplement logger, length/weight/head circumference steppers, and natural-language quick entry |
| Trends & Clinic | [miniprogram/pages/trends/index.js](./miniprogram/pages/trends/index.js) | 24-hour daily distribution lanes, 7-day bar charts, sex-specific WHO `P3`/`P50`/`P97` growth curves (`Canvas 2D` + SVG fallback) with premature corrected-age switch, 0–12 month immunization checklist, and one-tap clipboard export of a pediatric clinic summary card |
| Postpartum Meals | [miniprogram/pages/meals/index.js](./miniprogram/pages/meals/index.js) | Vaginal vs. C-section delivery toggle, 4 postpartum stage dietary chips, `-200ml` / `+200ml` hydration tracker, 6 meal slots with preset/custom food chips & photos, live protein/iron/calcium/fiber recalculation, and 48-hour maternal diet to infant symptom correlation |
| Supply Inventory (JD Supported) | [miniprogram/pages/inventory/index.js](./miniprogram/pages/inventory/index.js) | One-tap clipboard import (`读取剪贴板`) & smart parser for JD (`【京东】https://3.cn/... 「...」`, `item.jd.com`, `u.jd.com`, JD SKUs & tokens) + Taobao/PDD, cloud short-link SKU resolver, `京东` badge, one-tap jump to the official JD WeChat Mini-Program (`wx91d27dbf599dff74`) with copy-link fallback, 28-day opened-formula countdown, and weight-linked diaper upgrade warning |

### CLI Commands & Environment Variables

| Command | Purpose |
| --- | --- |
| `npm run verify` | Runs `npm run check:mp` followed by `npm test` |
| `npm run check:mp` | Validates Mini-Program & Cloud Function structure, page/component registration, WXML/WXSS syntax, handler bindings, `< 2 MiB` client bundle budget, and WeChat `wcc`/`wcsc` compilation via [scripts/check-mp.mjs](./scripts/check-mp.mjs) |
| `npm test` | Executes all 62 behavioral, CloudBase `OPENID` isolation, concurrent merge, JD parser, and compiler-fixture tests via `node --test` |
| `npm run devtools:open` | Opens this project in WeChat DevTools via CLI ([scripts/devtools.mjs](./scripts/devtools.mjs)) |
| `npm run devtools:e2e` | Drives all 4 tabs, 8 drawers, family invite/preferences flow, and JD clipboard import inside live WeChat DevTools |
| `npm run cloud:deploy -- <env-id>` | Deploys `cloudfunctions/anxinya-sync` with remote dependency installation to the specified WeChat CloudBase environment |

| Environment Variable | Default | Description |
| --- | --- | --- |
| `WECHAT_DEVTOOLS_CLI` | `/Applications/wechatwebdevtools.app/Contents/MacOS/cli` | Custom path to the WeChat DevTools `cli` binary |
| `WECHAT_DEVTOOLS_AUTO_PORT` | `9421` | WebSocket automation port used by `npm run devtools:e2e` |
| `WECHAT_CLOUD_ENV` | *(empty)* | Default CloudBase environment ID used by `npm run cloud:deploy` when not passed as a CLI argument |

## Architecture & Directory Layout

```text
.
├── project.config.json            # Mini-Program & CloudBase config (miniprogramRoot + cloudfunctionRoot)
├── project.private.config.json    # Local IDE compile settings
├── package.json                   # Verification, DevTools E2E & cloud deploy scripts
├── cloudfunctions/
│   └── anxinya-sync/              # CloudBase function: OPENID auth, 8-char family isolation, optimistic merge & JD resolver
├── miniprogram/                   # Shippable Mini-Program client package (~335 KB)
│   ├── app.js                     # App lifecycle, invite query capture & family/cloud bootstrap
│   ├── app.json                   # WebView renderer, routes, global components & custom tabBar
│   ├── app.wxss                   # Design tokens, sage-and-cream palette & elder large-text rules
│   ├── custom-tab-bar/            # 4-tab bar with elevated center "+" quick-entry trigger
│   ├── assets/                    # Local SVG illustrations & sample WebP media
│   ├── components/                # baby-header, bottom-sheet, logger-form, number-control, choice-group, quick-entry, record-list
│   ├── pages/                     # home, trends, meals, inventory
│   ├── templates/                 # Shared WXML templates (journal.wxml: profiles, family space, join & member prefs)
│   └── utils/                     # Domain modules (family, family-page, workspace, cloud, store, storage, inventory, records, who)
├── scripts/
│   ├── check-mp.mjs               # Structural, AST, cloud function, bundle-size & WCC/WCSC compiler audit
│   └── devtools.mjs               # WeChat DevTools CLI launcher, cloud deployer & live simulator E2E runner
└── tests/                         # 62 automated tests (home, trends-meals, inventory, jd, family-client, family-cloud, audit)
```

## Developer Verification & Release Setup

<details>
<summary>Enabling Live WeChat DevTools Automation & Preparing for Upload</summary>

1. **Enable IDE Service Port (for `npm run devtools:open`, `npm run devtools:e2e`, and `npm run cloud:deploy`)**:
   - Open `微信开发者工具` (`/Applications/wechatwebdevtools.app`) and sign in via WeChat QR code.
   - Open **Settings -> Security Settings** (`设置 -> 安全设置`) and turn **Service Port** (`服务端口`) **On**.
2. **CloudBase Multi-Device Sync**:
   - Provision a CloudBase environment in WeChat DevTools (`云开发` toolbar button), then deploy [cloudfunctions/anxinya-sync/index.js](./cloudfunctions/anxinya-sync/index.js). If your Mini-Program has multiple CloudBase environments, you can also enter the specific `云环境 ID` inside the in-app **Family Space** (`家庭空间`) drawer.
3. **WeChat Console Privacy Declarations**:
   - Before submitting for public WeChat review, declare album/camera (`wx.chooseMedia`), microphone (`wx.getRecorderManager`), and clipboard (`wx.getClipboardData` / `wx.setClipboardData`) usage in the WeChat Mini-Program console privacy settings.

</details>

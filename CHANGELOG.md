# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added

- Bound Tencent CloudBase PostgreSQL environment (`<your-env-id>`) out of the box via versioned SQL migrations (`cloudbase/migrations/`), `SECURITY DEFINER` atomic RPC (`public.anxinya_rpc`), RLS-protected tables (`anxinya_families`, `anxinya_members`, `anxinya_creation_receipts`) and private PG Storage (`anxinya` bucket), while preserving full dual-mode compatibility with native WeChat `wx.cloud` (`cloudfunctions/anxinya-sync`).
- WeChat CloudBase (`cloudfunctions/anxinya-sync`) multi-tenant family isolation using random 8-character uppercase alphanumeric Family Codes (`[A-Z0-9]{8}` with both letters and digits), server-side `OPENID` membership checks, WeChat share-card invites (`?familyCode=XXXXXXXX`), member identity onboarding (`妈妈`/`爸爸`/`奶奶`/`外婆`/`月嫂` + custom nicknames), per-member UI preferences (font size, haptics, quick bottle `ml`, default timeline filter), timeline recorder attribution, and offline-resilient optimistic concurrent merge sync.
- First-class JD.com (`京东`) support in Supply Inventory (`pages/inventory/index`): one-tap clipboard import (`读取剪贴板`), smart parsing for `【京东】` share text, `3.cn`/`u.jd.com`/`item.jd.com` URLs, SKUs, and tokens, server-side short-link redirect SKU resolution (`resolveJdProduct`), `京东` platform badges, and one-tap jump to the official JD WeChat Mini-Program (`wx91d27dbf599dff74`) with copy-link fallback.
- Native WeChat Mini-Program MVP (`安心芽` / `anxinya`) for 0–12 month infant care with Standard and Elder large-text modes, multi-baby profile isolation, and elevated quick-entry custom tab bar.
- Daily care hub (`pages/home/index`) with 8 tactile bottom-sheet loggers, one-tap tile actions, persistent L/R breastfeeding & sleep timers, formula gram stock deduction/reconciliation, 7-color stool swatches with pediatric alerts and blurred private photos, `<3m` fever urgent warning, and natural-language quick entry.
- Trends & clinic page (`pages/trends/index`) with 24-hour distribution lanes, 7-day charts, sex-specific WHO `P3`/`P50`/`P97` growth curves (`Canvas 2D` + SVG fallback) with premature corrected-age switch, 0–12 month immunization checklist, and one-tap clipboard pediatric visit summary card.
- Postpartum meals page (`pages/meals/index`) with delivery-mode & stage dietary guidance, hydration stepper, 6 meal photo/tag slots, live protein/iron/calcium/fiber recalculation, and 48-hour maternal diet to infant symptom correlation.
- Supply inventory management with brand presets, 28-day opened-formula countdown, weight-linked diaper size upgrade warning, and stock consume/restock controls.
- Automated verification & deployment suite (`npm run verify`, `npm run devtools:e2e`, `npm run cloud:deploy`, `scripts/check-mp.mjs`, `scripts/devtools.mjs`, and 62 automated tests) including official WeChat `wcc`/`wcsc` compilation checks and live WeChat DevTools (`SDKVersion 3.18.1`) simulator E2E automation.

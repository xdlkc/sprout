# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added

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

- On the first verified sign-in, families linked to the provisional device token migrate automatically to the WeChat `OPENID`. The selected family, unsynced records and pending caregiver preferences carry over. A previously bound device keeps edits locally during an authentication outage.
- Switching nursing sides saves the elapsed time as a separate record and starts the next side at `00:00`, including when the previous side was paused. A zero-time switch, reset or discard creates no record. New feeds suggest the opposite of the last drained side. Existing saved records retain their durations and side totals.

- Inventory folds optional purchase details and shows the remaining-stock unit. Daily quick-add targets are larger, recorded meals offer Edit, and Trends highlights short events and tappable vaccination dates.
- Press feedback stays anchored while switching text size and tabs. Sliders preview locally during a drag, and navigation and draft choices use silent feedback.

### Fixed

- Direct JD links, short links and SKUs now resolve product titles in both cloud modes. Imports remove tracking parameters, infer the brand and appropriate pack size, and report partial matches. Pressing Done or Save also processes pasted text.
- Converting a demo to a newborn clears its sample records before birth-date validation and removes untouched sample siblings. Existing care records retain their birth-date protection and identify the earliest conflicting day. Concurrent deletions from two devices preserve the last committed family journal.
- Sheet footers sit above the safe area and stay clear of the last form controls when scrolled. Background sync preserves open drafts, tab icons and visible WHO charts.

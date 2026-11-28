# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added

- Native WeChat Mini-Program MVP (`安心芽` / `anxinya`) for 0–12 month infant care with Standard and Elder large-text modes, multi-baby profile isolation, and elevated quick-entry custom tab bar.
- Daily care hub (`pages/home/index`) with 8 tactile bottom-sheet loggers, one-tap tile actions, persistent L/R breastfeeding & sleep timers, formula gram stock deduction/reconciliation, 7-color stool swatches with pediatric alerts and blurred private photos, `<3m` fever urgent warning, and natural-language quick entry.
- Trends & clinic page (`pages/trends/index`) with 24-hour distribution lanes, 7-day charts, sex-specific WHO `P3`/`P50`/`P97` growth curves (`Canvas 2D` + SVG fallback) with premature corrected-age switch, 0–12 month immunization checklist, and one-tap clipboard pediatric visit summary card.
- Postpartum meals page (`pages/meals/index`) with delivery-mode & stage dietary guidance, hydration stepper, 6 meal photo/tag slots, live protein/iron/calcium/fiber recalculation, and 48-hour maternal diet to infant symptom correlation.
- Supply inventory page (`pages/inventory/index`) with brand presets, smart e-commerce link parser, 28-day opened-formula countdown, weight-linked diaper size upgrade warning, stock consume/restock controls, and one-tap purchase link copy.
- Automated verification suite (`npm run verify`, `npm run devtools:e2e`, `scripts/check-mp.mjs`, `scripts/devtools.mjs`, and 39 behavioral/compiler tests) including official WeChat `wcc`/`wcsc` compilation checks and live WeChat DevTools (`SDKVersion 3.18.1`) simulator E2E automation via `WECHAT_DEVTOOLS_AUTO_PORT`.

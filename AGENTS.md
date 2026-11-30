# AGENTS.md — Sprout (安芽记)

Repository operating contract distilled from product, architecture, UX, and engineering decisions on **Sprout · 安芽记** (`xdlkc/sprout`, WeChat Mini-Program `<your-wechat-appid>`).

---

## 1. Product Identity & Naming

- **Naming Convention**: Repository name is `sprout` (**Sprout · 安芽记**), matching `@xdlkc`'s single-word English + Chinese title style (`# Sprout (安芽记)` in `README.md`, `# 安芽记 · Sprout` in `README.zh-CN.md`).
- **Restrained Stage Branding**: Treat the Mini-Program as an actively iterating product—never append marketing suffixes such as `2.0` to in-app UI titles or navigation bars (use `芽芽智能助手`, not `芽芽智能助手 2.0`).

---

## 2. Cloud-Native Mini-Program Architecture (No Localhost Dependencies)

- **Zero Localhost / Local Forwarding**: Every user-facing capability must run end-to-end on real mobile devices in WeChat. Features that depend on `localhost`, local dev proxies, or host-only files are invalid.
- **Single Unified Backend (`anxinya-harness`)**:
  - Reuse the unified Rust service (`harness/`) on Tencent CloudBase Run (`<your-env-id>`) backed by CloudBase PostgreSQL 17 and Cloud Storage (`anxinya` bucket). Do not introduce separate sidecar services for sub-features.
  - Keep CloudBase Run `MinNum >= 1` in production/testing so real-device chat and RPC calls do not stall on scale-to-zero container cold starts.
- **WeChat Whitelisted Gateway Routing**:
  - Route Mini-Program HTTP/SSE traffic through the whitelisted CloudBase gateway (`https://<your-env-id>.api.tcloudbasegateway.com`, including `/v1/cloudrun/anxinya-harness/...`, `/v1/rdb/rest/rpc/...`, `/v1/storages/...`, `/auth/v1/...`).
  - Keep client deployment settings in the ignored `miniprogram/config.local.js` and the WeChat AppID in the ignored `project.private.config.json`. Track placeholders in their example files. An unconfigured checkout starts in offline journal mode.
  - Do **not** rely on `wx.cloud.callContainer` (fails with `-501000 INVALID_HOST` on TCB-native envs) or unwhitelisted `.app.tcloudbase.com` domains from inside the Mini-Program.
- **Direct Vendor LLM Connectivity & Admin-Managed Config**:
  - Vendor API keys, endpoints, default chat/vision routes, operator prompts, and skill overrides live in PostgreSQL (keys encrypted with AES-256-GCM) and are managed via the CloudRun `/admin` console—never hardcoded in Mini-Program code or environment files, and never routed through local relays.
  - `anxinya-harness` speaks standard **OpenAI Chat Completions** and **Anthropic Messages** protocols directly to official vendor HTTPS endpoints (`deepseek`, `glm`, `kimi`, `minimax`), while exposing a thin UI SSE stream (`status` / `reasoning` / `delta` / `done` / `error`) to the Mini-Program.
  - Verify upstream model IDs against live vendor APIs before exposing them (e.g., public `deepseek-v4.1-flash` maps to `deepseek-v4-flash` on `api.deepseek.com`). Consumer clients may only choose among enabled platform models and toggle `thinking`—never pass custom URLs or keys.

---

## 3. Multi-Family Isolation & Pediatric Safety

- **Strict Family RLS Boundary**:
  - All family journal RPCs (`anxinya_rpc`) and AI session/memory RPCs (`anxinya_family_agent_rpc`) must authenticate the caller's WeChat JWT (`request.jwt.claims.sub`) and verify membership in `anxinya_members` with PostgreSQL `ENABLE + FORCE ROW LEVEL SECURITY`. Cross-family access must return `403 FAMILY_FORBIDDEN`.
  - Cloud Storage attachments (`photo`, `photos[]`, `audio`) must reside under `anxinya/<familyCode>/...` and pass `anxinya_validate_media`.
- **Propose-Then-Confirm Journal Mutations**:
  - Agent tools (`propose_journal_entry`) never mutate baby records directly; they emit domain-validated confirmation cards (`proposedActions`) that caregivers explicitly commit (`一键记入手记` / `全部记入手记`).
  - Pediatric red-flag guardrails (`prompts::SAFETY`: infant fever `>= 38°C` under 3 months, acholic/bloody stools, non-diagnostic boundaries) are immutable.
- **Progressive Skill Loading**:
  - Inject only compact YAML frontmatter metadata (`name`, `description`, `triggers`) for domain skills into the system prompt; load full `SKILL.md` bodies on demand via `skill_view`.

---

## 4. Mobile UX & Real-Device WeChat Pitfalls

- **Low-Friction Onboarding**: Creating or joining a family should ask only essential inputs (family code / baby profile basics) and apply sensible defaults—do not burden users upfront with font size, haptics, default milk volume, or timeline sort options.
- **Visual Custom Controls Over Raw `<picker>`**:
  - Use custom components styled in the warm botanical palette (`#fbfaf5`, `#fffef9`, `#306650`) instead of bare native dropdowns—such as `calendar-picker` and `date-field` (7-column Apple Calendar month grid, color-coded activity dots, monthly overview, and daily summary agenda).
  - Guarantee **zero horizontal overflow at `390px`** in both Standard and Elder (`large`) font modes.
- **Real-Device Streaming & Thinking UX**:
  - **Never** gate `/api/v1/chat/stream` behind `wx.canIUse('request.object.enableChunked')` or `wx.canIUse('RequestTask.onChunkReceived')`—both return `false` on real iOS WeChat even when `enableChunked: true` and `task.onChunkReceived` work natively. Default to `/api/v1/chat/stream` and fall back only on explicit runtime chunk-unsupported errors.
  - Stream live `reasoning` (`深度思考`) chunks into a collapsible thought card (expanded while thinking, auto-collapsed once formal reply tokens arrive) and flush CJK `StreamText` chunks on Chinese punctuation (`，、：；。！？\n`) so Chinese text streams smoothly without waiting for ASCII spaces.

---

## 5. Development, On-Demand Testing & Release Governance

- **Delegation & Worktree Cleanliness**:
  - Keep the primary checkout (`.`) clean on `main`. Perform feature edits in linked Git worktrees and remove worktrees after landing.
  - Set `CARGO_TARGET_DIR` outside the repository (e.g., `/tmp/sprout-cargo-target`) and remove any CLI-generated `harness/cloudbaserc.json` so build/deploy artifacts never dirty git.
  - Never print or commit raw vendor API keys, admin passwords, or service tokens.
- **Routine verification must run silently in a headless CLI.**
  - Use `npm test` for the Node suite or `node --test tests/<touched>.test.mjs` for a focused check. Run `npm run check:mp` for static and standalone WCC/WCSC compilation, and `python3 ~/.agents/skills/docs-sync/scripts/verify_docs.py . --strict-bilingual` for documentation.
  - Invoke `scripts/devtools.mjs`, the WeChat DevTools CLI or the simulator GUI only when the user explicitly requests it, including at release time. Temporary worktrees require `ALLOW_TMP_DEVTOOLS=1` for an explicitly requested simulator run.
  - Run `cargo test --manifest-path harness/Cargo.toml` only when `harness/` is modified.
- **Versioning Rule (Patch-Only by Default)**:
  - Unless the user explicitly specifies a version number, **always increment only the 3rd (patch) digit** (`1.5.0` -> `1.5.1` -> `1.5.2`) when uploading Mini-Program experience builds (`npm run upload:mp -- -v <version>`) or cutting versions.
- **Bilingual Docs & Changelog Sync**:
  - Whenever user-visible behavior, CLI subcommands, config schemas, or architecture change, update `README.md`, `README.zh-CN.md`, and `CHANGELOG.md` (`## [Unreleased]`) together and verify with:
    `python3 ~/.agents/skills/docs-sync/scripts/verify_docs.py . --strict-bilingual`

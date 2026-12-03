---
name: sprout-delivery
description: >-
  End-to-end delivery runbook for Sprout (安芽记): headless verification, patch
  version bump, GitHub release cut, WeChat Mini-Program experience upload, and
  self-hosted backend redeploy on sprout-prod. Use automatically at the end of
  every delegated code-change task unless the user explicitly opts out of
  releasing or deploying.
---

# Sprout End-to-End Delivery Runbook

Execute this runbook automatically after completing any code-change task (unless the task is read-only or the user explicitly asked not to release/deploy). Pure documentation, rule, or skill-only updates (where neither `miniprogram/`, `harness/`, nor `cloudbase/migrations/` changed) only need docs verification, commit, and `git push origin main`.

## 1. Headless Verification

1. If `harness/` changed, run Rust tests with an out-of-repo target directory:
   ```bash
   CARGO_TARGET_DIR=/tmp/sprout-cargo-target cargo test --manifest-path harness/Cargo.toml
   ```
2. Run Mini-Program tests, static/WCC/WCSC check, and strict bilingual docs check:
   ```bash
   npm test
   npm run check:mp
   python3 ~/.agents/skills/docs-sync/scripts/verify_docs.py . --strict-bilingual
   ```

## 2. Cut Patch Release (`vX.Y.Z`)

Unless the user specified a version, increment only the 3rd (patch) digit from the current version in `package.json`:

1. Align version & highlights across all 8 files:
   - `package.json` (`"version"`)
   - `package-lock.json` (root `"version"` and `packages[""].version`)
   - `miniprogram/utils/version.js` (`APP_VERSION`)
   - `miniprogram/pages/mine/index.js` (`HIGHLIGHTS` — keep 4 concise items reflecting the new release)
   - `tests/mine.test.mjs` (version assertions)
   - `README.md` & `README.zh-CN.md` (Mine & Settings version badge)
   - `CHANGELOG.md` (promote `## [Unreleased]` items into `## [X.Y.Z] - YYYY-MM-DD` below an empty `## [Unreleased]`)
2. Re-run `npm test`, `npm run check:mp`, `verify_docs.py . --strict-bilingual`, and confirm `READY`:
   ```bash
   python3 ~/.agents/skills/cut-release/scripts/check_release_ready.py . --target-version X.Y.Z
   ```

## 3. Commit, Push, Tag & Bilingual GitHub Release

1. Commit feature/fix changes (if not yet committed) and commit the release prep (`chore(release): prepare vX.Y.Z`).
2. Push `main` and an annotated tag, then publish bilingual Release Notes (following `~/.agents/skills/cut-release/SKILL.md`):
   ```bash
   git push origin main
   git tag -a vX.Y.Z -m "vX.Y.Z"
   git push origin vX.Y.Z
   gh release create vX.Y.Z --title "vX.Y.Z" --notes-file /tmp/sprout-release-notes.md
   rm -f /tmp/sprout-release-notes.md
   ```

## 4. Upload Mini-Program Experience Build

When `miniprogram/` or shared client behavior changed (or cutting a full release):
```bash
npm run upload:mp -- -v X.Y.Z -d "vX.Y.Z <concise Chinese summary>"
git status --short
```
Confirm `git status --short` is clean afterward (`upload-mp.mjs` must restore `project.config.json`).

## 5. Redeploy Self-Hosted Backend (`sprout-prod`)

Whenever `harness/` or `cloudbase/migrations/` changed:

1. Sync `/opt/sprout/src` on `sprout-prod` to the pushed tag:
   ```bash
   ssh -o BatchMode=yes sprout-prod 'sudo git -C /opt/sprout/src fetch origin --tags && sudo git -C /opt/sprout/src reset --hard vX.Y.Z && sudo git -C /opt/sprout/src rev-parse --short HEAD'
   ```
2. Check if any new SQL files exist in `cloudbase/migrations/` compared to `/opt/sprout/migrations/` and apply them before restarting if needed.
3. Rebuild `anxinya-harness:local` using `/opt/sprout/Dockerfile.build` (which configures `mirrors.tencentyun.com` for Debian APT and `/usr/local/cargo/config.toml` `rsproxy-sparse` + `jobs = 2` + BuildKit cache mounts — never rely on `deb.debian.org` or `CARGO_SOURCE_CRATES_IO_REPLACE_WITH` env vars) and reload via `/opt/sprout/reload-harness.sh` (never print `.env` or `harness.container.env`):
   ```bash
   ssh -o BatchMode=yes sprout-prod 'sudo DOCKER_BUILDKIT=1 docker build --progress=plain -f /opt/sprout/Dockerfile.build -t anxinya-harness:local /opt/sprout/src/harness && sudo /opt/sprout/reload-harness.sh'
   ```
4. Verify container status, localhost health, and public Caddy gateway `/health` + touched endpoints:
   ```bash
   ssh -o BatchMode=yes sprout-prod 'docker ps --format "{{.Names}} {{.Status}}" && curl -fsS http://127.0.0.1:9000/health'
   ```

# Working on Sprout

- Keep the primary checkout on `main`. Make edits and commits in a fresh linked worktree. Remove it with `git worktree remove <path>` once its changes are preserved.
- Unless the user explicitly specifies a version number, bump only the third patch version digit (e.g. 1.5.0 -> 1.5.1) when uploading Mini-Program builds or cutting versions.
- During feature iteration, run only the unit tests for touched modules (`node --test tests/<module>.test.mjs`), `npm run check:mp`, and the relevant simulator check with `node scripts/devtools.mjs <feature>`. For the calendar, the module and feature are both `calendar`.
- Reserve `npm run verify` and `npm run devtools:e2e` for release cuts or cross-cutting refactors. Run Cargo checks when a change touches the Rust harness.
- For user-visible or CLI changes, use the docs-sync skill, update both READMEs and the Unreleased changelog, and run `python3 ~/.agents/skills/docs-sync/scripts/verify_docs.py . --strict-bilingual`. Follow `/cut-release` for version bumps, tags and bilingual release notes.

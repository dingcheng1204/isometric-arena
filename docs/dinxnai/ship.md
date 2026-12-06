# Ship (deploy pipeline)

Written by `ship-prerequisites` / `ship-setup` (dinxnai-skills). Values of secrets never go here.

## Ship inventory (2026-12-06)

- **Repo**: `dingcheng1204/isometric-arena`, private, default `main`. Branch protection / rulesets:
  **unavailable** (GitHub Free + private repo — API returns "Upgrade to GitHub Pro or make this repository
  public"). Owner chose to keep it private without protection.
- **Parts**: web client only (`apps/web`, static Vite build → `apps/web/dist`). No API, functions, database,
  jobs or game server yet (game server from Phase 3, Neon from Phase 7).
- **Deploy today**: Vercel project `isometric-arena` (`prj_16B96RGAfuOUY69g107qDPi4MQ5C`, team `Ding`), Git
  integration with this repo, production branch `main`, Node 22.x. Build settings from `vercel.json`.
- **Clean build** (GitHub Actions, fresh runner): `npm ci` ✅ · typecheck ✅ · lint ✅ · format ✅ · unit tests ✅ ·
  build ✅ · Playwright e2e ✅. Node 22 (`.nvmrc`). Build-time env vars: none required
  (`VERCEL_GIT_COMMIT_SHA` / `GITHUB_SHA` optional, stamped into `version.json`).
- **Environments**: production + preview (Vercel), no custom environments.
- **Env vars**: none yet.
- **Regions**: no functions → nothing to co-locate. When the game server and Neon arrive, put both in the same
  region (Tokyo/Singapore are closest to Taiwan players).
- **Secrets**: history scan clean (no key patterns); `.gitignore` covers `.env*`, `.vercel`, build output.
- **Domains**: none (`*.vercel.app` once deployed). Monitoring: none yet (Phase 8).
- **Access**: GitHub via `gh` REST (push + admin on this repo); Vercel via MCP (team `Ding`,
  `team_aGyXRrk0cd8j1iOdcMjMY6hj`). No Vercel CLI credentials in the agent workspace.

## Decisions (2026-12-06)

| #   | Question             | Answer                                                                                                                                                |
| --- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Branch model         | Trunk: short-lived branches → PR → `main` = production                                                                                                |
| 2   | Merge rules          | Private repo without protection: CI runs on every PR but nothing enforces it. Convention: merge only when CI is green; AI changes always come as PRs. |
| 3   | Previews             | Vercel Authentication on previews (owner only); CI reaches them with a Protection Bypass for Automation secret                                        |
| 4   | Release gate         | Merge to `main` auto-deploys to production                                                                                                            |
| 5   | Backend / migrations | n/a until Phase 3 (game server) / Phase 7 (Neon)                                                                                                      |

## Pipeline

```
PR opened/updated ──► CI: typecheck · lint · format · unit · build(+version.json check) ──► e2e (local build)
        └──────────► Vercel preview deploy ──► repository_dispatch vercel.deployment.success ──► Deployed site e2e (preview URL, bypass header)
merge to main ─────► CI on main
        └──────────► Vercel production deploy ──► repository_dispatch vercel.deployment.success ──► Deployed site e2e (production URL)
                                                    = post-deploy health check: serves the merged commit, game boots
```

Workflows: `.github/workflows/ci.yml`, `.github/workflows/deployed-e2e.yml`. Dependabot:
`.github/dependabot.yml` (npm grouped dev/runtime, GitHub Actions; weekly).

## Health check

Static site, so no `/api/health`. Instead every build emits `/version.json` `{ sha, builtAt }`, and the
debug panel shows the build SHA. `e2e/deploy.spec.ts` checks `version.json` equals the deployed commit and
that the game boots without console errors. Runs automatically on every successful deployment (Vercel sends `repository_dispatch` type
`vercel.deployment.success`; GitHub runs the workflow file from `main` only).

## Env vars / secrets

| Name                              | Purpose                         | Production | Preview | Where                                                                                                | Public? |
| --------------------------------- | ------------------------------- | ---------- | ------- | ---------------------------------------------------------------------------------------------------- | ------- |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | CI opens protected preview URLs | —          | used    | GitHub Actions secret (value from Vercel _Deployment Protection → Protection Bypass for Automation_) | no      |

## Rollback

- **Web client (Vercel)**: _Deployments → previous production deployment → Instant Rollback_ (or MCP
  `request_rollback`). Instant, no rebuild. Then revert the bad commit on `main` with a PR.
- Game server / database: added in Phase 3 / 7.

## History

- **Vercel team blocked (2026-12-06, resolved same day)**: creating the project failed with `402 resource_creation_blocked` —
  "Your Team exceeded our fair use limits and has been blocked." Account-level; the owner must check
  _Vercel → Usage_ for which project/resource exceeded the Hobby limits and resolve it (reduce usage, wait for
  the cycle, or upgrade). Then: create the project from the GitHub repo (settings come from `vercel.json`),
  enable Protection Bypass for Automation, add its value as the GitHub secret above, and merge the
  Phase 1.5 PR to trigger the first production deploy.

## Setup steps

1. ✅ Project `isometric-arena` created and linked (Node 22.x; build/install/output from `vercel.json`).
2. ✅ Vercel Authentication on **previews only** (production `*.vercel.app` stays public); Protection Bypass
   for Automation generated (note "GitHub Actions: deployed-e2e").
3. GitHub secret `VERCEL_AUTOMATION_BYPASS_SECRET` = that bypass value (_Vercel → Settings → Deployment
   Protection → Protection Bypass for Automation_). Set by the owner in _GitHub → Settings → Secrets and
   variables → Actions_ (the agent environment can't write GitHub secrets).
4. Open/refresh a PR → preview URL appears on the PR → "Deployed site e2e" passes on preview.
5. Merge → production deploy → "Deployed site e2e" passes on production.
6. Run `ship-checklist`.

## Ship checklist (2026-12-06)

Evidence-based run of `ship-checklist`. Static site: backend, database, function-region and preview-data
items don't apply yet (—).

| Check                                     | Status | Evidence                                                                                                                            |
| ----------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| A1 CI runs on PRs and `main`, all green   | ✅     | `main` 7f07568: both jobs green; test PR #9 green after fix                                                                         |
| A2 lint/typecheck/test/build actually run | ✅     | job log shows typecheck, lint, format:check, unit tests, build + version check, Playwright e2e                                      |
| A3 duration + caching                     | ✅     | ~1 m 40 s total; npm cache restored on both jobs                                                                                    |
| A4 least-privilege permissions            | ✅     | both workflows `contents: read`; no `id-token` anywhere                                                                             |
| B1/B2 branch protection                   | ⚠️     | unavailable: private repo on GitHub Free (API 403). Accepted by owner; merge on green by convention. Fix: make public or GitHub Pro |
| C1 failing PR can't merge                 | ⚠️     | PR #9 with failing `format:check` → `mergeable_state: unstable`, `mergeable: true` (not blocked — same cause as B)                  |
| C2 preview works                          | ✅     | PR #9 preview READY (`target: null`); deployed-site e2e on it: 5 passed through the protection bypass                               |
| C3/C4 preview data, cleanup               | —      | no env vars / backend yet                                                                                                           |
| D1 merge deploys every part               | ✅     | each merge to `main` produced a Vercel production deployment for that SHA; nothing deployed by hand                                 |
| D2/D3 migrations, cloud OIDC              | — / ✅ | no DB yet; no cloud keys in GitHub (only `VERCEL_AUTOMATION_BYPASS_SECRET`)                                                         |
| D4 production health                      | ✅     | `/version.json` = `main` HEAD; deployed-site e2e on production: 5 passed                                                            |
| D5 function region                        | —      | no functions                                                                                                                        |
| E1 env vars per environment               | ✅     | none needed; bypass secret in GitHub (proven by preview run) and auto-exposed by Vercel                                             |
| E2 no secrets in bundle                   | ✅     | `bundle_secrets_scan.py apps/web/dist` clean; a dummy `VERCEL_AUTOMATION_BYPASS_SECRET` at build time is not inlined                |
| E3 no secrets in repo/history             | ✅     | tree scan clean; history scan no matches                                                                                            |
| E4 no secrets in logs                     | ✅     | bypass value appears 0 times in deployed-e2e logs                                                                                   |
| F1 rollback rehearsed                     | ✅     | Instant Rollback to 157e4a0 live in ~15 s; promote back to 7f07568 in ~10 s                                                         |
| F2 rollback written down                  | ✅     | "Rollback" section above                                                                                                            |
| F3 alerting                               | ⚠️     | GitHub emails failed runs, Vercel emails failed deployments; no runtime error tracking (static site; Phase 8)                       |

**Open item — automatic post-deploy e2e not triggering (⚠️).** Vercel posts its commit status, but sends
neither `repository_dispatch` (`vercel.deployment.success`) nor `deployment_status` for this repo, so
`deployed-e2e.yml` only runs when started by hand (`workflow_dispatch` with `url` + `sha`). Vercel needs its
GitHub App to have **Deployments** and **Contents** read/write. To check: GitHub → Settings → Applications →
Installed GitHub Apps → Vercel → Configure (accept any pending permission request), and Vercel → isometric-arena
→ Settings → Git → `deployment_status` Events toggle on. Then any push should start the workflow by itself.

**Verdict:** pipeline verified for the static client, with the ⚠️ items above (stated causes and fixes).

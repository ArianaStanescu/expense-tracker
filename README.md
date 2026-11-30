# Expense Tracker

AI-driven Software Factory — SSDLC Project UPT 2026/2027. A single-developer project where Claude Code agents work under a documented, auditable, security-gated process.

> Status: Milestone 1 — infrastructure harness only. The *Add Expense* feature is not implemented yet.

## Architecture

```
client/            React 19 + Vite SPA (built to client/dist)
server/            Express 5 API (server/app.js = app factory, server/index.js = entrypoint)
scripts/           Audit-log tooling
audit/             Append-only, hash-chained agent audit log (audit-log.jsonl)
.github/workflows/ ci.yml, deploy.yml
docs/              Independent review procedure and prompt
CLAUDE.md          Agent operating rules
```

- In development, Vite (port 5173) proxies `/api` to Express (port 3000).
- In production a single Node process (Render web service) serves `/api/*` and the built SPA from `client/dist`.
- `GET /api/health` → `{"status":"ok","commit":"<git sha>"}`. `commit` comes from Render's `RENDER_GIT_COMMIT`, which lets the deploy workflow verify the exact tested commit is live.
- All dependencies are pinned to exact versions; `package-lock.json` is committed. Node.js is pinned exactly (`.node-version`, `engines`): 22.23.5.

## Local setup

```bash
npm ci
```

```bash
npm test          # Vitest + Supertest
npm run build     # Vite production build -> client/dist
npm start         # run production server on $PORT (default 3000)
npm run dev       # dev: API on :3000, UI on :5173
```

## Milestone 1 harness: the six mandatory requirements

1. **Least privilege** — read-only workflow permissions, one-step-scoped token, repo-scoped App.
2. **Protected branch** — PRs required, required check `ci` (strict), no force push, no admin bypass.
3. **Human gate** — `production` environment with a named reviewer; deploy only from `main` after CI.
4. **Pinned dependencies** — exact npm versions + lockfile, Actions pinned to commit SHAs, checksum-pinned Gitleaks, exact Node.js version.
5. **Secrets handling** — Gitleaks scan with redaction, deploy hook only as a masked environment secret.
6. **Audit log** — hash-chained, append-only-checked in CI.

[`docs/protection-model.md`](docs/protection-model.md) maps each requirement to its controls and states, honestly, which are technically enforced, which are instruction-only, and which are still unverified.

## CI/CD

### CI (`.github/workflows/ci.yml`, check name `ci`)
Runs on pull requests to `main` and pushes to `main`: `npm ci` → audit-log verification and append-only comparison with the base branch → `npm test` (includes workflow-policy tests) → `npm run build` → Gitleaks (checksum-verified binary, scanner self-test, then a full-history scan that fails on findings). Permissions are read-only. External actions are pinned to full commit SHAs. Gitleaks runs with `--redact` (secret values never appear in logs); no reports, comments or artifacts are produced. `.github/CODEOWNERS` lists ownership of security-critical paths but is currently **advisory** (code-owner approval is not required). Make the `ci` check **required** in branch protection.

### Deploy (`.github/workflows/deploy.yml`)
Triggered by `workflow_run` when CI **succeeds for a push to `main`**. The job uses the `production` GitHub environment, so required reviewers must approve before it starts. It then:
1. validates the tested SHA and refuses to deploy if it is no longer the head of `main`;
2. calls the Render deploy hook (environment secret `RENDER_DEPLOY_HOOK`, masked, passed to curl over stdin so it never reaches logs) with `ref=<tested SHA>`;
3. polls `${RENDER_SERVICE_URL}/api/health` until `commit` equals the tested SHA, failing after 10 minutes.

### Audit log
Usage is described in `CLAUDE.md` §5. Verify with `npm run audit:log -- --verify`.

### Agent rules and review
See [`CLAUDE.md`](CLAUDE.md), [`docs/protection-model.md`](docs/protection-model.md) (what is technically enforced vs. instruction-only, how to verify GitHub settings), [`docs/audit.md`](docs/audit.md) (audit design and limits) and [`docs/independent-review.md`](docs/independent-review.md) (fresh-context, read-only Claude Code review using trusted rules from `main`).

## One-time GitHub / Render configuration (manual, owner only)

1. **Branch protection on `main`:** require PR, require status check `ci`, require up-to-date branch, block force pushes and deletions, (optionally) require 1 approval; include administrators.
2. **Environment `production`** (Settings → Environments): add yourself as *Required reviewer*, restrict deployment branches to `main`; add secret `RENDER_DEPLOY_HOOK` and variable `RENDER_SERVICE_URL` (e.g. `https://<service>.onrender.com`). With a single owner, enable/allow reviewing your own deployment.
3. **Render web service:** connect the repo; Build command `npm ci --include=dev && npm run build`; Start command `npm start`; Health check path `/api/health`; set **Auto-Deploy to "Off"** so only the gated workflow deploys; copy the Deploy Hook URL into the GitHub secret.
4. Enable GitHub secret scanning + push protection and Dependabot alerts.

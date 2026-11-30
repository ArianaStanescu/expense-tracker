# Protection model: what is technically enforced vs. what is only an instruction

This repository is public, has one human owner, and is worked on by AI agents. This page separates controls that **a machine enforces** from rules that only **ask an agent to behave**, and says how each claim was established.

Evidence labels used below:
- **Human-verified** — reported by the owner after checking GitHub; the agent did not see it itself.
- **Agent-observed** — read by the agent with its own session credentials (read-only), on the date given.
- **In-repo** — visible in committed files and exercised by CI.
- **Unverified** — claimed but not confirmed by anyone yet.

## 0. The six mandatory Milestone 1 harness requirements

| # | Requirement | Controls | Enforcement | Evidence |
| --- | --- | --- | --- | --- |
| 1 | **Least privilege** | Workflows declare `permissions: contents: read` and no `write` anywhere (policy test); deploy token used in one step only; repo default workflow token read-only; no agent-held secrets | Workflow permissions: **technical** (in-repo). Repo default token setting and GitHub App scope: **technical but Unverified** (owner reports read-only default and a repo-scoped App). Agent permission rules in `CLAUDE.md`: **instruction-only** | In-repo; settings human-reported |
| 2 | **Protected branch** | `main` requires pull requests, required check `ci` (GitHub Actions, `app_id` 15368), strict (up-to-date) status checks, no force push, no deletion, administrators cannot bypass | **Technical** | Human-verified; Agent-observed 2026-11-30 (see §4) |
| 3 | **Human gate** | Environment `production` with a named human reviewer, deployments restricted to `main`; `deploy.yml` runs only after successful CI on a `main` push | Environment reviewer and branch restriction: **technical, Human-verified** (agent cannot read them). Merge decision: see §5 (no approval is *required* by branch protection, so the human merge gate is partly instruction-only) | Human-reported; §4 commands |
| 4 | **Pinned dependencies** | Exact npm versions + `package-lock.json` + `npm ci`; Actions pinned to full commit SHAs with version comments; gitleaks binary pinned by version and SHA-256; Node.js pinned exactly (`.node-version`, `engines`) | **Technical** via CI (`npm ci`, checksum step, `workflow-policy.test.js`) — but a PR may edit those checks itself (§3) | In-repo; CI-verified |
| 5 | **Secrets handling** | No secrets in the repo; Gitleaks full-history scan with redaction and a per-run self-test; `RENDER_DEPLOY_HOOK` only as an environment secret, masked, passed to curl via stdin; `.env.example` is the only env file allowed in git | Scan and deploy handling: **technical** (CI). Secret placement (environment-only, not repository/organisation level): **Unverified** until the owner runs §4 command D. "Never read credentials": **instruction-only** | In-repo; CI-verified |
| 6 | **Audit log** | `audit/audit-log.jsonl`, hash-chained, script-written UTC timestamps; CI verifies structure and that existing entries are preserved relative to the base branch | Structure/append-only checks: **technical** (CI). Truthfulness and timeliness of entries: **instruction-only** | In-repo; see `docs/audit.md` |

## 1. Technically enforced today

| Control | Mechanism | Evidence |
| --- | --- | --- |
| Changes reach `main` only through a pull request | Branch protection | Human-verified; Agent-observed |
| `ci` must pass; branch must be up to date with `main` | Required status check `ci` (`app_id` 15368 = GitHub Actions) + strict mode | Human-verified; Agent-observed |
| Administrators cannot bypass these rules | `enforce_admins` | Human-verified; Agent-observed |
| No force push / branch deletion on `main` | Branch protection | Agent-observed |
| `ci` itself: audit checks, tests (incl. workflow policy tests), build, checksum-verified Gitleaks, scanner self-test | `.github/workflows/ci.yml` | In-repo; CI-verified |
| Production deploy waits for the named human; only `main` can deploy | Environment `production` | Human-reported only (Unverified by the agent) |

## 2. Instruction-only (nothing stops a non-compliant agent except human review)

- Every rule in `CLAUDE.md`, including: do not merge, do not deploy, do not touch security-critical paths, do not request permissions, record audit entries immediately.
- `docs/review-prompt.md` and the reviewer procedure.
- Truthfulness and timeliness of audit entries (the hash chain proves order and integrity, not that an action happened).
- **`.github/CODEOWNERS`.** Code-owner approval is **not required** (`require_code_owner_reviews: false`, human-verified and agent-observed), and the number of required approvals is 0. CODEOWNERS therefore documents ownership and may request a review, but it **does not prevent any change** and must not be relied on. It becomes a technical control only if the owner enables "Require review from Code Owners".

## 3. Security-critical files: what protects them

Security-critical paths (`CLAUDE.md` rule 11): `.github/**`, `.gitleaks*`, `.claude/**`, `.env.example`, `CLAUDE.md`, `audit/**`, `scripts/**`, `docs/**`, `vite.config.js`, `package.json`, `package-lock.json`, `.npmrc`, `.node-version`.

| Mechanism | Status |
| --- | --- |
| `CLAUDE.md` rule 11 | Instruction-only |
| CODEOWNERS entries for all of the above | Advisory only (approval not required) |
| CI step "Report changes to security-critical paths" | Informational warning; blocks nothing |
| `workflow-policy.test.js` and the audit checks in `ci` | Technical, **but editable by the same PR**: for `pull_request` events GitHub runs the workflow from the PR's merge commit, so a PR can change `ci.yml`, its tests, or both. With 0 required approvals and no code-owner requirement, the only barrier is the owner's decision to merge. The audit comparison script is the one exception: CI prefers the copy from the trusted base commit once it exists. |
| Rulesets restricting file paths | Not verified to be available for this repository; not used |
| Path-guard workflow on `pull_request_target` | Not implemented (would need approval logic that deadlocks single-owner flows) |
| Branch-name-based exemptions | Rejected (an agent chooses its own branch name) |

**Consequence:** today an agent that ignored `CLAUDE.md` could edit security-critical files in a PR and, if it also had merge rights, merge it once the (possibly edited) `ci` is green. What stops this is the instruction not to, the owner's review, and (to be confirmed) the agent's actual token permissions. To turn rule 11 into a technical control the owner can enable *Require review from Code Owners* and at least one required approval (see the self-approval caveat in §5).

## 4. How the owner verifies the configuration

Read-only commands, run with **your own** `gh` login (agents never use owner credentials).

A. Branch protection (expect: required PR reviews object present; `required_status_checks.checks` = `ci` with `app_id` 15368; `strict: true`; `enforce_admins.enabled: true`; force pushes and deletions `false`):

```bash
gh api repos/ArianaStanescu/expense-tracker/branches/main/protection
```

B. Default workflow token permissions (expect `default_workflow_permissions: "read"`, `can_approve_pull_request_reviews: false`):

```bash
gh api repos/ArianaStanescu/expense-tracker/actions/permissions/workflow
```

C. Production environment (expect your login under required reviewers and a deployment branch policy allowing only `main`):

```bash
gh api repos/ArianaStanescu/expense-tracker/environments/production
```

```bash
gh api repos/ArianaStanescu/expense-tracker/environments/production/deployment-branch-policies
```

D. Deploy credential scope. Secret **names** only; `RENDER_DEPLOY_HOOK` must appear under the environment and **not** at repository or organisation level:

```bash
gh api repos/ArianaStanescu/expense-tracker/actions/secrets --jq '.secrets[].name'
```

```bash
gh api repos/ArianaStanescu/expense-tracker/environments/production/secrets --jq '.secrets[].name'
```

E. Claude GitHub App: GitHub → Settings → Applications → Installed GitHub Apps → Claude → Configure. Expect "Only select repositories: expense-tracker"; review its permission list.

### Status of each claim (as of this document)

| Claim | Status |
| --- | --- |
| PRs required on `main` | Human-verified; Agent-observed 2026-11-30 |
| Required check `ci`, `app_id` 15368, strict | Human-verified; Agent-observed 2026-11-30 |
| Administrator bypass disabled (`enforce_admins`) | Human-verified; Agent-observed 2026-11-30 |
| Code-owner approval **not** required; 0 required approvals | Human-verified; Agent-observed 2026-11-30 |
| Force push and deletion blocked | Agent-observed 2026-11-30 |
| Default Actions token read-only | Human-reported; agent request returned 403 via its proxy — Unverified |
| `production` reviewer, `main`-only deployment | Human-reported; 403 via proxy — Unverified |
| Deploy secret only at environment level | Not checked by anyone yet — Unverified |
| Claude App limited to this repository | Human-reported — Unverified |

The earlier agent observation (an empty required-checks list) is superseded: the owner enabled `ci` afterwards and the agent re-read it.

## 5. Remaining permission risks and limitations

1. **Agent identity and token permissions are unknown.** The PR author shows as `ArianaStanescu`, not a distinct bot. That fact alone says nothing reliable about which token the agent holds, what scopes it has, or whether it can merge, approve or push workflow files; **it must not be used to infer permissions in either direction.** The `workflows` scope is evidently available to whatever token pushed `.github/workflows/*`. The owner should inspect the real token/App permissions (§4 command E and the token's settings page).
2. **No required approvals and advisory CODEOWNERS** (§2–3): the merge itself is gated only by `ci` plus the human's choice; whether an agent identity *could* merge is unknown (point 1).
3. **`ci` content is editable by the PR under review** (§3). The human must read workflow, script and policy-test diffs; the independent reviewer is instructed to flag them.
4. **Self-approval caveat.** GitHub does not let an author approve their own PR. If agents author PRs as the owner's account, enabling required approvals or code-owner review would block the owner too; resolve by using a distinct agent identity before enabling them.
5. **Deploy environment** (reviewer, branch restriction, secret placement) is Unverified by the agent. A person approving a deployment should check the deploying SHA and the workflow diff, because anyone who can change `deploy.yml` on `main` can run code with the production secret after approval.
6. **Render.** The deploy hook URL is a bearer credential; rotate it if it ever appears in a log. Using `ref` disables Render auto-deploy for the service (per Render docs), which is desired.
7. **Single human.** The owner is author, reviewer and deployer; the independent AI review reduces but does not remove this.

## 6. Deploy-by-commit semantics

- Render documents a `ref` query parameter on deploy hooks that selects the commit to deploy ([Deploy Hooks](https://render.com/docs/deploy-hooks)); a 404 means the SHA is unknown to the service's repository and a 400 that the service is not Git-based. Deploying a specific commit through a hook turns auto-deploy off for the service.
- This was taken from Render's public documentation (via search results); confirm once against the real service. The workflow does **not** rely on it alone: after the request, `deploy.yml` polls `GET /api/health` and succeeds only when `commit` (Render's `RENDER_GIT_COMMIT`) equals the tested SHA, otherwise it fails after 10 minutes.
- The deploy job refuses to run when the tested SHA is no longer the head of `main`.
- Not validated against a live Render service (no production deployment is allowed during setup).

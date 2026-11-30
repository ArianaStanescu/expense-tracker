# Protection model: what is technically enforced vs. what is only an instruction

This repository is public, has one human owner, and is worked on by AI agents. This page separates controls that **a machine enforces** from rules that only **ask an agent to behave**.

## 1. Technically enforced (cannot be bypassed by an agent's own behaviour)

| Control | Where it lives | Enforced by | Verify with |
| --- | --- | --- | --- |
| No direct push / force push / deletion on `main`; PR required | Branch protection | GitHub | §4 command A |
| `ci` must pass before merge | Branch protection → required status checks | GitHub | §4 command A (`contexts` must contain `ci`) |
| Owner review of security-critical paths | `.github/CODEOWNERS` **plus** branch protection "Require review from Code Owners" | GitHub | §4 command A (`require_code_owner_reviews`) |
| Production deploy needs a named human | Environment `production` required reviewers | GitHub | §4 (UI / command C) |
| Deploys only from `main` | Environment deployment-branch policy, `deploy.yml` `if:` | GitHub + workflow | §4 command C |
| Read-only token by default | Repo setting + `permissions:` in workflows | GitHub | §4 command B |
| Deploy secret reachable only by the production job | Environment secret + job `environment:` | GitHub | §4 command D |
| Actions pinned by SHA, no write permissions, deploy-hook handling, gitleaks verification, exact toolchain | `scripts/workflow-policy.test.js` (runs in `ci`) | CI | `npm test` |
| Secret scanning, redaction, scanner self-test | `ci.yml` | CI | CI log |
| Audit log append-only vs. base, structurally valid | `scripts/audit-compare.mjs` (run from the *base* commit's copy once it exists) | CI | CI log |

## 2. Instruction-only (an agent could violate these; detection depends on review)

- `CLAUDE.md` rules (protected-file list, "do not merge", "do not request permissions", logging discipline).
- `docs/review-prompt.md` and the reviewer procedure.
- Truthfulness of audit *content* (the hash chain proves order and integrity, not that an action really happened).

An agent that ignores `CLAUDE.md` is stopped only by §1 controls. Hence the importance of §1 being actually configured, not just documented.

## 3. Investigated mechanisms for protecting security-critical files

| Mechanism | Works for a public repo + single owner? | Status |
| --- | --- | --- |
| CODEOWNERS + "Require review from Code Owners" | Yes. Caveat: GitHub does not let an author approve their own PR. If agents push as the owner's identity, owner-authored PRs cannot be code-owner-approved; use the Claude GitHub App/bot as PR author, or a second account. | File committed; **setting must be enabled by the owner** |
| Required status check `ci` incl. `workflow-policy` tests | Yes | Tests committed; **`ci` must be selected as required by the owner** |
| Required approvals ≥ 1 | Yes (same self-approval caveat) | Owner decision |
| Rulesets with "restrict file paths" / push rulesets | Not verified: availability depends on plan and repository visibility; check Settings → Rules. | Open |
| Path-guard workflow (`pull_request_target`, runs from base) | Possible, but it needs approval-state logic that deadlocks single-owner flows and adds a privileged trigger; **not implemented**. | Not implemented |
| Branch-name-based exemptions in CI | Spoofable by the agent that names the branch; **rejected**. | Rejected |
| CI step reporting changes to protected paths | Implemented; informational only (does not block). | Done |

Important limitation: for `pull_request` events GitHub runs the workflow file **from the PR's merge commit**. A PR can therefore edit `ci.yml` and its own policy tests in the same change. The only barrier is code-owner review (above) of `.github/**` and `scripts/**`. The audit comparison script is the exception: CI prefers the copy from the trusted base commit.

## 4. How the owner verifies the human-configured settings

These are read-only. Run them with **your own** `gh` login (agents never use owner credentials). Replace nothing; the repository is fixed.

A. Branch protection on `main` (expect: `required_pull_request_reviews` present, `required_status_checks.contexts` contains `ci`, `strict: true`, `enforce_admins.enabled: true`, force pushes and deletions `false`, `require_code_owner_reviews: true`):

```bash
gh api repos/ArianaStanescu/expense-tracker/branches/main/protection
```

B. Default workflow token permissions (expect `default_workflow_permissions: "read"`, `can_approve_pull_request_reviews: false`):

```bash
gh api repos/ArianaStanescu/expense-tracker/actions/permissions/workflow
```

C. Production environment (expect `required_reviewers` = the named human, `prevent_self_review` per your choice, `deployment_branch_policy.custom_branch_policies: true` or `protected_branches: true`, and a branch policy allowing only `main`):

```bash
gh api repos/ArianaStanescu/expense-tracker/environments/production
```

```bash
gh api repos/ArianaStanescu/expense-tracker/environments/production/deployment-branch-policies
```

D. Deploy credential scope. List secret **names** (values are never shown). `RENDER_DEPLOY_HOOK` must appear only under the environment, never at repository or organisation level, otherwise any workflow could read it:

```bash
gh api repos/ArianaStanescu/expense-tracker/actions/secrets --jq '.secrets[].name'
```

```bash
gh api repos/ArianaStanescu/expense-tracker/environments/production/secrets --jq '.secrets[].name'
```

E. Claude GitHub App scope: GitHub → Settings → Applications → Installed GitHub Apps → Claude → Configure. Expect "Only select repositories: expense-tracker" and review the permission list (see §5).

### Observed on 2026-11-30 by the agent (read-only, session credentials, not owner credentials)
- Command A returned: PR reviews required with **0 approving reviews**, **`require_code_owner_reviews: false`**, `enforce_admins: true`, force push/deletion disallowed, `strict: true`, and **`required_status_checks.contexts: []` — i.e. `ci` is not yet a required check**.
- Commands B, C, D are not reachable through the agent's proxy (HTTP 403), so the Actions-permission, environment-reviewer, branch-policy and secret-scope claims remain **human-reported and unverified by the agent**.
- Command E is a UI check and was not performed.

## 5. Remaining permission risks

1. **`ci` not required (observed).** Until `ci` is selected under required status checks, a PR can be merged with failing checks by anyone with merge rights.
2. **Zero required approvals (observed).** An agent identity with write access to pull requests could merge its own PR once checks pass. Require ≥ 1 approval and Code Owner review.
3. **The agent can push workflow files.** Pushing `.github/workflows/*` needs the app's `workflows` permission; it evidently has it. That is why code-owner review of `.github/**` matters. Reducing the app's permissions is an owner decision; agents must not request more.
4. **Environment secret hygiene.** Anyone able to modify `deploy.yml` on `main` can try to use the production secret, but only after the environment's reviewer approves each run. Review the deploying SHA and the workflow diff when approving.
5. **Render side.** The deploy hook URL is a bearer credential; rotate it if it ever appears in a log. Using `ref` disables Render auto-deploy for the service (per Render docs), which is desired here.
6. **Single human.** The owner is both author-approver and deployer; the independent AI review reduces but does not remove this.

## 6. Deploy-by-commit semantics (F7)

- Render documents a `ref` query parameter on deploy hooks that selects the commit to deploy ([Deploy Hooks](https://render.com/docs/deploy-hooks)); a 404 means the SHA is unknown to the service's repository and a 400 that the service is not Git-based. Deploying a specific commit through a hook turns auto-deploy off for the service.
- This was taken from Render's public documentation via search results; the owner should confirm once against the real service. The workflow does **not** rely on it alone: after the request, `deploy.yml` polls `GET /api/health` and succeeds only when `commit` (Render's `RENDER_GIT_COMMIT`) equals the tested SHA, otherwise it fails after 10 minutes.
- The deploy job also refuses to run when the tested SHA is no longer the head of `main`.
- Not yet validated against a live Render service (no production deployment is allowed during setup).

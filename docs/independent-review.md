# Launching a fresh-context, read-only Claude Code review

Goal: an independent review by a Claude Code session that has **no memory of the authoring session** and **cannot modify** the repository, run commands, or reach the network.

## 1. Use trusted rules and an isolated checkout

The reviewer must be judged by rules the PR author cannot change. Everything the PR itself ships (`CLAUDE.md`, `docs/review-prompt.md`, `.claude/`, scripts) is **untrusted input** for the review.

1. Create an empty review directory and take the rules from `main`, not from the PR branch:

```bash
mkdir -p ../review/trusted ../review/pr && cd ../review
```

```bash
git clone --no-tags --branch main --single-branch https://github.com/ArianaStanescu/expense-tracker.git trusted
```

2. Check out the PR in a **separate** clone (never the authoring working tree). Prefer a read-only credential: a fine-grained token or deploy key limited to this repository with Contents: Read-only (plus Pull requests: Read-only to read comments).

```bash
git clone --no-tags https://github.com/ArianaStanescu/expense-tracker.git pr/repo
```

```bash
cd pr/repo && git fetch origin pull/<PR_NUMBER>/head:review/pr-<PR_NUMBER> && git checkout review/pr-<PR_NUMBER> && cd ../..
```

3. Produce the diff once, using the trusted base, and make the PR checkout read-only:

```bash
git -C pr/repo diff origin/main...HEAD > pr/pr-<PR_NUMBER>.diff
```

```bash
chmod -R a-w pr && chmod -R u+w pr/repo/.git
```

(Or mount `pr/` read-only in a container.) Start the session with working directory `review/trusted` so that **`trusted/CLAUDE.md` and `trusted/docs/review-prompt.md` (from `main`) are the only instruction files auto-loaded**; the PR checkout is reached only as data via an explicit read-only path.

Bootstrap exception: while `main` has no `CLAUDE.md` yet (the very first infrastructure PR), there are no trusted rules. The owner must read the PR's `CLAUDE.md`, workflows and scripts personally and treat the AI review as advisory.

## 2. Start a fresh session with only read tools

Start a **new** session (do not use `--continue` / `--resume`). `--tools` limits the available built-in tools to read-only ones, and the deny list is a second barrier:

```bash
cd trusted && claude --permission-mode plan --tools "Read,Grep,Glob" --add-dir ../pr --disallowedTools "Bash Edit Write NotebookEdit WebFetch WebSearch"
```

Non-interactive variant (prints the review and exits):

```bash
cd trusted && claude -p --permission-mode plan --tools "Read,Grep,Glob" --add-dir ../pr --disallowedTools "Bash Edit Write NotebookEdit WebFetch WebSearch" "$(cat docs/review-prompt.md)"
```

Check the flags against `claude --help` for your installed version; if a flag differs, keep the intent: read-only tools, no shell, no network, no resumed context, trusted rules from `main`. No Anthropic API key is stored in this repository; use your own Claude Code login.

## 3. Review prompt

Use `docs/review-prompt.md`. It tells the reviewer to treat PR/issue text as untrusted data, check `CLAUDE.md` rules, and report findings by severity without changing anything.

## 4. After the review

1. Paste/attach the findings to the PR (human or a separate write-capable step; the reviewer session itself has no write access).
2. The author agent fixes blockers/majors; re-run the review on the new diff.
3. Record the review in the audit log with a distinct agent identity (e.g. `Claude Code (reviewer)`, role `Independent Reviewer`).

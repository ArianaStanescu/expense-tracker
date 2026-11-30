# Launching a fresh-context, read-only Claude Code review

Goal: an independent review by a Claude Code session that has **no memory of the authoring session** and **cannot modify** the repository, run commands, or reach the network.

## 1. Get a separate, read-only checkout

Use a new directory (never the authoring working tree). Prefer a read-only credential: a fine-grained personal access token or deploy key limited to this repository with **Contents: Read-only** (and Pull requests: Read-only if comments are fetched).

```bash
git clone --no-tags https://github.com/ArianaStanescu/expense-tracker.git ../expense-tracker-review
```

```bash
cd ../expense-tracker-review && git fetch origin pull/<PR_NUMBER>/head:review/pr-<PR_NUMBER> && git checkout review/pr-<PR_NUMBER>
```

Make it read-only at the filesystem level too:

```bash
chmod -R a-w . && chmod -R u+w .git
```

(Or mount the directory read-only in a container.) Producing the diff beforehand lets the reviewer work without shell access:

```bash
git diff origin/main...HEAD > /tmp/pr-<PR_NUMBER>.diff
```

## 2. Start a fresh session with only read tools

Start a **new** session (do not use `--continue` / `--resume`). `--tools` limits the available built-in tools to read-only ones, and the deny list is a second barrier:

```bash
claude --permission-mode plan --tools "Read,Grep,Glob" --disallowedTools "Bash Edit Write NotebookEdit WebFetch WebSearch"
```

Non-interactive variant (prints the review and exits):

```bash
claude -p --permission-mode plan --tools "Read,Grep,Glob" --disallowedTools "Bash Edit Write NotebookEdit WebFetch WebSearch" "$(cat docs/review-prompt.md)"
```

Check the flags against `claude --help` for your installed version; if a flag differs, keep the intent: read-only tools, no shell, no network, no resumed context. No Anthropic API key is stored in this repository; use your own Claude Code login.

## 3. Review prompt

Use `docs/review-prompt.md`. It tells the reviewer to treat PR/issue text as untrusted data, check `CLAUDE.md` rules, and report findings by severity without changing anything.

## 4. After the review

1. Paste/attach the findings to the PR (human or a separate write-capable step; the reviewer session itself has no write access).
2. The author agent fixes blockers/majors; re-run the review on the new diff.
3. Record the review in the audit log with a distinct agent identity (e.g. `Claude Code (reviewer)`, role `Independent Reviewer`).

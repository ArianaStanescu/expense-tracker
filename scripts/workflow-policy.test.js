// Static policy checks on workflows and pinned configuration. These run in CI, so a PR
// that weakens a control must also edit this file (which CODEOWNERS routes to the owner).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8');
const ci = read('.github/workflows/ci.yml');
const deploy = read('.github/workflows/deploy.yml');
const workflows = { 'ci.yml': ci, 'deploy.yml': deploy };

describe('workflow policy', () => {
  it('pins every external action to a full commit SHA with a version comment', () => {
    for (const [name, text] of Object.entries(workflows)) {
      const uses = text.split('\n').filter((l) => /^\s*-?\s*uses:/.test(l));
      // deploy.yml deliberately uses no third-party actions; ci.yml must have some, so the
      // loop below can never pass vacuously for the workflow that matters.
      if (name === 'ci.yml') expect(uses.length, 'ci.yml must contain pinned actions').toBeGreaterThanOrEqual(2);
      else expect(uses, `${name} must not introduce unpinned actions`).toEqual([]);
      for (const l of uses) expect(l, `${name}: ${l}`).toMatch(/uses:\s+[\w./-]+@[0-9a-f]{40}\s+# v\d/);
    }
  });

  it('declares read-only permissions and never grants write', () => {
    for (const [name, text] of Object.entries(workflows)) {
      expect(text, name).toMatch(/^permissions:\n\s+contents: read$/m);
      expect(text, name).not.toMatch(/:\s*write\b/);
    }
  });

  it('never uses pull_request_target and never enables shell tracing', () => {
    for (const [name, text] of Object.entries(workflows)) {
      expect(text, name).not.toMatch(/pull_request_target/);
      expect(text, name).not.toMatch(/set -[a-z]*x/);
    }
  });

  it('ci: stable `ci` check, correct triggers, restricted checkout credentials', () => {
    expect(ci).toMatch(/^on:\n\s+pull_request:\n\s+branches: \[main\]\n\s+push:\n\s+branches: \[main\]/m);
    expect(ci).toMatch(/^  ci:\n\s+name: ci$/m);
    expect(ci).toMatch(/persist-credentials: false/);
    expect(ci).toMatch(/fetch-depth: 0/);
    expect(ci).toMatch(/run: npm ci/);
    expect(ci).toMatch(/run: npm test/);
    expect(ci).toMatch(/run: npm run build/);
  });

  it('ci: audit verification and append-only comparison are mandatory steps', () => {
    expect(ci).toMatch(/npm run audit:log -- --verify/);
    expect(ci).toMatch(/audit-compare\.mjs/);
    expect(ci).not.toMatch(/continue-on-error/);
  });

  it('ci: gitleaks is checksum-verified, redacted, fails on findings and self-tested', () => {
    expect(ci).toMatch(/GITLEAKS_SHA256: [0-9a-f]{64}/);
    expect(ci).toMatch(/sha256sum --check --strict/);
    expect(ci).toMatch(/gitleaks git --redact .*--exit-code 2/);
    expect(ci).toMatch(/Gitleaks self-test/);
    expect(ci.match(/set -u \+e/g)).toHaveLength(2); // errexit off so exit codes are inspected, not skipped
    expect(ci).not.toMatch(/report-path/);
    expect(ci).not.toMatch(/^\s*gitleaks .*\|\| true/m);
  });

  it('deploy: only after successful CI on main, via the production environment', () => {
    expect(deploy).toMatch(/workflow_run:\n\s+workflows: \[CI\]\n\s+types: \[completed\]\n\s+branches: \[main\]/);
    expect(deploy).toMatch(/workflow_run\.conclusion == 'success'/);
    expect(deploy).toMatch(/workflow_run\.event == 'push'/);
    expect(deploy).toMatch(/environment:\n\s+name: production/);
    expect(deploy).toMatch(/cancel-in-progress: false/);
  });

  it('deploy: secret handling never exposes the deploy hook', () => {
    expect(deploy.match(/secrets\.RENDER_DEPLOY_HOOK/g)).toHaveLength(1);
    expect(deploy).toMatch(/::add-mask::\$RENDER_DEPLOY_HOOK/);
    expect(deploy).toMatch(/curl --config -/);
    for (const l of deploy.split('\n')) {
      // printf feeding `curl --config -` over stdin is the one intended use of the value.
      if (/^\s*echo\b/.test(l) && !l.includes('::add-mask::')) {
        expect(l, l).not.toMatch(/RENDER_DEPLOY_HOOK/);
      }
    }
    expect(deploy).not.toMatch(/--verbose|curl -v|--trace/);
  });

  it('deploy: pins the tested commit and verifies it is live; token scoped to one step', () => {
    expect(deploy).toMatch(/ref=%?s?.*TESTED_SHA|ref=\$\{?TESTED_SHA|ref=%s/);
    expect(deploy).toMatch(/\[ "\$live" = "\$TESTED_SHA" \]/);
    expect(deploy.match(/GH_TOKEN/g)).toHaveLength(1); // only the one step-level env entry
    expect(deploy.indexOf('GH_TOKEN:')).toBeGreaterThan(deploy.indexOf('steps:'));
  });
});

describe('pinned toolchain', () => {
  const pkg = JSON.parse(read('package.json'));
  it('pins Node.js exactly and consistently', () => {
    const v = read('.node-version').trim();
    expect(v).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.engines.node).toBe(v);
    expect(ci).toMatch(/node-version-file: \.node-version/);
  });
  it('pins all dependencies to exact versions', () => {
    for (const group of [pkg.dependencies, pkg.devDependencies]) {
      for (const [name, range] of Object.entries(group)) expect(range, name).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});

describe('protected paths are covered by CODEOWNERS and CLAUDE.md', () => {
  const owners = read('.github/CODEOWNERS');
  const claude = read('CLAUDE.md');
  const paths = ['/.github/', '/CLAUDE.md', '/audit/', '/scripts/', '/docs/', '/vite.config.js', '/package.json', '/package-lock.json', '/.npmrc', '/.node-version', '/.gitleaks', '/.claude/', '/.env.example'];
  it.each(paths)('%s', (p) => {
    expect(owners).toContain(p);
    expect(claude).toContain(p.replace(/^\//, '').replace(/\/$/, ''));
  });
});

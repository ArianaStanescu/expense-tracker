import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  appendEntry, verifyLog, verifyText, compareWithBase, loadBaseLog, hashEntry, GENESIS,
} from './audit-lib.mjs';

const input = { agent: 'a', role: 'r', action: 'did a thing', ticket: 'T-1', outcome: 'success' };
const mkdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
const tmp = () => path.join(mkdir(), 'log.jsonl');
const T = (s) => new Date(`2026-01-01T00:00:${s}.000Z`);
const build = (n) => {
  const f = tmp();
  for (let i = 0; i < n; i++) appendEntry(f, { ...input, action: `act ${i}` }, T(String(i + 10)));
  return f;
};
const rd = (f) => fs.readFileSync(f, 'utf8');
const CLI = path.resolve('scripts/audit-log.mjs');

describe('append + verify', () => {
  it('writes the UTC timestamp itself and chains entries', () => {
    const f = tmp();
    const a = appendEntry(f, { ...input, timestamp: '1999-01-01T00:00:00Z' });
    appendEntry(f, input);
    expect(a.timestamp.startsWith('1999')).toBe(false);
    expect(a.prev_hash).toBe(GENESIS);
    expect(verifyLog(f)).toEqual([]);
  });

  it('defaults ref to n/a and keeps each entry on one line', () => {
    const f = tmp();
    const e = appendEntry(f, { ...input, action: 'line1\nline2' });
    expect(e.ref).toBe('n/a');
    expect(rd(f).trim().split('\n')).toHaveLength(1);
  });

  it('rejects missing fields, bad outcome and non-string ref', () => {
    const f = tmp();
    for (const k of ['agent', 'role', 'action', 'ticket']) {
      expect(() => appendEntry(f, { ...input, [k]: ' ' })).toThrow(new RegExp(k));
    }
    expect(() => appendEntry(f, { ...input, outcome: 'maybe' })).toThrow(/outcome/);
    expect(() => appendEntry(f, { ...input, ref: 5 })).toThrow(/ref/);
    expect(fs.existsSync(f)).toBe(false);
  });

  it('accepts evidenced event_timestamp but rejects future or malformed ones', () => {
    const f = tmp();
    const e = appendEntry(f, { ...input, eventTimestamp: '2026-01-01T00:00:01.000Z' }, T('10'));
    expect(e.event_timestamp).toBe('2026-01-01T00:00:01.000Z');
    expect(verifyLog(f)).toEqual([]);
    expect(() => appendEntry(f, { ...input, eventTimestamp: '2026-01-01T00:00:59.000Z' }, T('11'))).toThrow(/future/);
    expect(() => appendEntry(f, { ...input, eventTimestamp: '2026-01-01 10:00' }, T('12'))).toThrow(/UTC/);
    expect(() => appendEntry(f, { ...input, eventTimestamp: '2026-01-01T00:00:01+02:00' }, T('12'))).toThrow(/UTC/);
  });

  it('detects edits, deletions, reordering and extra/missing fields', () => {
    const f = build(3);
    const lines = rd(f).trim().split('\n');
    expect(verifyText(lines.join('\n')).length).toBe(0);
    expect(verifyText(rd(f).replace('act 1', 'altered')).length).toBeGreaterThan(0);
    expect(verifyText([lines[0], lines[2]].join('\n')).length).toBeGreaterThan(0);
    expect(verifyText([lines[1], lines[0], lines[2]].join('\n')).length).toBeGreaterThan(0);
    const extra = { ...JSON.parse(lines[0]), injected: 'x' };
    expect(verifyText(JSON.stringify(extra)).some((p) => /fields/.test(p))).toBe(true);
    const { agent, ...missing } = JSON.parse(lines[0]);
    expect(verifyText(JSON.stringify(missing)).length).toBeGreaterThan(0);
  });

  it('flags non-UTC timestamps, invalid outcome, empty values and timestamp regressions', () => {
    const e = { ...JSON.parse(rd(build(1))) };
    const bad = (patch) => verifyText(JSON.stringify({ ...e, ...patch }));
    expect(bad({ timestamp: '2026-01-01T00:00:10+02:00' }).some((p) => /UTC/.test(p))).toBe(true);
    expect(bad({ timestamp: '2026-01-01 00:00:10' }).length).toBeGreaterThan(0);
    expect(bad({ outcome: 'ok' }).some((p) => /outcome/.test(p))).toBe(true);
    expect(bad({ action: '' }).some((p) => /empty action/.test(p))).toBe(true);
    // Timestamp ordering: build a validly chained log whose 2nd entry is earlier than the 1st.
    const first = { ...e };
    const second = { ...e, timestamp: '2026-01-01T00:00:01.000Z', prev_hash: hashEntry(first) };
    const out = verifyText([first, second].map((x) => JSON.stringify(x)).join('\n'));
    expect(out.some((p) => /earlier than the previous/.test(p))).toBe(true);
  });

  it('reports malformed JSON as a problem instead of crashing; empty log is valid', () => {
    expect(verifyText('{not json}\n').some((p) => /valid JSON/.test(p))).toBe(true);
    expect(verifyText('[1]\n').length).toBeGreaterThan(0);
    expect(verifyText('')).toEqual([]);
  });

  it('serialises writers with a lock and never leaves it behind', () => {
    const f = tmp();
    fs.writeFileSync(`${f}.lock`, '');
    expect(() => appendEntry(f, input, undefined, { lockTimeoutMs: 50 })).toThrow(/locked/);
    fs.rmSync(`${f}.lock`);
    appendEntry(f, input);
    expect(fs.existsSync(`${f}.lock`)).toBe(false);
  });

  it('keeps the chain valid under genuinely concurrent writer processes', async () => {
    const f = tmp();
    const N = 8;
    const args = ['--file', f, '--agent', 'a', '--role', 'r', '--action', 'x', '--ticket', 'T', '--outcome', 'success'];
    // All children are spawned before any is awaited, so they overlap in time.
    const children = Array.from({ length: N }, () => new Promise((resolve) => {
      const c = spawn('node', [CLI, ...args], { stdio: 'ignore' });
      c.on('close', (code) => resolve(code));
    }));
    const codes = await Promise.all(children);
    expect(codes).toEqual(Array(N).fill(0));
    expect(verifyLog(f)).toEqual([]);
    expect(rd(f).trim().split('\n')).toHaveLength(N);
    expect(fs.existsSync(`${f}.lock`)).toBe(false);
  }, 30_000);
});

describe('CLI', () => {
  it('--verify exits 1 on a tampered log and 0 on a good one', () => {
    const f = build(2);
    const ok = spawnSync('node', [CLI, '--verify', '--file', f]);
    expect(ok.status).toBe(0);
    fs.writeFileSync(f, rd(f).replace('act 0', 'altered'));
    expect(spawnSync('node', [CLI, '--verify', '--file', f]).status).toBe(1);
  });

  it('rejects an invalid entry with exit code 1', () => {
    const f = tmp();
    const r = spawnSync('node', [CLI, '--file', f, '--agent', 'a', '--role', 'r', '--action', 'x', '--ticket', 'T', '--outcome', 'bogus']);
    expect(r.status).toBe(1);
  });
});

describe('append-only comparison against the trusted base', () => {
  const base = rd(build(3));
  const lines = base.trim().split('\n');
  it('allows initial setup when the base has no audit log', () => {
    expect(compareWithBase(null, base)).toEqual([]);
  });
  it('allows identical and appended logs', () => {
    expect(compareWithBase(base, base)).toEqual([]);
    const f = tmp();
    fs.writeFileSync(f, base);
    appendEntry(f, input, T('50'));
    expect(compareWithBase(base, rd(f))).toEqual([]);
    expect(verifyLog(f)).toEqual([]);
  });
  it('rejects modification of an existing entry', () => {
    expect(compareWithBase(base, base.replace('act 1', 'altered')).length).toBeGreaterThan(0);
  });
  it('rejects truncation and deletion of the whole log', () => {
    expect(compareWithBase(base, lines.slice(0, 2).join('\n') + '\n').some((p) => /truncated/.test(p))).toBe(true);
    expect(compareWithBase(base, '').some((p) => /truncated/.test(p))).toBe(true);
  });
  it('rejects reordering and replacing the history with a self-consistent forgery', () => {
    expect(compareWithBase(base, [lines[1], lines[0], lines[2]].join('\n') + '\n').length).toBeGreaterThan(0);
    const forged = rd(build(3)).replace(/act/g, 'fake'); // chain may be re-derivable by an attacker
    expect(compareWithBase(base, forged).length).toBeGreaterThan(0);
  });
});

describe('loadBaseLog (git integration)', () => {
  const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim();
  const repo = () => { const d = mkdir(); git(d, 'init', '-q'); return d; };

  it('returns null when base commit has no audit log, content when it has one', () => {
    const d = repo();
    fs.writeFileSync(path.join(d, 'a.txt'), 'x');
    git(d, 'add', '.'); git(d, 'commit', '-qm', 'one');
    const c1 = git(d, 'rev-parse', 'HEAD');
    expect(loadBaseLog(c1, 'audit/audit-log.jsonl', d)).toBeNull();
    fs.mkdirSync(path.join(d, 'audit'));
    fs.writeFileSync(path.join(d, 'audit/audit-log.jsonl'), 'LINE\n');
    git(d, 'add', '.'); git(d, 'commit', '-qm', 'two');
    expect(loadBaseLog(git(d, 'rev-parse', 'HEAD'), 'audit/audit-log.jsonl', d)).toBe('LINE\n');
  });

  it('fails closed on an unknown, short or malformed base (never treated as "no log")', () => {
    const d = repo();
    fs.writeFileSync(path.join(d, 'a.txt'), 'x');
    git(d, 'add', '.'); git(d, 'commit', '-qm', 'one');
    expect(() => loadBaseLog('f'.repeat(40), 'audit/audit-log.jsonl', d)).toThrow(/not available/);
    expect(() => loadBaseLog('abc123', 'audit/audit-log.jsonl', d)).toThrow(/40-hex/);
    expect(() => loadBaseLog('HEAD; rm -rf /', 'audit/audit-log.jsonl', d)).toThrow(/40-hex/);
  });
});

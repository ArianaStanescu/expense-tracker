import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendEntry, verifyLog } from './audit-lib.mjs';

const input = {
  agent: 'test-agent',
  role: 'tester',
  action: 'did a thing',
  ticket: 'T-1',
  outcome: 'success',
};
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'audit-')), 'log.jsonl');

describe('audit log', () => {
  it('writes a UTC timestamp itself and chains entries', () => {
    const f = tmp();
    const a = appendEntry(f, { ...input, timestamp: '1999-01-01T00:00:00Z' });
    appendEntry(f, input);
    expect(a.timestamp).toMatch(/Z$/);
    expect(a.timestamp.startsWith('1999')).toBe(false);
    expect(verifyLog(f)).toEqual([]);
  });

  it('rejects entries with missing fields or bad outcome', () => {
    const f = tmp();
    expect(() => appendEntry(f, { ...input, ticket: '' })).toThrow(/ticket/);
    expect(() => appendEntry(f, { ...input, outcome: 'maybe' })).toThrow(/outcome/);
  });

  it('detects tampering', () => {
    const f = tmp();
    appendEntry(f, input);
    appendEntry(f, input);
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('did a thing', 'altered'));
    expect(verifyLog(f).length).toBeGreaterThan(0);
  });
});

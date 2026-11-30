#!/usr/bin/env node
// CI check: the audit log on this branch must preserve every entry from the trusted base
// commit (append-only) and be structurally valid. Usage: audit-compare.mjs --base-sha <sha>
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { compareWithBase, loadBaseLog, verifyText } from './audit-lib.mjs';

const LOG = 'audit/audit-log.jsonl';
const { values } = parseArgs({ options: { 'base-sha': { type: 'string' } } });
const baseSha = values['base-sha'] ?? '';
const head = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '';

let base;
if (/^0{40}$/.test(baseSha)) {
  console.log('No previous commit (new branch); nothing to compare against.');
  base = null;
} else {
  try {
    base = loadBaseLog(baseSha, LOG);
  } catch (err) {
    console.error(`audit compare failed: ${err.message}`);
    process.exit(1);
  }
}
if (base === null) console.log('Base has no audit log: treating as initial setup (chain still verified).');

const problems = [...compareWithBase(base, head), ...verifyText(head)];
if (problems.length) {
  console.error(problems.map((p) => `::error::${p}`).join('\n'));
  process.exit(1);
}
console.log('audit log is append-only relative to base and valid');

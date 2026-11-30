#!/usr/bin/env node
// Usage:
//   npm run audit:log -- --agent "Claude Code" --role "Infrastructure Agent" \
//     --action "Created CI workflow" --ticket M1-SETUP --ref <sha-or-PR> --outcome success
//   npm run audit:log -- --verify
import { parseArgs } from 'node:util';
import { appendEntry, verifyLog } from './audit-lib.mjs';

const LOG = new URL('../audit/audit-log.jsonl', import.meta.url).pathname;

const { values } = parseArgs({
  options: {
    agent: { type: 'string' },
    role: { type: 'string' },
    action: { type: 'string' },
    ticket: { type: 'string' },
    ref: { type: 'string' },
    outcome: { type: 'string' },
    verify: { type: 'boolean', default: false },
  },
});

if (values.verify) {
  const problems = verifyLog(LOG);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('audit log OK');
} else {
  try {
    console.log(JSON.stringify(appendEntry(LOG, values)));
  } catch (err) {
    console.error(`audit entry rejected: ${err.message}`);
    process.exit(1);
  }
}

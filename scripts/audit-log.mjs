#!/usr/bin/env node
// Usage (record an action IMMEDIATELY after it happens; one writer at a time):
//   npm run audit:log -- --agent "Claude Code" --role "Infrastructure Agent" \
//     --action "Created CI workflow" --ticket M1-SETUP --ref <sha-or-PR> --outcome success
//   Late recording of an earlier, evidenced event (e.g. from git history):
//     add --event-time <UTC ISO-8601 with ms>; the recording `timestamp` is still "now".
//   npm run audit:log -- --verify
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { appendEntry, verifyLog } from './audit-lib.mjs';

const { values } = parseArgs({
  options: {
    agent: { type: 'string' },
    role: { type: 'string' },
    action: { type: 'string' },
    ticket: { type: 'string' },
    ref: { type: 'string' },
    outcome: { type: 'string' },
    'event-time': { type: 'string' },
    file: { type: 'string' },
    verify: { type: 'boolean', default: false },
  },
});

const LOG = values.file ?? fileURLToPath(new URL('../audit/audit-log.jsonl', import.meta.url));

if (values.verify) {
  const problems = verifyLog(LOG);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('audit log OK');
} else {
  try {
    console.log(JSON.stringify(appendEntry(LOG, { ...values, eventTimestamp: values['event-time'] })));
  } catch (err) {
    console.error(`audit entry rejected: ${err.message}`);
    process.exit(1);
  }
}

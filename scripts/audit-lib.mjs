import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const OUTCOMES = ['success', 'failure', 'blocked', 'partial'];
export const FIELDS = ['timestamp', 'agent', 'role', 'action', 'ticket', 'ref', 'outcome', 'prev_hash'];
const GENESIS = '0'.repeat(64);

export const hashEntry = (entry) =>
  crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex');

export function validateInput({ agent, role, action, ticket, ref, outcome }) {
  const errors = [];
  for (const [k, v] of Object.entries({ agent, role, action, ticket, outcome })) {
    if (typeof v !== 'string' || v.trim() === '') errors.push(`missing required field: ${k}`);
  }
  if (outcome && !OUTCOMES.includes(outcome)) {
    errors.push(`outcome must be one of: ${OUTCOMES.join(', ')}`);
  }
  if (ref !== undefined && typeof ref !== 'string') errors.push('ref must be a string');
  return errors;
}

export function readEntries(file) {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

// The timestamp is always generated here (UTC) and can never be supplied by the caller.
export function buildEntry(input, prevHash, now = new Date()) {
  const errors = validateInput(input);
  if (errors.length) throw new Error(errors.join('; '));
  return {
    timestamp: now.toISOString(),
    agent: input.agent.trim(),
    role: input.role.trim(),
    action: input.action.trim(),
    ticket: input.ticket.trim(),
    ref: (input.ref ?? '').trim() || 'n/a',
    outcome: input.outcome,
    prev_hash: prevHash,
  };
}

export function appendEntry(file, input, now = new Date()) {
  const entries = readEntries(file);
  const prev = entries.length ? hashEntry(entries[entries.length - 1]) : GENESIS;
  const entry = buildEntry(input, prev, now);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(entry) + '\n');
  return entry;
}

// Verifies field shape, UTC timestamps, and the hash chain (tamper evidence).
export function verifyLog(file) {
  const problems = [];
  let prev = GENESIS;
  readEntries(file).forEach((e, i) => {
    const n = i + 1;
    if (Object.keys(e).join() !== FIELDS.join()) problems.push(`entry ${n}: unexpected fields`);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(e.timestamp ?? '')) {
      problems.push(`entry ${n}: timestamp is not UTC ISO-8601`);
    }
    if (!OUTCOMES.includes(e.outcome)) problems.push(`entry ${n}: invalid outcome`);
    if (e.prev_hash !== prev) problems.push(`entry ${n}: hash chain broken`);
    prev = hashEntry(e);
  });
  return problems;
}

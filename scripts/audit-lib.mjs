import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const OUTCOMES = ['success', 'failure', 'blocked', 'partial'];
// Entries written before `event_timestamp` existed use BASE_FIELDS; later entries may
// carry the optional field. Both key orders are accepted; anything else is rejected.
export const BASE_FIELDS = ['timestamp', 'agent', 'role', 'action', 'ticket', 'ref', 'outcome', 'prev_hash'];
export const FIELDS_WITH_EVENT_TIME = [
  'timestamp', 'event_timestamp', 'agent', 'role', 'action', 'ticket', 'ref', 'outcome', 'prev_hash',
];
export const GENESIS = '0'.repeat(64);
const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const LOCK_STALE_MS = 60_000;

export const hashEntry = (entry) =>
  crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex');

const isUtcIso = (s) => typeof s === 'string' && UTC_ISO.test(s) && !Number.isNaN(Date.parse(s));

export function validateInput({ agent, role, action, ticket, ref, outcome, eventTimestamp }) {
  const errors = [];
  for (const [k, v] of Object.entries({ agent, role, action, ticket, outcome })) {
    if (typeof v !== 'string' || v.trim() === '') errors.push(`missing required field: ${k}`);
  }
  if (outcome && !OUTCOMES.includes(outcome)) {
    errors.push(`outcome must be one of: ${OUTCOMES.join(', ')}`);
  }
  if (ref !== undefined && typeof ref !== 'string') errors.push('ref must be a string');
  if (eventTimestamp !== undefined && !isUtcIso(eventTimestamp)) {
    errors.push('event timestamp must be UTC ISO-8601 with milliseconds, e.g. 2026-01-01T00:00:00.000Z');
  }
  return errors;
}

// Parses JSONL text. Never throws: malformed lines are reported as problems.
export function parseLog(text) {
  const entries = [];
  const problems = [];
  (text ?? '').split('\n').forEach((line, i) => {
    if (line === '') return;
    try {
      const e = JSON.parse(line);
      if (e === null || typeof e !== 'object' || Array.isArray(e)) throw new Error('not an object');
      entries.push(e);
    } catch {
      problems.push(`line ${i + 1}: not a valid JSON object`);
    }
  });
  return { entries, problems };
}

export function readEntries(file) {
  if (!fs.existsSync(file)) return [];
  const { entries, problems } = parseLog(fs.readFileSync(file, 'utf8'));
  if (problems.length) throw new Error(`audit log is corrupt: ${problems.join('; ')}`);
  return entries;
}

// Both timestamps are validated; `timestamp` is always generated here (the moment of
// recording) and can never be supplied by the caller. `event_timestamp` (optional) is the
// time the event actually happened, for entries recorded afterwards; it needs evidence
// (e.g. a git commit time) and must not be later than the recording time.
export function buildEntry(input, prevHash, now = new Date()) {
  const errors = validateInput(input);
  if (input.eventTimestamp && Date.parse(input.eventTimestamp) > now.getTime()) {
    errors.push('event timestamp is in the future');
  }
  if (errors.length) throw new Error(errors.join('; '));
  const entry = { timestamp: now.toISOString() };
  if (input.eventTimestamp) entry.event_timestamp = input.eventTimestamp;
  Object.assign(entry, {
    agent: input.agent.trim(),
    role: input.role.trim(),
    action: input.action.trim(),
    ticket: input.ticket.trim(),
    ref: (input.ref ?? '').trim() || 'n/a',
    outcome: input.outcome,
    prev_hash: prevHash,
  });
  return entry;
}

// Writers are serialised with an exclusive lock file. A writer that finds a fresh lock waits
// (up to lockTimeoutMs) for it to be released, so genuinely concurrent processes all succeed.
// A lock older than LOCK_STALE_MS is treated as abandoned and reported, never silently removed.
function withLock(file, fn, lockTimeoutMs) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  const deadline = Date.now() + lockTimeoutMs;
  let fd;
  for (;;) {
    try {
      fd = fs.openSync(lock, 'wx');
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let age = 0;
      try {
        age = Date.now() - fs.statSync(lock).mtimeMs;
      } catch {
        continue; // lock vanished between open and stat: retry immediately
      }
      if (age > LOCK_STALE_MS) {
        throw new Error(`stale audit lock (${lock}); verify no other writer is running, then delete it`);
      }
      if (Date.now() >= deadline) throw new Error(`audit log is locked by another writer (${lock})`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try {
    return fn();
  } finally {
    fs.closeSync(fd);
    fs.rmSync(lock, { force: true });
  }
}

// `now` is injectable for tests; by default the recording time is taken INSIDE the lock so
// concurrent writers can never record timestamps out of order.
export function appendEntry(file, input, now, { lockTimeoutMs = 5000 } = {}) {
  return withLock(file, () => {
    const entries = readEntries(file);
    const prev = entries.length ? hashEntry(entries[entries.length - 1]) : GENESIS;
    const entry = buildEntry(input, prev, now ?? new Date());
    fs.appendFileSync(file, JSON.stringify(entry) + '\n');
    return entry;
  }, lockTimeoutMs);
}

// Structural validation: fields, UTC timestamps, outcome enum, hash chain, ordering.
export function verifyText(text) {
  const { entries, problems } = parseLog(text);
  let prev = GENESIS;
  let prevTime = -Infinity;
  entries.forEach((e, i) => {
    const n = i + 1;
    const keys = Object.keys(e).join();
    if (keys !== BASE_FIELDS.join() && keys !== FIELDS_WITH_EVENT_TIME.join()) {
      problems.push(`entry ${n}: unexpected or missing fields`);
    }
    for (const k of ['agent', 'role', 'action', 'ticket', 'ref']) {
      if (typeof e[k] !== 'string' || e[k].trim() === '') problems.push(`entry ${n}: empty ${k}`);
    }
    if (!isUtcIso(e.timestamp)) {
      problems.push(`entry ${n}: timestamp is not UTC ISO-8601`);
    } else {
      const t = Date.parse(e.timestamp);
      if (t < prevTime) problems.push(`entry ${n}: timestamp is earlier than the previous entry`);
      prevTime = t;
      if ('event_timestamp' in e) {
        if (!isUtcIso(e.event_timestamp)) problems.push(`entry ${n}: event_timestamp is not UTC ISO-8601`);
        else if (Date.parse(e.event_timestamp) > t) problems.push(`entry ${n}: event_timestamp is after recording timestamp`);
      }
    }
    if (!OUTCOMES.includes(e.outcome)) problems.push(`entry ${n}: invalid outcome`);
    if (e.prev_hash !== prev) problems.push(`entry ${n}: hash chain broken`);
    prev = hashEntry(e);
  });
  return problems;
}

export function verifyLog(file) {
  return verifyText(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
}

// Append-only check against the trusted base. `baseText === null` means the base has no
// audit log (initial setup): nothing to preserve. Otherwise every base line must appear
// byte-for-byte, in order, as the head's leading lines.
export function compareWithBase(baseText, headText) {
  if (baseText === null) return [];
  const problems = [];
  const lines = (t) => (t ?? '').split('\n').filter((l) => l !== '');
  const base = lines(baseText);
  const head = lines(headText);
  if (head.length < base.length) {
    problems.push(`audit log truncated: base has ${base.length} entries, head has ${head.length}`);
  }
  for (let i = 0; i < Math.min(base.length, head.length); i++) {
    if (base[i] !== head[i]) problems.push(`existing entry ${i + 1} was modified or reordered`);
  }
  return problems;
}

// Reads the audit log from a trusted base commit. Returns null only when the base commit
// exists and genuinely contains no audit log; an unusable base is an error, never a skip.
export function loadBaseLog(baseSha, logPath = 'audit/audit-log.jsonl', cwd = process.cwd()) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (!/^[0-9a-f]{40}$/.test(baseSha)) throw new Error('base SHA must be a full 40-hex commit id');
  try {
    git('cat-file', '-e', `${baseSha}^{commit}`);
  } catch {
    throw new Error(`base commit ${baseSha} is not available in this checkout (use fetch-depth: 0)`);
  }
  try {
    git('cat-file', '-e', `${baseSha}:${logPath}`);
  } catch {
    return null;
  }
  return git('show', `${baseSha}:${logPath}`);
}

// Server-side validation for expenses. Never trust client data.
// Money is handled as integer minor units (bani, 1 RON = 100 bani) to avoid
// floating-point errors; amounts are parsed from decimal strings, not floats.

export const CURRENCY = 'RON';
export const CATEGORIES = ['Food', 'Transport', 'Shopping', 'Bills', 'Entertainment', 'Other'];
export const MAX_AMOUNT_MINOR = 100_000_000; // 1,000,000.00 RON
export const MAX_DESCRIPTION = 200;

const AMOUNT_RE = /^\d{1,9}(\.\d{1,2})?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseAmountMinor(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  const text = String(value).trim();
  if (!AMOUNT_RE.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (minor <= 0 || minor > MAX_AMOUNT_MINOR) return null;
  return minor;
}

export function formatMinor(minor) {
  const whole = Math.floor(minor / 100);
  const frac = String(minor % 100).padStart(2, '0');
  return `${whole}.${frac}`;
}

function isRealDate(text) {
  const m = DATE_RE.exec(text);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function validateExpense(body, now = new Date()) {
  const errors = {};
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, errors: { body: 'Request body must be a JSON object.' } };
  }

  const amountMinor = parseAmountMinor(body.amount);
  if (body.amount === undefined || body.amount === null || body.amount === '') {
    errors.amount = 'Amount is required.';
  } else if (amountMinor === null) {
    errors.amount = 'Amount must be a positive number with at most 2 decimals (max 1000000.00).';
  }

  if (body.category === undefined || body.category === null || body.category === '') {
    errors.category = 'Category is required.';
  } else if (!CATEGORIES.includes(body.category)) {
    errors.category = `Category must be one of: ${CATEGORIES.join(', ')}.`;
  }

  let description = '';
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== 'string') {
      errors.description = 'Description must be text.';
    } else {
      description = body.description.trim();
      if (description.length > MAX_DESCRIPTION) {
        errors.description = `Description must be at most ${MAX_DESCRIPTION} characters.`;
      }
    }
  }

  if (body.date === undefined || body.date === null || body.date === '') {
    errors.date = 'Date is required.';
  } else if (typeof body.date !== 'string' || !isRealDate(body.date)) {
    errors.date = 'Date must be a valid date in YYYY-MM-DD format.';
  } else if (body.date > now.toISOString().slice(0, 10)) {
    errors.date = 'Date cannot be in the future.';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { amountMinor, category: body.category, description, date: body.date },
  };
}

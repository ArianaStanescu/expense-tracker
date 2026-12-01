// Client-side validation (UX only; the server re-validates everything).
// Mirrors server/validation.js; parity is covered by server/validation.test.js.

export const CATEGORIES = ['Food', 'Transport', 'Shopping', 'Bills', 'Entertainment', 'Other'];
const AMOUNT_RE = /^\d{1,9}(\.\d{1,2})?$/;

export function validateForm({ amount, category, description, date }, today) {
  const errors = {};
  const a = String(amount ?? '').trim();
  if (a === '') errors.amount = 'Amount is required.';
  else if (!AMOUNT_RE.test(a) || Number(a) <= 0 || Number(a) > 1000000) {
    errors.amount = 'Amount must be a positive number with at most 2 decimals (max 1000000.00).';
  }
  if (!category) errors.category = 'Category is required.';
  else if (!CATEGORIES.includes(category)) errors.category = 'Choose a valid category.';
  if ((description ?? '').trim().length > 200) {
    errors.description = 'Description must be at most 200 characters.';
  }
  if (!date) errors.date = 'Date is required.';
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    errors.date = 'Date must be a valid date in YYYY-MM-DD format.';
  } else if (date > today) errors.date = 'Date cannot be in the future.';
  return errors;
}

import express from 'express';
import { randomUUID } from 'node:crypto';
import { CURRENCY, formatMinor, validateExpense } from './validation.js';

// DEMO ONLY: expenses are kept in process memory, are shared by all visitors,
// and are lost on restart. Capped to bound memory use. Synthetic data only.
export const MAX_EXPENSES = 500;

function present(e) {
  return {
    id: e.id,
    amount: formatMinor(e.amountMinor),
    currency: CURRENCY,
    category: e.category,
    description: e.description,
    date: e.date,
  };
}

export function createExpensesRouter() {
  const store = [];
  const router = express.Router();
  router.use(express.json({ limit: '10kb' }));

  const total = () => formatMinor(store.reduce((sum, e) => sum + e.amountMinor, 0));

  router.get('/', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const expenses = [...store]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map(present);
    res.json({ expenses, total: total(), currency: CURRENCY, demo: true });
  });

  router.post('/', (req, res) => {
    const result = validateExpense(req.body);
    if (!result.ok) {
      return res.status(400).json({ error: 'Validation failed', errors: result.errors });
    }
    if (store.length >= MAX_EXPENSES) {
      return res.status(507).json({ error: 'Demo storage is full.' });
    }
    const expense = { id: randomUUID(), ...result.value };
    store.push(expense);
    res.status(201).json({ expense: present(expense), total: total(), currency: CURRENCY });
  });

  // Malformed / oversized JSON -> JSON error, no stack trace or body echoed.
  // eslint-disable-next-line no-unused-vars
  router.use((err, _req, res, _next) => {
    const status = err.status === 413 ? 413 : 400;
    res.status(status).json({
      error: status === 413 ? 'Request body too large.' : 'Invalid JSON body.',
    });
  });

  return router;
}

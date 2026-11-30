import { useCallback, useEffect, useState } from 'react';
import { CATEGORIES, validateForm } from './validation.js';

const today = () => new Date().toISOString().slice(0, 10);
const emptyForm = () => ({ amount: '', category: '', description: '', date: today() });

export default function App() {
  const [status, setStatus] = useState('checking...');
  const [data, setData] = useState({ expenses: [], total: '0.00', currency: 'RON' });
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetch('/api/expenses')
      .then((r) => r.json())
      .then(setData)
      .catch(() => setMessage('Could not load expenses.'));
  }, []);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setStatus(d.status))
      .catch(() => setStatus('unreachable'));
    load();
  }, [load]);

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setMessage('');
    const found = validateForm(form, today());
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    try {
      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 201) {
        setForm(emptyForm());
        setMessage('Expense added.');
        load();
      } else {
        setErrors(body.errors || {});
        setMessage(body.error || 'Could not add expense.');
      }
    } catch {
      setMessage('Could not reach the server.');
    } finally {
      setBusy(false);
    }
  }

  const field = (name, label, control) => (
    <div>
      <label htmlFor={name}>{label}</label> {control}
      {errors[name] && (
        <div role="alert" style={{ color: '#b00020' }}>
          {errors[name]}
        </div>
      )}
    </div>
  );

  return (
    <main style={{ maxWidth: 640, margin: '0 auto', fontFamily: 'sans-serif' }}>
      <h1>Expense Tracker</h1>
      <p role="note" style={{ background: '#fff3cd', padding: 8 }}>
        <strong>Demo only:</strong> do not enter real personal or financial data. Expenses are
        stored temporarily in server memory, are visible to all visitors and are lost on restart.
      </p>
      <p>API status: {status}</p>

      <form onSubmit={onSubmit} noValidate aria-label="Add expense">
        {field(
          'amount',
          `Amount (${data.currency})`,
          <input id="amount" inputMode="decimal" value={form.amount} onChange={update('amount')} />,
        )}
        {field(
          'category',
          'Category',
          <select id="category" value={form.category} onChange={update('category')}>
            <option value="">Select…</option>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>,
        )}
        {field(
          'description',
          'Description (optional)',
          <input
            id="description"
            maxLength={200}
            value={form.description}
            onChange={update('description')}
          />,
        )}
        {field(
          'date',
          'Date',
          <input id="date" type="date" max={today()} value={form.date} onChange={update('date')} />,
        )}
        <button type="submit" disabled={busy}>
          Add expense
        </button>
        {message && <p role="status">{message}</p>}
      </form>

      <h2>Expenses</h2>
      <p>
        <strong>
          Total: {data.total} {data.currency}
        </strong>
      </p>
      {data.expenses.length === 0 ? (
        <p>No expenses yet.</p>
      ) : (
        <ul>
          {data.expenses.map((x) => (
            <li key={x.id}>
              {x.date} — {x.category} — {x.amount} {x.currency}
              {x.description ? ` — ${x.description}` : ''}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

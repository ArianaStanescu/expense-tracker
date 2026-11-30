import { describe, it, expect } from 'vitest';
import { parseAmountMinor, formatMinor, validateExpense } from './validation.js';
import { validateForm } from '../client/src/validation.js';

describe('money helpers', () => {
  it('parses to integer minor units', () => {
    expect(parseAmountMinor('19.99')).toBe(1999);
    expect(parseAmountMinor('0.1')).toBe(10);
    expect(parseAmountMinor(5)).toBe(500);
    expect(parseAmountMinor('1000000')).toBe(100000000);
  });
  it('rejects bad amounts', () => {
    for (const v of ['', ' ', '0', '0.00', '-1', '+1', '1,5', '1e2', 'NaN', null, undefined, {}, Infinity]) {
      expect(parseAmountMinor(v)).toBeNull();
    }
  });
  it('formats minor units', () => {
    expect(formatMinor(5)).toBe('0.05');
    expect(formatMinor(123456)).toBe('1234.56');
  });
});

describe('client/server validation parity', () => {
  const today = new Date().toISOString().slice(0, 10);
  const base = { amount: '10', category: 'Food', description: '', date: '2024-01-01' };
  const variants = [
    base,
    { ...base, amount: '' },
    { ...base, amount: '0' },
    { ...base, amount: '-3' },
    { ...base, amount: 'x' },
    { ...base, amount: '1.999' },
    { ...base, amount: '1000000.01' },
    { ...base, category: '' },
    { ...base, category: 'Nope' },
    { ...base, description: 'y'.repeat(201) },
    { ...base, date: '' },
    { ...base, date: '2024-13-01' },
    { ...base, date: '2999-01-01' },
  ];
  it.each(variants.map((v, i) => [i, v]))('variant %i agrees', (_i, v) => {
    const server = validateExpense(v);
    const client = validateForm(v, today);
    const serverFields = server.ok ? [] : Object.keys(server.errors).sort();
    expect(Object.keys(client).sort()).toEqual(serverFields);
  });
});

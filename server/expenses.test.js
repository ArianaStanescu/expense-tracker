import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { MAX_EXPENSES } from './expenses.js';

const valid = { amount: '12.50', category: 'Food', description: 'Synthetic lunch', date: '2024-05-01' };
const post = (app, body) => request(app).post('/api/expenses').send(body);

describe('POST /api/expenses (success)', () => {
  it('creates an expense in RON and lists it with a total', async () => {
    const app = createApp();
    const res = await post(app, valid);
    expect(res.status).toBe(201);
    expect(res.body.expense).toMatchObject({ amount: '12.50', currency: 'RON', category: 'Food', date: '2024-05-01' });
    expect(res.body.expense.id).toBeTruthy();

    const list = await request(app).get('/api/expenses');
    expect(list.body.expenses).toHaveLength(1);
    expect(list.body.total).toBe('12.50');
    expect(list.body.currency).toBe('RON');
    expect(list.body.demo).toBe(true);
  });

  it('allows an empty/missing description and accepts numeric amounts', async () => {
    const app = createApp();
    const res = await post(app, { amount: 3, category: 'Other', date: '2024-05-01' });
    expect(res.status).toBe(201);
    expect(res.body.expense.description).toBe('');
    expect(res.body.expense.amount).toBe('3.00');
  });

  it('sums money exactly (no floating-point drift)', async () => {
    const app = createApp();
    for (const amount of ['0.10', '0.20', '0.07']) await post(app, { ...valid, amount });
    const list = await request(app).get('/api/expenses');
    expect(list.body.total).toBe('0.37');
  });

  it('keeps storage isolated per app instance', async () => {
    const a = createApp();
    await post(a, valid);
    const b = await request(createApp()).get('/api/expenses');
    expect(b.body.expenses).toHaveLength(0);
    expect(b.body.total).toBe('0.00');
  });

  it('returns descriptions as data (JSON), not markup', async () => {
    const app = createApp();
    await post(app, { ...valid, description: '<script>alert(1)</script>' });
    const list = await request(app).get('/api/expenses');
    expect(list.headers['content-type']).toMatch(/application\/json/);
    expect(list.body.expenses[0].description).toBe('<script>alert(1)</script>');
  });
});

describe('POST /api/expenses (invalid input)', () => {
  const cases = [
    ['missing amount', { ...valid, amount: undefined }, 'amount'],
    ['zero amount', { ...valid, amount: '0' }, 'amount'],
    ['negative amount', { ...valid, amount: '-5' }, 'amount'],
    ['non-numeric amount', { ...valid, amount: 'abc' }, 'amount'],
    ['exponent amount', { ...valid, amount: '1e3' }, 'amount'],
    ['more than 2 decimals', { ...valid, amount: '1.234' }, 'amount'],
    ['amount too large', { ...valid, amount: '1000000.01' }, 'amount'],
    ['array amount', { ...valid, amount: [5] }, 'amount'],
    ['missing category', { ...valid, category: undefined }, 'category'],
    ['unknown category', { ...valid, category: 'Gambling' }, 'category'],
    ['non-string description', { ...valid, description: 42 }, 'description'],
    ['overlong description', { ...valid, description: 'x'.repeat(201) }, 'description'],
    ['missing date', { ...valid, date: undefined }, 'date'],
    ['malformed date', { ...valid, date: '01/05/2024' }, 'date'],
    ['impossible date', { ...valid, date: '2024-02-30' }, 'date'],
    ['future date', { ...valid, date: '2999-01-01' }, 'date'],
  ];

  it.each(cases)('rejects %s with 400 and a field error, storing nothing', async (_n, body, field) => {
    const app = createApp();
    const res = await post(app, body);
    expect(res.status).toBe(400);
    expect(res.body.errors[field]).toEqual(expect.any(String));
    const list = await request(app).get('/api/expenses');
    expect(list.body.expenses).toHaveLength(0);
  });

  it('reports every invalid field at once', async () => {
    const res = await post(createApp(), {});
    expect(Object.keys(res.body.errors).sort()).toEqual(['amount', 'category', 'date']);
  });

  it('rejects a non-object JSON body', async () => {
    const res = await request(createApp()).post('/api/expenses').send([1, 2]);
    expect(res.status).toBe(400);
  });

  it('rejects malformed JSON without leaking details', async () => {
    const res = await request(createApp())
      .post('/api/expenses')
      .set('Content-Type', 'application/json')
      .send('{"amount": ');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid JSON body.' });
  });

  it('rejects oversized bodies with 413', async () => {
    const res = await post(createApp(), { ...valid, description: 'x'.repeat(20000) });
    expect(res.status).toBe(413);
  });

  it('stops accepting expenses when demo storage is full', async () => {
    const app = createApp();
    for (let i = 0; i < MAX_EXPENSES; i++) await post(app, valid);
    const res = await post(app, valid);
    expect(res.status).toBe(507);
  });
});

import { describe, it, expect, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';

describe('GET /api/health', () => {
  const original = process.env.RENDER_GIT_COMMIT;
  afterEach(() => {
    if (original === undefined) delete process.env.RENDER_GIT_COMMIT;
    else process.env.RENDER_GIT_COMMIT = original;
  });

  it('reports the deployed commit from Render metadata', async () => {
    const sha = '3d3c42e5aac5ba805825da76410c181273ba90b1';
    process.env.RENDER_GIT_COMMIT = sha;
    const res = await request(createApp()).get('/api/health');
    expect(res.body.commit).toBe(sha);
  });

  it('reports "unknown" when not running on Render', async () => {
    delete process.env.RENDER_GIT_COMMIT;
    const res = await request(createApp()).get('/api/health');
    expect(res.body.commit).toBe('unknown');
  });

  it('returns status ok as JSON', async () => {
    const res = await request(createApp()).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.commit).toBe('string');
  });

  it('does not advertise the framework', async () => {
    const res = await request(createApp()).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('returns 404 for unknown API routes', async () => {
    const res = await request(createApp()).get('/api/nope');
    expect(res.status).toBe(404);
  });
});

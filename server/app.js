import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createExpensesRouter } from './expenses.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, '..', 'client', 'dist');

export function createApp({ staticDir = null } = {}) {
  const app = express();
  app.disable('x-powered-by');

  // Health endpoint: used by deploy verification. `commit` is set by Render
  // (RENDER_GIT_COMMIT) so the deploy workflow can confirm the exact SHA is live.
  app.get('/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      status: 'ok',
      commit: process.env.RENDER_GIT_COMMIT || 'unknown',
    });
  });

  app.use('/api/expenses', createExpensesRouter());

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  return app;
}

export { clientDist };

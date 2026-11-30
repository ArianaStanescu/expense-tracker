import fs from 'node:fs';
import { createApp, clientDist } from './app.js';

const port = Number(process.env.PORT) || 3000;
const staticDir = fs.existsSync(clientDist) ? clientDist : null;

createApp({ staticDir }).listen(port, () => {
  console.log(`expense-tracker listening on port ${port}`);
});

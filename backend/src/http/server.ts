import { httpConfig } from '../config/auth.ts';
import { pool } from '../db/client.ts';
import { createApp } from './app.ts';
import { attachRealtime } from './realtime.ts';

const app = createApp();

// Fails now, at startup, rather than on the first request a user makes.
await pool.query('SELECT 1');

const server = app.listen(httpConfig.port, () => {
  attachRealtime(server);
  console.log(`DispatchGrid API listening on http://localhost:${httpConfig.port}`);
  console.log(`Allowing the web app at ${httpConfig.webOrigin}`);
});

/** Ctrl+C in PowerShell sends SIGINT. Close the pool so PostgreSQL is not left waiting. */
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => {
      void pool.end().then(() => process.exit(0));
    });
  });
}

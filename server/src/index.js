// Lokaler Entwicklungsserver mit SQLite. In Produktion läuft die App als Worker (worker.js).
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
import { openDb } from './db.js';
import { createApp } from './app.js';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || join(here, '../../data');
const webDist = process.env.WEB_DIST || join(here, '../../web/dist');
const port = Number(process.env.PORT) || 8787;

const db = openDb(dataDir);
const app = createApp({ db });

if (existsSync(webDist)) {
  const root = relative(process.cwd(), webDist) || '.';
  app.use('/*', serveStatic({ root }));
  // SPA-Fallback: unbekannte Pfade liefern index.html
  app.get('*', serveStatic({ root, path: 'index.html' }));
} else {
  console.warn(`Kein Frontend-Build unter ${webDist} gefunden. Nur die API läuft.`);
}

serve({ fetch: app.fetch, port, hostname: process.env.HOST || '127.0.0.1' }, (info) => {
  console.log(`Bissen läuft auf http://localhost:${info.port}`);
  if (!process.env.DEEPSEEK_API_KEY) console.warn('Hinweis: DEEPSEEK_API_KEY fehlt, die KI-Eingabe ist deaktiviert.');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    db.close();
    process.exit(0);
  });
}

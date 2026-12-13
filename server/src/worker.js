// Einstieg für Cloudflare Workers. Das Frontend liefert Workers Static Assets aus,
// hier landen nur Anfragen an /api/* (siehe wrangler.jsonc, run_worker_first).
import { createApp } from './app.js';
import { d1Store } from './store.js';
import { ensureSchema } from './schema.js';
import { reminderJob } from './push.js';
import { weeklyJob } from './backup.js';

let app = null;
let ready = null;

export default {
  async fetch(request, env, ctx) {
    if (!app) {
      const db = d1Store(env.DB);
      app = createApp({ db, env });
      ready = ensureSchema(db).catch((err) => {
        app = null; // beim nächsten Request erneut versuchen
        throw err;
      });
    }
    await ready;
    return app.fetch(request, env, ctx);
  },

  // Cron (wrangler.jsonc): stündlich Erinnerungen, montags 3:17 UTC das Backup
  async scheduled(controller, env, ctx) {
    const db = d1Store(env.DB);
    const job = controller.cron === '17 3 * * 1' ? () => weeklyJob(db, env.BACKUPS) : () => reminderJob(db);
    ctx.waitUntil(ensureSchema(db).then(job));
  },
};

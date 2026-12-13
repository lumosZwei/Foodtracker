import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { reminderJob, localTime, validEndpoint, getVapid } from '../src/push.js';

test('Erinnerung nur um 13 Uhr Ortszeit und nur ohne Einträge', async () => {
  const db = openDb(':memory:');
  await db.run("INSERT INTO users (id, username, password_hash) VALUES (1, 'a', 'x'), (2, 'b', 'x')");
  await db.run("INSERT INTO push_subs (endpoint, user_id, tz) VALUES ('https://fcm.googleapis.com/fcm/send/a', 1, 'Europe/Berlin')");
  await db.run("INSERT INTO push_subs (endpoint, user_id, tz) VALUES ('https://fcm.googleapis.com/fcm/send/b', 2, 'Europe/Berlin')");
  await db.run("INSERT INTO push_subs (endpoint, user_id, tz) VALUES ('https://fcm.googleapis.com/fcm/send/gone', 1, 'Europe/Berlin')");
  await db.run("INSERT INTO entries (user_id, date, meal, name) VALUES (2, '2026-12-13', 'lunch', 'Suppe')");

  const calls = [];
  const fetchFn = async (url, opts) => (calls.push({ url, opts }), new Response(null, { status: url.endsWith('gone') ? 410 : 201 }));

  // 12:00 UTC = 13:00 in Berlin (Winterzeit)
  const r = await reminderJob(db, { now: new Date('2026-12-13T12:00:00Z'), fetchFn });
  assert.deepEqual(calls.map((c) => c.url).sort(), ['https://fcm.googleapis.com/fcm/send/a', 'https://fcm.googleapis.com/fcm/send/gone']);
  assert.equal(r.sent, 1);
  assert.equal((await db.all('SELECT * FROM push_subs')).length, 2); // 410 wurde gelöscht

  // VAPID-Signatur lässt sich mit dem öffentlichen Schlüssel prüfen
  const [, token, k] = calls[0].opts.headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
  const vapid = await getVapid(db);
  assert.equal(k, vapid.publicKey);
  const b = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
  const [h, p, sig] = token.split('.');
  const pub = await crypto.subtle.importKey('raw', b(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b(sig), new TextEncoder().encode(`${h}.${p}`)));
  assert.equal(JSON.parse(new TextDecoder().decode(b(p))).aud, 'https://fcm.googleapis.com');

  calls.length = 0;
  await reminderJob(db, { now: new Date('2026-12-13T14:00:00Z'), fetchFn });
  assert.equal(calls.length, 0);
});

test('Ortszeit und erlaubte Push-Dienste', () => {
  assert.deepEqual(localTime(new Date('2026-07-01T22:30:00Z'), 'Europe/Berlin'), { date: '2026-07-02', hour: 0 });
  assert.ok(validEndpoint('https://web.push.apple.com/QGx'));
  assert.ok(!validEndpoint('https://evil.example/fcm.googleapis.com/'));
  assert.ok(!validEndpoint('http://fcm.googleapis.com/x'));
});

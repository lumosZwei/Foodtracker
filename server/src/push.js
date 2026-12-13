// Erinnerungen per Web Push. Bewusst ohne Nutzdaten: dann braucht es keine Verschlüsselung (RFC 8291),
// nur die VAPID-Signatur. Den Text der Benachrichtigung legt der Service Worker fest (web/public/push-sw.js).
import { getSetting } from './schema.js';

export const REMINDER_HOUR = 13; // Ortszeit: "Mittags noch nichts eingetragen?"

// Nur echte Push-Dienste anschreiben, keine beliebigen URLs aus dem Browser
const PUSH_HOST_RE = /^https:\/\/([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//;
export const validEndpoint = (url) => typeof url === 'string' && url.length < 1000 && PUSH_HOST_RE.test(url);

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };

/** VAPID-Schlüsselpaar, beim ersten Bedarf erzeugt und in settings gespeichert */
export async function getVapid(db) {
  let v = await getSetting(db, 'vapid');
  if (!v) {
    const pair = await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);
    v = {
      publicKey: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)),
      privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
    };
    // Zwei gleichzeitige erste Aufrufe: der erste Schlüssel gewinnt, sonst wären schon angelegte Abos ungültig
    await db.run("INSERT INTO settings (key, value) VALUES ('vapid', ?) ON CONFLICT(key) DO NOTHING", JSON.stringify(v));
    v = await getSetting(db, 'vapid');
  }
  return v;
}

export function validTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('de', { timeZone: tz });
    return typeof tz === 'string' && tz.length < 64;
  } catch {
    return false;
  }
}

/** Datum (YYYY-MM-DD) und Stunde in einer Zeitzone */
export function localTime(now, timeZone) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((x) => [x.type, x.value])
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

async function vapidAuth(endpoint, vapid, subject) {
  const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
  const key = await crypto.subtle.importKey('jwk', vapid.privateJwk, ECDSA, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64url(sig)}, k=${vapid.publicKey}`;
}

/** Stündlich per Cron: wer um REMINDER_HOUR Ortszeit heute noch nichts eingetragen hat, bekommt einen Stups. */
export async function reminderJob(db, { now = new Date(), fetchFn = fetch } = {}) {
  const subs = await db.all('SELECT endpoint, user_id, tz FROM push_subs');
  if (!subs.length) return { sent: 0 };
  const vapid = await getVapid(db);
  const subject = (await getSetting(db, 'app_origin')) || 'mailto:bissen@example.invalid';
  let sent = 0;
  for (const s of subs) {
    const { date, hour } = localTime(now, s.tz);
    if (hour !== REMINDER_HOUR) continue;
    if (await db.get('SELECT 1 FROM entries WHERE user_id = ? AND date = ? LIMIT 1', s.user_id, date)) continue;
    try {
      const res = await fetchFn(s.endpoint, {
        method: 'POST',
        headers: { Authorization: await vapidAuth(s.endpoint, vapid, subject), TTL: '7200', Urgency: 'normal', 'Content-Length': '0' },
      });
      if (res.status === 404 || res.status === 410) await db.run('DELETE FROM push_subs WHERE endpoint = ?', s.endpoint); // abgemeldet
      else if (res.ok) sent++;
      else console.error('Push fehlgeschlagen', res.status, await res.text().catch(() => ''));
    } catch (err) {
      console.error('Push fehlgeschlagen', err);
    }
  }
  return { sent };
}

// Läuft auf Node (Pi) und auf Cloudflare Workers: nur Web Crypto, kein node:crypto.
const enc = new TextEncoder();
// PBKDF2-SHA256 mit 100.000 Runden: das Maximum, das Workers erlaubt, und auf dem Pi noch flott
const PBKDF2_ITERATIONS = 100_000;
const KEYLEN = 32;
export const SESSION_DAYS = 180;
export const COOKIE = 'bissen_session';

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
const base64url = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function pbkdf2(password, salt, iterations, length) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, length * 8);
  return new Uint8Array(bits);
}

function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await pbkdf2(password, salt, PBKDF2_ITERATIONS, KEYLEN);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(key)}`;
}

export async function verifyPassword(password, stored) {
  const [kind, n, saltB64, keyB64] = String(stored).split('$');
  if (!saltB64 || !keyB64) return false;
  const expected = unb64(keyB64);
  if (kind === 'pbkdf2') {
    return equalBytes(await pbkdf2(password, unb64(saltB64), Number(n), expected.length), expected);
  }
  if (kind === 'scrypt') {
    // Konten aus älteren Versionen auf dem Pi
    const { scrypt } = await import('node:crypto');
    const key = await new Promise((resolve, reject) =>
      scrypt(password, unb64(saltB64), expected.length, { N: Number(n), r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, k) =>
        err ? reject(err) : resolve(new Uint8Array(k))
      )
    );
    return equalBytes(key, expected);
  }
  return false;
}

async function sha256(s) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function createSession(db, userId) {
  const token = base64url(randomBytes(32));
  await db.run(
    `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`,
    await sha256(token),
    userId,
    `+${SESSION_DAYS} days`
  );
  return token;
}

export async function userForToken(db, token) {
  if (!token) return null;
  return db.get(
    `SELECT u.id, u.username, u.display_name, u.is_admin, u.profile, u.created_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
    await sha256(token)
  );
}

export async function deleteSession(db, token) {
  if (token) await db.run('DELETE FROM sessions WHERE token_hash = ?', await sha256(token));
}

export async function deleteOtherSessions(db, userId, keepToken) {
  await db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', userId, await sha256(keepToken || ''));
}

/** Zähler pro Schlüssel in einem Zeitfenster, in der Datenbank. Gibt den neuen Stand zurück. */
export async function bump(db, key, windowSec) {
  const row = await db.get(
    `INSERT INTO rate_limits (key, first, count) VALUES (?, unixepoch(), 1)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN first < unixepoch() - ?2 THEN 1 ELSE count + 1 END,
       first = CASE WHEN first < unixepoch() - ?2 THEN unixepoch() ELSE first END
     RETURNING count`,
    key,
    windowSec
  );
  return row.count;
}

export async function hits(db, key, windowSec) {
  const row = await db.get('SELECT count FROM rate_limits WHERE key = ? AND first >= unixepoch() - ?', key, windowSec);
  return row?.count ?? 0;
}

export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/i;

export function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Das Passwort braucht mindestens 8 Zeichen.';
  if (pw.length > 200) return 'Das Passwort ist zu lang.';
  return null;
}

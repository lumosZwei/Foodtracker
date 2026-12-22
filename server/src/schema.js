// Gemeinsames Schema und Helfer für node:sqlite (lokal und Tests) und D1 (Cloudflare). Keine Node-Importe hier.


export const TABLES = `
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT,
      password_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      profile TEXT,                       -- JSON: Körperdaten & Ziele
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,              -- YYYY-MM-DD
      meal TEXT NOT NULL,              -- breakfast | lunch | dinner | snack
      name TEXT NOT NULL,
      brand TEXT,
      barcode TEXT,
      amount_g REAL,                   -- verzehrte Menge in g/ml
      kcal REAL NOT NULL DEFAULT 0,    -- absolute Werte für diesen Eintrag
      protein REAL NOT NULL DEFAULT 0,
      carbs REAL NOT NULL DEFAULT 0,
      fat REAL NOT NULL DEFAULT 0,
      kcal_100 REAL,                   -- Werte pro 100 g (falls bekannt)
      protein_100 REAL,
      carbs_100 REAL,
      fat_100 REAL,
      source TEXT NOT NULL DEFAULT 'manual', -- manual | off | ai
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS water (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      ml INTEGER NOT NULL,
      PRIMARY KEY (user_id, date)
    );

    -- Lieblingsmahlzeiten: mehrere Einträge auf einen Tipp
    CREATE TABLE IF NOT EXISTS favorites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      items TEXT NOT NULL,               -- JSON-Liste von Einträgen ohne date/meal
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Freundschaften: eine Zeile je Paar, user_id hat angefragt
    CREATE TABLE IF NOT EXISTS friends (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      accepted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, friend_id)
    );

    -- Push-Abos für Erinnerungen (eines je Gerät)
    CREATE TABLE IF NOT EXISTS push_subs (
      endpoint TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tz TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Zähler für Login-Sperre und KI-Tageslimit (überlebt Neustarts und gilt für alle Worker-Instanzen)
    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT PRIMARY KEY,
      first INTEGER NOT NULL,
      count INTEGER NOT NULL
    );

    -- Cache für Open-Food-Facts-Produkte (für alle Nutzer gemeinsam)
    CREATE TABLE IF NOT EXISTS foods (
      barcode TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Cache für Suchergebnisse von Open Food Facts (schont deren Limit von 10 Suchen pro Minute)
    CREATE TABLE IF NOT EXISTS searches (
      q TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
`;

export const INDEXES = `
    CREATE INDEX IF NOT EXISTS entries_user_date ON entries(user_id, date);
    CREATE TABLE IF NOT EXISTS weights (
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      kg REAL NOT NULL,
      PRIMARY KEY (user_id, date)
    );
    -- Vom entfernten Trainings-Tracker: nur noch für Export, Backup und Restore alter Daten
    CREATE TABLE IF NOT EXISTS workout_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      exercise TEXT NOT NULL COLLATE NOCASE,
      reps INTEGER NOT NULL,
      kg REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS workout_sets_user_date ON workout_sets(user_id, date);
    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      type TEXT NOT NULL,
      minutes INTEGER NOT NULL,
      kcal INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS activities_user_date ON activities(user_id, date);

    -- Apple Health ist vorerst ausgebaut. Die Tabellen bleiben, damit schon übertragene Daten erhalten bleiben.
    CREATE TABLE IF NOT EXISTS health (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      steps INTEGER,
      active_kcal INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, date)
    );
    CREATE TABLE IF NOT EXISTS health_keys (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
`;

/** Zerlegt das Schema in einzelne Anweisungen (für D1, das kein Multi-Statement-exec mit Kommentaren mag). */
function statements(sql) {
  return sql
    .replace(/--[^\n]*/g, '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Legt auf Cloudflare D1 die Tabellen an (idempotent) und räumt abgelaufene Sitzungen auf.
 * D1 erzwingt Fremdschlüssel von sich aus, WAL braucht es dort nicht.
 */
export async function ensureSchema(store) {
  await store.batch([...statements(TABLES), ...statements(INDEXES)].map((sql) => ({ sql })));
  await store.run("DELETE FROM sessions WHERE expires_at < datetime('now')");
}

export async function getSetting(db, key, fallback = null) {
  const row = await db.get('SELECT value FROM settings WHERE key = ?', key);
  return row ? JSON.parse(row.value) : fallback;
}

export async function setSetting(db, key, value) {
  await db.run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value)
  );
}

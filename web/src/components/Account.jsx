import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import Reminder from './Reminder.jsx';

function NameForm({ user, onUser }) {
  const [name, setName] = useState(user.displayName);
  const [msg, setMsg] = useState(null);
  return (
    <>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api.put('/account', { displayName: name });
            onUser(r.user);
            setName(r.user.displayName); // leer gespeichert: wieder der Benutzername
            setMsg('Gespeichert ✓');
          } catch (err) {
            setMsg(err.message);
          }
        }}
      >
        <input value={name} onChange={(e) => { setName(e.target.value); setMsg(null); }} aria-label="Anzeigename" />
        <button className="secondary">{msg === 'Gespeichert ✓' ? '✓' : 'Ändern'}</button>
      </form>
      {msg && msg !== 'Gespeichert ✓' && <p className="error">{msg}</p>}
    </>
  );
}

function PasswordForm() {
  const [f, setF] = useState({ currentPassword: '', newPassword: '', newPassword2: '' });
  const [msg, setMsg] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (f.newPassword !== f.newPassword2) return setMsg({ error: true, text: 'Die neuen Passwörter stimmen nicht überein.' });
        try {
          await api.put('/account/password', { currentPassword: f.currentPassword, newPassword: f.newPassword });
          setF({ currentPassword: '', newPassword: '', newPassword2: '' });
          setMsg({ text: 'Passwort geändert. Andere Geräte wurden abgemeldet.' });
        } catch (err) {
          setMsg({ error: true, text: err.message });
        }
      }}
    >
      <label className="field">
        Aktuelles Passwort
        <input type="password" autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} required />
      </label>
      <div className="grid2">
        <label className="field">
          Neues Passwort
          <input type="password" autoComplete="new-password" minLength={8} value={f.newPassword} onChange={set('newPassword')} required />
        </label>
        <label className="field">
          Wiederholen
          <input type="password" autoComplete="new-password" value={f.newPassword2} onChange={set('newPassword2')} required />
        </label>
      </div>
      {msg && <p className={msg.error ? 'error' : 'success'}>{msg.text}</p>}
      <button className="secondary wide">Passwort ändern</button>
    </form>
  );
}

function DeleteAccount({ onDeleted }) {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [error, setError] = useState(null);
  if (!open) {
    return (
      <button className="danger wide" onClick={() => setOpen(true)}>
        Konto löschen
      </button>
    );
  }
  return (
    <form
      className="danger-zone"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api.del('/account', { password: pw });
          onDeleted();
        } catch (err) {
          setError(err.message);
        }
      }}
    >
      <p>
        <strong>Wirklich löschen?</strong> Alle deine Einträge, Gewichte und Einstellungen werden endgültig entfernt. Exportiere vorher
        deine Daten, wenn du sie behalten willst.
      </p>
      <input type="password" placeholder="Passwort zur Bestätigung" value={pw} onChange={(e) => setPw(e.target.value)} required />
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="secondary" onClick={() => setOpen(false)}>
          Abbrechen
        </button>
        <button className="danger">Endgültig löschen</button>
      </div>
    </form>
  );
}

function AdminPanel({ me }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ username: '', password: '', isAdmin: false });
  const [msg, setMsg] = useState(null);

  const load = () => api.get('/admin/users').then(setData).catch((err) => setMsg({ error: true, text: err.message }));
  useEffect(() => {
    load();
  }, []);

  async function act(fn, okText) {
    try {
      await fn();
      setMsg(okText ? { text: okText } : null);
      load();
    } catch (err) {
      setMsg({ error: true, text: err.message });
    }
  }

  if (!data) return null;
  return (
    <section className="card">
      <h2>Nutzerverwaltung</h2>
      <label className="toggle">
        <input
          type="checkbox"
          checked={data.signupOpen}
          onChange={(e) => act(() => api.put('/admin/settings', { signupOpen: e.target.checked }))}
        />
        <span>Jeder darf sich selbst registrieren</span>
      </label>

      <ul className="list users">
        {data.users.map((u) => (
          <li key={u.id}>
            <div>
              <strong>{u.displayName}</strong> <span className="muted small">@{u.username}</span>
              {u.isAdmin && <span className="badge">Admin</span>}
              <div className="muted small">
                {u.entryCount} Einträge{u.lastEntry ? ` · zuletzt ${new Date(`${u.lastEntry}T12:00`).toLocaleDateString('de-DE')}` : ''}
              </div>
            </div>
            {u.id !== me.id && (
              <details className="user-actions">
                <summary aria-label="Aktionen"><Icon name="more" /></summary>
                <div>
                  <button
                    className="link"
                    onClick={() => {
                      const pw = window.prompt(`Neues Passwort für ${u.username} (mind. 8 Zeichen):`);
                      if (pw) act(() => api.patch(`/admin/users/${u.id}`, { password: pw }), `Passwort für ${u.username} gesetzt.`);
                    }}
                  >
                    Passwort setzen
                  </button>
                  <button className="link" onClick={() => act(() => api.patch(`/admin/users/${u.id}`, { isAdmin: !u.isAdmin }))}>
                    {u.isAdmin ? 'Admin entziehen' : 'Zum Admin machen'}
                  </button>
                  <button
                    className="link danger-text"
                    onClick={() => {
                      if (window.confirm(`${u.username} und alle Daten endgültig löschen?`)) act(() => api.del(`/admin/users/${u.id}`), `${u.username} gelöscht.`);
                    }}
                  >
                    Löschen
                  </button>
                </div>
              </details>
            )}
          </li>
        ))}
      </ul>

      <h3 className="list-title">Neues Konto anlegen</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          act(async () => {
            await api.post('/admin/users', form);
            setForm({ username: '', password: '', isAdmin: false });
          }, `Konto ${form.username} angelegt.`);
        }}
      >
        <div className="grid2">
          <label className="field">
            Benutzername
            <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoCapitalize="none" required />
          </label>
          <label className="field">
            Start-Passwort
            <input type="text" value={form.password} minLength={8} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          </label>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={form.isAdmin} onChange={(e) => setForm({ ...form, isAdmin: e.target.checked })} />
          <span>Admin-Rechte</span>
        </label>
        <button className="secondary wide">Konto anlegen</button>
      </form>
      {msg && <p className={msg.error ? 'error' : 'success'}>{msg.text}</p>}
    </section>
  );
}

export default function Account({ user, onUser, onLogout }) {
  async function logout() {
    await api.post('/auth/logout').catch(() => {});
    onLogout();
  }
  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>Dein Konto</h2>
          <span className="muted small">@{user.username}</span>
        </div>
        <label className="field">Anzeigename</label>
        <NameForm user={user} onUser={onUser} />
        <details>
          <summary>Passwort ändern</summary>
          <PasswordForm />
        </details>
        <Reminder />
        <a className="secondary wide button" href="/api/export">
          Meine Daten exportieren (JSON)
        </a>
        <a className="secondary wide button" href="/api/export.csv">
          Einträge als Tabelle (CSV)
        </a>
        <button className="primary wide" onClick={logout}>
          Abmelden
        </button>
        <DeleteAccount onDeleted={onLogout} />
      </section>
      {user.isAdmin && <AdminPanel me={user} />}
    </>
  );
}

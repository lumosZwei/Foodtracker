import { useState } from 'react';
import { api } from '../api.js';
import { Logo, MascotSays } from './Mascot.jsx';

export default function Login({ session, onLogin }) {
  const setup = session.needsSetup;
  const [mode, setMode] = useState(setup ? 'register' : 'login');
  const [form, setForm] = useState({ username: '', password: '', password2: '', displayName: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const switchTo = (m) => {
    setMode(m);
    setError(null);
  };
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (mode === 'register' && form.password !== form.password2) {
      setError('Die Passwörter stimmen nicht überein.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'register') {
        await api.post('/auth/register', { username: form.username, password: form.password, displayName: form.displayName });
      } else {
        await api.post('/auth/login', { username: form.username, password: form.password });
      }
      onLogin();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const canRegister = setup || session.signupOpen;

  return (
    <main className="auth">
      <Logo size={56} />
      {setup ? (
        <MascotSays mood="happy" size={70}>
          Willkommen! Leg dein Konto an. Als erstes Konto bist du <strong>Admin</strong> und kannst später weitere Konten für Familie
          oder Freunde erstellen.
        </MascotSays>
      ) : (
        <MascotSays mood={mode === 'login' ? 'normal' : 'happy'} size={70} bounce={false}>
          {mode === 'login' ? 'Schön, dich zu sehen! Wer bist du?' : 'Neu hier? Leg dir ein Konto an!'}
        </MascotSays>
      )}

      {!setup && canRegister && (
        <div className="tabs">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => switchTo('login')}>
            Anmelden
          </button>
          <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => switchTo('register')}>
            Registrieren
          </button>
        </div>
      )}

      <form className="card" onSubmit={submit}>
        <label className="field">
          Benutzername
          <input value={form.username} onChange={set('username')} autoComplete="username" autoCapitalize="none" required autoFocus />
        </label>
        {mode === 'register' && (
          <label className="field">
            Anzeigename (optional)
            <input value={form.displayName} onChange={set('displayName')} placeholder="z. B. Lukas" />
          </label>
        )}
        <label className="field">
          Passwort
          <input
            type="password"
            value={form.password}
            onChange={set('password')}
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            minLength={mode === 'register' ? 8 : undefined}
            required
          />
        </label>
        {mode === 'register' && (
          <label className="field">
            Passwort wiederholen
            <input type="password" value={form.password2} onChange={set('password2')} autoComplete="new-password" required />
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <button className="primary wide" disabled={busy}>
          {mode === 'register' ? (setup ? 'Konto anlegen' : 'Registrieren') : 'Anmelden'}
        </button>
        {mode === 'login' && !canRegister && <p className="muted small center">Noch kein Konto? Frag den Admin, er kann dir eins anlegen.</p>}
      </form>
    </main>
  );
}

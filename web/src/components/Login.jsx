import { useState } from 'react';
import { api } from '../api.js';
import { Crest } from './Mascot.jsx';

export default function Login({ onLogin }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    try {
      await api.post('/login', { password });
      onLogin();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <form className="center-screen login" onSubmit={submit}>
      <Crest size={150} />
      <p className="muted">Krümel bewacht deinen Vorrat. Passwort, bitte!</p>
      <input type="password" placeholder="Passwort" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
      {error && <p className="error">{error}</p>}
      <button className="primary">Anmelden</button>
    </form>
  );
}

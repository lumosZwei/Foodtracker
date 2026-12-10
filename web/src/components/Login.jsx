import { useState } from 'react';
import { api } from '../api.js';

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
      <img src="/icon.svg" alt="" width="72" height="72" />
      <h1>Bissen</h1>
      <input type="password" placeholder="Passwort" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
      {error && <p className="error">{error}</p>}
      <button className="primary">Anmelden</button>
    </form>
  );
}

import { useEffect, useState } from 'react';
import { api } from './api.js';
import Today from './components/Today.jsx';
import Progress from './components/Progress.jsx';
import Profile from './components/Profile.jsx';
import Login from './components/Login.jsx';

const TABS = [
  { id: 'today', label: 'Tagebuch', icon: '📒' },
  { id: 'progress', label: 'Verlauf', icon: '📈' },
  { id: 'profile', label: 'Profil', icon: '⚙️' },
];

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [tab, setTab] = useState('today');
  const [error, setError] = useState(null);

  async function load() {
    try {
      const s = await api.get('/session');
      setSession(s);
      if (s.authenticated) setProfile(await api.get('/profile'));
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (error) return <div className="center-screen error">Server nicht erreichbar: {error}</div>;
  if (!session) return <div className="center-screen muted">Lädt…</div>;
  if (!session.authenticated) return <Login onLogin={load} />;
  if (!profile) return <div className="center-screen muted">Lädt…</div>;

  if (!profile.configured) {
    return (
      <main className="app">
        <header className="top">
          <h1>Willkommen bei Bissen</h1>
          <p className="muted">Erzähl kurz etwas über dich, dann berechne ich dein Kalorienziel.</p>
        </header>
        <Profile data={profile} onSaved={setProfile} onboarding />
      </main>
    );
  }

  return (
    <main className="app">
      {tab === 'today' && <Today aiEnabled={session.aiEnabled} />}
      {tab === 'progress' && <Progress targets={profile.targets} />}
      {tab === 'profile' && <Profile data={profile} onSaved={setProfile} />}
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            <span aria-hidden>{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>
    </main>
  );
}

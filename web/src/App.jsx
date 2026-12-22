import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import Today from './components/Today.jsx';
import Progress from './components/Progress.jsx';
import Gym from './components/Gym.jsx';
import Profile from './components/Profile.jsx';
import Account from './components/Account.jsx';
import Login from './components/Login.jsx';
import Icon from './components/Icon.jsx';
import { MascotSays } from './components/Mascot.jsx';

const TABS = [
  { id: 'today', label: 'Tagebuch', icon: 'diary' },
  { id: 'progress', label: 'Verlauf', icon: 'chart' },
  { id: 'profile', label: 'Profil', icon: 'user' },
];

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [tab, setTab] = useState('today');
  const [sub, setSub] = useState('progress'); // im Verlauf-Tab: Verlauf oder Training
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const s = await api.get('/session');
      setSession(s);
      setProfile(s.profile);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener('bissen:unauthorized', load);
    return () => window.removeEventListener('bissen:unauthorized', load);
  }, [load]);

  // Offene ⋯-Menüs schließen, wenn man daneben tippt
  useEffect(() => {
    const close = (e) => document.querySelectorAll('.user-actions[open]').forEach((d) => d.contains(e.target) || (d.open = false));
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  // Neues Gewicht ändert auf dem Server auch Profil und Tagesziel
  const refreshProfile = () => api.get('/profile').then(setProfile, () => {});

  const goTo = (id) => {
    setTab(id);
    window.scrollTo(0, 0);
  };

  const loggedOut = () => {
    setTab('today');
    load();
  };

  if (error)
    return (
      <div className="center-screen">
        <MascotSays mood="sleepy" bounce={false}>{error}</MascotSays>
        <button className="primary" onClick={load}>
          Noch mal versuchen
        </button>
      </div>
    );
  if (!session) return <div className="center-screen muted">Krümel wacht auf…</div>;
  if (!session.user) return <Login session={session} onLogin={load} />;
  if (!profile) return <div className="center-screen muted">Lädt…</div>;

  const user = session.user;

  if (!profile.configured) {
    return (
      <main className="app">
        <header className="top onboarding">
          <h1>Hallo {user.displayName}!</h1>
          <MascotSays mood="happy" size={110}>
            Ich bin <strong>Krümel</strong>! Ich helfe dir, den Überblick über dein Essen zu behalten. Erzähl mir kurz etwas über dich,
            dann rechne ich dein Tagesziel aus.
          </MascotSays>
        </header>
        <Profile data={profile} onSaved={setProfile} onboarding />
      </main>
    );
  }

  return (
    <main className="app" key={user.id}>
      {tab === 'today' && <Today aiEnabled={session.aiEnabled} />}
      {tab === 'progress' && (
        <>
          <div className="tabs sub-tabs">
            <button className={sub === 'progress' ? 'active' : ''} onClick={() => setSub('progress')}>
              Verlauf
            </button>
            <button className={sub === 'gym' ? 'active' : ''} onClick={() => setSub('gym')}>
              Training
            </button>
          </div>
          {sub === 'gym' ? <Gym /> : <Progress targets={profile.targets} onWeight={refreshProfile} />}
        </>
      )}
      {tab === 'profile' && (
        <>
          <Profile data={profile} onSaved={setProfile} />
          <Account user={user} onUser={(u) => setSession({ ...session, user: u })} onLogout={loggedOut} />
        </>
      )}
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => goTo(t.id)}>
            <Icon name={t.icon} />
            {t.label}
          </button>
        ))}
      </nav>
    </main>
  );
}

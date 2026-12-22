import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { isoDate } from '../util.js';

/** Freunde und Wochen-Challenge: wer trägt ein, wer schafft Eiweiß- und Kalorienziel? */
export default function Friends() {
  const [data, setData] = useState(null);
  const [board, setBoard] = useState([]);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);

  async function load() {
    try {
      const [f, lb] = await Promise.all([api.get('/friends'), api.get(`/friends/leaderboard?today=${isoDate()}`)]);
      setData(f);
      setBoard(lb.board);
    } catch (err) {
      setError(err.message);
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function act(fn) {
    setError(null);
    setMsg(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function add(e) {
    e.preventDefault();
    act(async () => {
      const r = await api.post('/friends', { username: name });
      setMsg(r.accepted ? `Ihr seid jetzt Freunde mit ${r.friend.displayName}!` : `Anfrage an ${r.friend.displayName} geschickt.`);
      setName('');
    });
  }

  if (!data) return error ? <p className="error">{error}</p> : null;

  return (
    <section className="card">
      <div className="card-head">
        <h2>Wochen-Challenge</h2>
        <span className="muted small">letzte 7 Tage</span>
      </div>
      <p className="muted small">Je ein Punkt pro Tag mit Eintrag, mit Eiweißziel und im Kalorienziel. Freunde sehen nur diese Zahlen, nie dein Essen.</p>
      <ol className="list compact leaderboard">
        {board.map((b, i) => (
          <li key={b.id} className={b.me ? 'me' : ''}>
            <span>
              <span className="rank">{i + 1}</span> {b.me ? 'Du' : b.displayName}
            </span>
            <span className="points small">
              <span aria-label={`${b.logged} Tage eingetragen`}>
                <Icon name="nut" /> {b.logged}
              </span>
              <span aria-label={`${b.protein} Tage Eiweißziel`}>
                <Icon name="dumbbell" /> {b.protein}
              </span>
              <span aria-label={`${b.onTarget} Tage im Kalorienziel`}>
                <Icon name="target" /> {b.onTarget}
              </span>
              <strong aria-label={`${b.points} Punkte`}>{b.points}</strong>
            </span>
          </li>
        ))}
      </ol>
      {board.length < 2 && <p className="muted small">Füg Freunde hinzu, dann tretet ihr gegeneinander an.</p>}

      {data.incoming.length > 0 && <h4 className="list-title">Anfragen an dich</h4>}
      <ul className="list compact">
        {data.incoming.map((f) => (
          <li key={f.id}>
            <span>{f.displayName}</span>
            <span>
              <button className="link small" onClick={() => act(() => api.post(`/friends/${f.id}/accept`))}>
                Annehmen
              </button>
              <button className="link small" onClick={() => act(() => api.del(`/friends/${f.id}`))}>
                Ablehnen
              </button>
            </span>
          </li>
        ))}
        {data.outgoing.map((f) => (
          <li key={f.id}>
            <span>{f.displayName}</span>
            <span className="muted small">
              wartet…
              <button className="link small" onClick={() => act(() => api.del(`/friends/${f.id}`))} aria-label="Anfrage zurückziehen">
                <Icon name="close" />
              </button>
            </span>
          </li>
        ))}
        {data.friends.map((f) => (
          <li key={f.id}>
            <span>
              {f.displayName} <span className="muted small">@{f.username}</span>
            </span>
            <button
              className="link small"
              onClick={() => window.confirm(`${f.displayName} als Freund entfernen?`) && act(() => api.del(`/friends/${f.id}`))}
              aria-label="Freund entfernen"
            >
              <Icon name="close" />
            </button>
          </li>
        ))}
      </ul>

      <form className="row" onSubmit={add}>
        <input placeholder="Benutzername" value={name} onChange={(e) => setName(e.target.value)} autoCapitalize="none" required />
        <button className="primary">Hinzufügen</button>
      </form>
      {msg && <p className="muted small">{msg}</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

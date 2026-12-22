import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { addDays, fmt, formatDay, isoDate } from '../util.js';
import { ACTIVITIES, CARB_PLANS, EXERCISES, activityOf } from '../gym.js';
import { MascotSays } from './Mascot.jsx';
import { LineChart } from './Progress.jsx';
import ProteinSnacks from './ProteinSnacks.jsx';

const toNum = (v) => Number(String(v).replace(',', '.'));

// shortcut: der Plan liegt nur im Browser (localStorage), bei Bedarf in die Datenbank verschieben
const planKey = (date) => `carbplan:${date}`;
function readPlan(date) {
  try {
    return localStorage.getItem(planKey(date));
  } catch {
    return null;
  }
}

// Morgen Training? Empfehlung, wie viele Kohlenhydrate heute. Ändert die Tagesziele nicht.
function CarbPlan({ date }) {
  const [plan, setPlan] = useState(() => readPlan(date));
  const [info, setInfo] = useState(null);

  useEffect(() => setPlan(readPlan(date)), [date]);
  useEffect(() => {
    if (!plan) return;
    Promise.all([api.get('/profile'), api.get(`/day/${date}`)]).then(
      ([p, d]) => setInfo({ kg: p.profile.weightKg, carbs: d.totals.carbs }),
      () => setInfo(null)
    );
  }, [plan, date]);

  function choose(id) {
    setPlan(id);
    try {
      id ? localStorage.setItem(planKey(date), id) : localStorage.removeItem(planKey(date));
    } catch {
      // ohne Speicher gilt die Wahl nur bis zum Neuladen
    }
  }

  const cur = CARB_PLANS.find((c) => c.id === plan);
  const title = date === isoDate() ? 'Morgen Training?' : 'Am Tag danach Training?';
  const rec = cur && info?.kg ? Math.round(cur.gkg * info.kg) : null;
  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        <button className={`switch ${plan ? 'on' : ''}`} role="switch" aria-checked={!!plan} aria-label={title} onClick={() => choose(plan ? null : CARB_PLANS[0].id)}>
          <span />
        </button>
      </div>
      {!cur ? (
        <p className="muted small">Schalt es ein, dann sag ich dir, wie viele Kohlenhydrate du an diesem Tag essen solltest, damit deine Speicher voll sind.</p>
      ) : (
        <>
          <div className="chips">
            {CARB_PLANS.map((c) => (
              <button key={c.id} className={c.id === plan ? 'active' : ''} aria-pressed={c.id === plan} onClick={() => choose(c.id)}>
                {c.label}
              </button>
            ))}
          </div>
          {rec && (
            <>
              <p className="carb-rec">
                <strong>{fmt(rec)} g</strong> <span className="muted">Kohlenhydrate</span>
              </p>
              <div className="carb-bar">
                <div style={{ width: `${Math.min(100, (info.carbs / rec) * 100)}%` }} />
              </div>
              <div className="carb-legend small">
                <span>{fmt(info.carbs)} g gegessen</span>
                <strong>{info.carbs >= rec ? 'Geschafft!' : `noch ${fmt(rec - info.carbs)} g`}</strong>
              </div>
            </>
          )}
          <p className="muted small">
            {cur.gkg} g pro kg Körpergewicht. {cur.why}
          </p>
          <p className="carb-ideas small">{cur.ideas}</p>
        </>
      )}
    </section>
  );
}

export default function Gym() {
  const [date, setDate] = useState(isoDate());
  const [day, setDay] = useState(null);
  const [used, setUsed] = useState([]);
  const [set, setSet] = useState({ exercise: '', reps: '10', kg: '' });
  const [act, setAct] = useState({ type: 'strength', minutes: '60' });
  const [chosen, setChosen] = useState('');
  const [history, setHistory] = useState([]);
  const [say, setSay] = useState(null);
  const [snacks, setSnacks] = useState(false);
  const [error, setError] = useState(null);

  const latest = useRef(date);
  latest.current = date;
  const busy = useRef(false); // Doppeltipp soll nicht doppelt speichern

  const load = useCallback(async () => {
    try {
      const [d, u] = await Promise.all([api.get(`/gym/day/${date}`), api.get('/gym/exercises')]);
      if (latest.current !== date) return; // inzwischen weitergeblättert
      setDay(d);
      setUsed(u);
      setChosen((c) => c || u[0]?.exercise || '');
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, [date]);

  useEffect(() => {
    setSay(null);
    load();
  }, [load]);

  useEffect(() => {
    if (!chosen) return;
    let stale = false;
    api.get(`/gym/exercise?name=${encodeURIComponent(chosen)}`).then((h) => stale || setHistory(h), (err) => setError(err.message));
    return () => {
      stale = true;
    };
  }, [chosen, day]);

  // Übung gewählt: letzten Satz als Vorschlag übernehmen
  function pickExercise(name) {
    const last = used.find((u) => u.exercise.toLowerCase() === name.toLowerCase());
    setSet(last ? { exercise: name, reps: String(last.reps), kg: last.kg ? String(last.kg) : '' } : { ...set, exercise: name });
  }

  async function addSet(e) {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true;
    try {
      const row = await api.post('/gym/sets', { date, exercise: set.exercise, reps: toNum(set.reps), kg: toNum(set.kg || 0) });
      setSay(
        row.record
          ? { mood: 'proud', text: `Neuer Rekord bei ${row.exercise}: ${fmt(row.kg, 1)} kg!` }
          : { mood: 'happy', text: `Satz gespeichert: ${row.reps} × ${fmt(row.kg, 1)} kg. Weiter so!` }
      );
      setChosen(row.exercise);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      busy.current = false;
    }
  }

  async function addActivity(e) {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true;
    try {
      const row = await api.post('/gym/activities', { date, type: act.type, minutes: toNum(act.minutes) });
      setSay({ mood: 'wow', text: `${activityOf(row.type).label}: rund ${fmt(row.kcal)} kcal verbrannt. Die kommen heute oben auf dein Ziel drauf.` });
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      busy.current = false;
    }
  }

  async function remove(path) {
    await api.del(path).catch((err) => setError(err.message));
    load();
  }

  const groups = [];
  for (const s of day?.sets ?? []) {
    const g = groups.find((x) => x.exercise.toLowerCase() === s.exercise.toLowerCase());
    g ? g.sets.push(s) : groups.push({ exercise: s.exercise, sets: [s] });
  }
  const trained = !!(day?.sets.length || day?.activities.length);
  const names = [...new Set([...used.map((u) => u.exercise), ...EXERCISES])];
  const best = history.reduce((b, h) => (h.e1rm > (b?.e1rm ?? 0) ? h : b), null);

  const msg =
    say ??
    (trained
      ? { mood: 'happy', text: 'Trainingstag! Denk nach dem Sport an Eiweiß, damit deine Muskeln wachsen.' }
      : { mood: 'normal', text: 'Heute schon bewegt? Trag Sätze oder eine Einheit ein, ich rechne die Kalorien aus.' });

  return (
    <>
      <header className="top brandbar">
        <h1>Training</h1>
        <div className="daynav">
          <button className="icon" onClick={() => setDate(addDays(date, -1))} aria-label="Vorheriger Tag">
            <Icon name="left" />
          </button>
          <button className="day-title" onClick={() => setDate(isoDate())}>
            {formatDay(date)}
          </button>
          <button className="icon" onClick={() => setDate(addDays(date, 1))} aria-label="Nächster Tag">
            <Icon name="right" />
          </button>
        </div>
      </header>

      {error && <p className="error">{error}</p>}

      <MascotSays key={msg.text} mood={msg.mood}>
        {msg.text}
        {trained && (
          <button className="link bubble-extra" onClick={() => setSnacks(true)}>
            Protein-Snacks aus dem Supermarkt
          </button>
        )}
      </MascotSays>

      <CarbPlan date={date} />

      <section className="card">
        <div className="card-head">
          <h2>Übungen</h2>
          <span className="muted">{day?.sets.length ?? 0} {day?.sets.length === 1 ? 'Satz' : 'Sätze'}</span>
        </div>
        {groups.length === 0 && <p className="meal-empty">Noch keine Sätze. Übung wählen, Wiederholungen und Gewicht eintragen.</p>}
        {groups.map((g) => (
          <div key={g.exercise} className="gym-group">
            <button className="gym-exercise" onClick={() => pickExercise(g.exercise)} title="Noch einen Satz">
              {g.exercise}
            </button>
            <ul className="list compact">
              {g.sets.map((s, i) => (
                <li key={s.id}>
                  <span className="muted">Satz {i + 1}</span>
                  <span>
                    {s.reps} × {fmt(s.kg, 1)} kg
                    <button className="link small" onClick={() => remove(`/gym/sets/${s.id}`)} aria-label="Satz löschen">
                      <Icon name="close" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <form onSubmit={addSet}>
          <label className="field">
            Übung
            <input list="gym-exercises" value={set.exercise} onChange={(e) => pickExercise(e.target.value)} placeholder="z. B. Bankdrücken" required />
          </label>
          <datalist id="gym-exercises">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <div className="row">
            <input type="number" inputMode="numeric" min="1" max="1000" aria-label="Wiederholungen" placeholder="Wdh." value={set.reps} onChange={(e) => setSet({ ...set, reps: e.target.value })} required />
            <input type="text" inputMode="decimal" aria-label="Gewicht in kg" placeholder="kg" value={set.kg} onChange={(e) => setSet({ ...set, kg: e.target.value })} />
            <button className="primary">+ Satz</button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Verbrannt</h2>
          <span className="muted">{fmt(day?.burned ?? 0)} kcal</span>
        </div>
        <ul className="list compact">
          {day?.activities.map((a) => (
            <li key={a.id}>
              <span>
                {activityOf(a.type).label} · {a.minutes} min
              </span>
              <span>
                {fmt(a.kcal)} kcal
                <button className="link small" onClick={() => remove(`/gym/activities/${a.id}`)} aria-label="Einheit löschen">
                  <Icon name="close" />
                </button>
              </span>
            </li>
          ))}
        </ul>
        <form className="row activity-row" onSubmit={addActivity}>
          <select aria-label="Aktivität" value={act.type} onChange={(e) => setAct({ ...act, type: e.target.value })}>
            {ACTIVITIES.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
          <input type="number" inputMode="numeric" min="1" max="600" aria-label="Minuten" placeholder="min" value={act.minutes} onChange={(e) => setAct({ ...act, minutes: e.target.value })} required />
          <button className="primary">+ Einheit</button>
        </form>
        <p className="muted small">Grob geschätzt aus Dauer und deinem Gewicht. Die kcal kommen im Tagebuch auf dein Tagesziel drauf.</p>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Fortschritt</h2>
          {best && <span className="muted">Bestes 1RM ≈ {fmt(best.e1rm, 1)} kg</span>}
        </div>
        {used.length === 0 ? (
          <p className="meal-empty">Sobald du Sätze einträgst, siehst du hier, wie du stärker wirst.</p>
        ) : (
          <>
            <select aria-label="Übung für den Verlauf" value={chosen} onChange={(e) => setChosen(e.target.value)}>
              {used.map((u) => (
                <option key={u.exercise}>{u.exercise}</option>
              ))}
            </select>
            <LineChart
              points={history.map((h) => ({ date: h.date, kg: h.kg }))}
              label={`Schwerster Satz: ${chosen}`}
              emptyText="Trainier die Übung an zwei Tagen, dann male ich dir hier deine Kraftkurve."
            />
            <ul className="list compact">
              {[...history].reverse().slice(0, 6).map((h) => (
                <li key={h.date}>
                  <span>{new Date(`${h.date}T12:00`).toLocaleDateString('de-DE')}</span>
                  <span className="muted">
                    {h.sets} {h.sets === 1 ? 'Satz' : 'Sätze'} · max {fmt(h.kg, 1)} kg · {fmt(h.volume)} kg Volumen
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <button className="secondary wide" onClick={() => setSnacks(true)}>
        Protein-Snacks aus dem Supermarkt
      </button>

      {snacks && <ProteinSnacks date={date} onClose={() => setSnacks(false)} />}
    </>
  );
}

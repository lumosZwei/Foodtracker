import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { addDays, fmt, isoDate } from '../util.js';
import { MascotSays } from './Mascot.jsx';
import { weeklyReview } from '../review.js';
import Friends from './Friends.jsx';

export function LineChart({ points, height = 160, label = 'Gewichtsverlauf', emptyText = 'Trag mindestens zwei Gewichte ein, dann male ich dir hier eine Kurve.' }) {
  if (points.length < 2)
    return (
      <MascotSays mood="normal" size={60} bounce={false}>
        {emptyText}
      </MascotSays>
    );
  const w = 320;
  const pad = 24;
  const ys = points.map((p) => p.kg);
  const min = Math.floor(Math.min(...ys) - 1);
  const max = Math.ceil(Math.max(...ys) + 1);
  const t0 = new Date(points[0].date).getTime();
  const t1 = new Date(points.at(-1).date).getTime() || t0 + 1;
  const x = (d) => pad + ((new Date(d).getTime() - t0) / (t1 - t0 || 1)) * (w - pad * 2);
  const y = (v) => height - pad - ((v - min) / (max - min)) * (height - pad * 2);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.kg).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="chart" role="img" aria-label={label}>
      <text x={4} y={y(max) + 4} className="axis">{max}</text>
      <text x={4} y={y(min) + 4} className="axis">{min}</text>
      <line x1={pad} x2={w - pad} y1={y(max)} y2={y(max)} className="grid" />
      <line x1={pad} x2={w - pad} y1={y(min)} y2={y(min)} className="grid" />
      <path d={path} className="line" fill="none" />
      {points.map((p) => (
        <circle key={p.date} cx={x(p.date)} cy={y(p.kg)} r={3.5} className="dot" />
      ))}
    </svg>
  );
}

function KcalBars({ days, target }) {
  const max = Math.max(target * 1.3, ...days.map((d) => d.kcal));
  const over = (d) => d.kcal > target + (d.burned || 0); // Bewegung erhöht das Ziel, wie im Tagebuch
  return (
    <div className="kcal-bars">
      {days.map((d) => (
        <div key={d.date} className="kcal-bar-col" title={`${d.date}: ${fmt(d.kcal)} kcal`}>
          {d.kcal > 0 && <span className="kcal-num muted">{fmt(d.kcal)}</span>}
          <div className={`kcal-bar ${over(d) ? 'over' : ''} ${d.kcal ? '' : 'empty'}`} style={{ height: `${(d.kcal / max) * 120}px` }} />
          <span className="small muted">{new Date(`${d.date}T12:00`).toLocaleDateString('de-DE', { weekday: 'narrow' })}</span>
        </div>
      ))}
      <div className="kcal-target" style={{ bottom: `${22 + (target / max) * 120}px` }} title={`Ziel: ${fmt(target)} kcal`} />
    </div>
  );
}

export default function Progress({ targets, onWeight }) {
  const [weights, setWeights] = useState([]);
  const [history, setHistory] = useState([]);
  const [kg, setKg] = useState('');
  const [date, setDate] = useState(isoDate());
  const [error, setError] = useState(null);

  async function load() {
    try {
      const [w, h] = await Promise.all([api.get('/weights'), api.get('/history?days=14')]);
      setWeights(w);
      setHistory(h);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function addWeight(e) {
    e.preventDefault();
    try {
      await api.post('/weights', { date, kg: Number(String(kg).replace(',', '.')) });
      setKg('');
      setError(null);
      load();
      onWeight();
    } catch (err) {
      setError(err.message);
    }
  }

  // letzte 7 Tage, auch Tage ohne Einträge
  const byDate = Object.fromEntries(history.map((h) => [h.date, h]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(isoDate(), i - 6);
    return byDate[d] ?? { date: d, kcal: 0 };
  });
  const logged = week.filter((d) => d.kcal > 0);
  const avg = logged.length ? logged.reduce((s, d) => s + d.kcal, 0) / logged.length : 0;

  const first = weights[0];
  const last = weights.at(-1);

  return (
    <>
      <header className="top">
        <h1>Verlauf</h1>
      </header>
      {error && <p className="error">{error}</p>}

      {(() => {
        const r = weeklyReview(history, targets, isoDate());
        return (
          <section className="card">
            <h2>Krümels Wochenrückblick</h2>
            <MascotSays mood={r.mood} size={72}>
              {r.lines.map((l) => (
                <span key={l} className="review-line">
                  {l}
                </span>
              ))}
            </MascotSays>
          </section>
        );
      })()}

      <section className="card">
        <div className="card-head">
          <h2>Kalorien (7 Tage)</h2>
          <span className="muted">Ø {fmt(avg)} kcal</span>
        </div>
        <KcalBars days={week} target={targets.kcal} />
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Gewicht</h2>
          {first && last && (
            <span className="muted">
              {fmt(last.kg, 1)} kg ({last.kg - first.kg > 0 ? '+' : ''}
              {fmt(last.kg - first.kg, 1)})
            </span>
          )}
        </div>
        <LineChart points={weights.slice(-60)} />
        <form className="row weight-row" onSubmit={addWeight}>
          <input type="date" aria-label="Datum" value={date} max={isoDate()} onChange={(e) => setDate(e.target.value)} />
          <input type="text" inputMode="decimal" placeholder="kg" aria-label="Gewicht in kg" value={kg} onChange={(e) => setKg(e.target.value)} required />
          <button className="primary">Speichern</button>
        </form>
        <ul className="list compact">
          {[...weights].reverse().slice(0, 5).map((w) => (
            <li key={w.date}>
              <span>{new Date(`${w.date}T12:00`).toLocaleDateString('de-DE')}</span>
              <span>
                {fmt(w.kg, 1)} kg
                <button
                  className="link small"
                  onClick={() => api.del(`/weights/${w.date}`).then(() => { load(); onWeight(); }, (err) => setError(err.message))}
                  aria-label="Löschen"
                >
                  <Icon name="close" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <Friends />
    </>
  );
}

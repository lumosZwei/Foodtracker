import { useState } from 'react';
import { api } from '../api.js';
import { fmt } from '../util.js';

const ACTIVITY = [
  ['sedentary', 'Kaum Bewegung (Bürojob)'],
  ['light', 'Leicht aktiv (1–3x Sport/Woche)'],
  ['moderate', 'Aktiv (3–5x Sport/Woche)'],
  ['active', 'Sehr aktiv (6–7x Sport/Woche)'],
  ['very_active', 'Extrem aktiv (körperliche Arbeit + Sport)'],
];

const GOALS = [
  ['lose_fast', 'Schnell abnehmen (−750 kcal)'],
  ['lose', 'Abnehmen (−500 kcal)'],
  ['maintain', 'Gewicht halten'],
  ['gain', 'Zunehmen / Muskelaufbau (+300 kcal)'],
];

export default function Profile({ data, onSaved, onboarding = false }) {
  const [p, setP] = useState({ ...data.profile, kcalOverride: data.profile.kcalOverride ?? '' });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => {
    setSaved(false);
    setP({ ...p, [k]: e.target.value });
  };
  const setMacro = (k) => (e) => {
    setSaved(false);
    setP({ ...p, macros: { ...p.macros, [k]: Number(e.target.value) || 0 } });
  };
  const macroSum = p.macros.protein + p.macros.carbs + p.macros.fat;

  async function save(e) {
    e.preventDefault();
    try {
      // Gewicht nur schicken, wenn es hier geändert wurde: Verlauf oder Apple Health können ein neueres haben
      const weightKg = Number(p.weightKg) === data.profile.weightKg && !onboarding ? undefined : p.weightKg;
      const r = await api.put('/profile', { ...p, weightKg, kcalOverride: Number(p.kcalOverride) || null });
      onSaved(r);
      setP({ ...r.profile, kcalOverride: r.profile.kcalOverride ?? '' });
      setSaved(true);
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }

  const t = data.targets;

  return (
    <>
      {!onboarding && (
        <header className="top">
          <h1>Profil & Ziele</h1>
        </header>
      )}
      <form className="card profile" onSubmit={save}>
        <div className="grid2">
          <label className="field">
            Geschlecht
            <select value={p.sex} onChange={set('sex')}>
              <option value="male">männlich</option>
              <option value="female">weiblich</option>
            </select>
          </label>
          <label className="field">
            Alter
            <input type="number" inputMode="numeric" min="10" max="120" required value={p.age} onChange={set('age')} />
          </label>
          <label className="field">
            Größe (cm)
            <input type="number" inputMode="numeric" min="100" max="250" required value={p.heightCm} onChange={set('heightCm')} />
          </label>
          <label className="field">
            Gewicht (kg)
            <input type="number" inputMode="decimal" step="0.1" min="20" max="400" required value={p.weightKg} onChange={set('weightKg')} />
          </label>
        </div>
        <label className="field">
          Aktivität
          <select value={p.activity} onChange={set('activity')}>
            {ACTIVITY.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Ziel
          <select value={p.goal} onChange={set('goal')}>
            {GOALS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>

        <details>
          <summary>Erweitert: eigenes Kalorienziel und Makros</summary>
          <label className="field">
            Eigenes Kalorienziel (leer = automatisch)
            <input type="number" inputMode="numeric" value={p.kcalOverride} onChange={set('kcalOverride')} />
          </label>
          <div className="grid3">
            <label className="field">
              Eiweiß %
              <input type="number" value={p.macros.protein} onChange={setMacro('protein')} />
            </label>
            <label className="field">
              Kohlenh. %
              <input type="number" value={p.macros.carbs} onChange={setMacro('carbs')} />
            </label>
            <label className="field">
              Fett %
              <input type="number" value={p.macros.fat} onChange={setMacro('fat')} />
            </label>
          </div>
          {macroSum !== 100 && <p className="error small">Summe: {macroSum} % (muss 100 % sein)</p>}
        </details>

        {error && <p className="error">{error}</p>}
        <button className="primary wide" disabled={macroSum !== 100}>
          {onboarding ? 'Los geht’s' : saved ? 'Gespeichert ✓' : 'Speichern'}
        </button>
      </form>

      {!onboarding && (
        <section className="card">
          <h2>Deine Werte</h2>
          <ul className="list compact">
            <li>
              <span>Grundumsatz</span>
              <span>{fmt(t.bmr)} kcal</span>
            </li>
            <li>
              <span>Gesamtumsatz</span>
              <span>{fmt(t.tdee)} kcal</span>
            </li>
            <li>
              <span>Tagesziel</span>
              <strong>{fmt(t.kcal)} kcal</strong>
            </li>
            <li>
              <span>Eiweiß / Kohlenh. / Fett</span>
              <span>
                {t.protein} / {t.carbs} / {t.fat} g
              </span>
            </li>
          </ul>
        </section>
      )}
    </>
  );
}

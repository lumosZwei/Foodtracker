import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { MEALS, addDays, fmt, formatDay, isoDate, mealForNow } from '../util.js';
import AddFood from './AddFood.jsx';
import EditEntry from './EditEntry.jsx';
import ProteinSnacks from './ProteinSnacks.jsx';
import Ring from './Ring.jsx';
import { Logo, MascotSays } from './Mascot.jsx';
import { mascotMessage } from '../tips.js';
import { speechSupported } from '../useSpeech.js';

function MacroBar({ label, value, target, className }) {
  const pct = target ? Math.min(100, (value / target) * 100) : 0;
  return (
    <div className="macro">
      <div className="macro-head">
        <span>{label}</span>
        <span className="muted">
          {fmt(value)} / {fmt(target)} g
        </span>
      </div>
      <div className="bar">
        <div className={`bar-fill ${className}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function Today({ aiEnabled }) {
  const [date, setDate] = useState(isoDate());
  const [day, setDay] = useState(null);
  const [adding, setAdding] = useState(null); // { meal, mode }
  const [editing, setEditing] = useState(null);
  const [snacks, setSnacks] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setDay(await api.get(`/day/${date}`));
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  // verbrannte Trainingskalorien kommen auf das Tagesziel drauf
  const t = day?.targets && { ...day.targets, kcal: day.targets.kcal + (day.burned || 0) };
  const totals = day?.totals ?? { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const remaining = t ? t.kcal - totals.kcal : 0;

  return (
    <>
      <header className="top brandbar">
        <Logo size={34} wordmark={false} />
        <div className="daynav">
          <button className="icon" onClick={() => setDate(addDays(date, -1))} aria-label="Vorheriger Tag">
            ‹
          </button>
          <button className="day-title" onClick={() => setDate(isoDate())}>
            {formatDay(date)}
          </button>
          <button className="icon" onClick={() => setDate(addDays(date, 1))} aria-label="Nächster Tag">
            ›
          </button>
        </div>
        <span className={`streak ${day?.streak ? '' : 'zero'}`} title="Tage in Folge eingetragen">
          🌰 {day?.streak ?? 0}
        </span>
      </header>

      {error && <p className="error">{error}</p>}

      {t && (
        <section className="card summary">
          <Ring value={totals.kcal} target={t.kcal}>
            <strong className={remaining < 0 ? 'over' : ''}>{fmt(Math.abs(remaining))}</strong>
            <span className="muted">{remaining < 0 ? 'kcal zu viel' : 'kcal übrig'}</span>
          </Ring>
          <div className="summary-side">
            <div className="kcal-line">
              <span className="muted">Gegessen</span>
              <strong>{fmt(totals.kcal)}</strong>
            </div>
            <div className="kcal-line">
              <span className="muted">Ziel</span>
              <strong>{fmt(t.kcal)}</strong>
            </div>
            {day.burned > 0 && (
              <div className="kcal-line small">
                <span className="muted">davon Training</span>
                <span>🔥 +{fmt(day.burned)}</span>
              </div>
            )}
            <MacroBar label="Eiweiß" value={totals.protein} target={t.protein} className="protein" />
            <MacroBar label="Kohlenhydrate" value={totals.carbs} target={t.carbs} className="carbs" />
            <MacroBar label="Fett" value={totals.fat} target={t.fat} className="fat" />
          </div>
        </section>
      )}

      {day && t && (() => {
        const msg = mascotMessage({ totals, targets: t, entries: day.entries, isToday: date === isoDate(), trained: day.trained });
        return (
          <MascotSays key={msg.mood + msg.text} mood={msg.mood}>
            {msg.text}
            {day.streak >= 2 && date === isoDate() && (
              <span className="bubble-extra">🌰 {day.streak} Tage in Folge! Mein Vorrat wächst.</span>
            )}
            {totals.protein < t.protein * 0.9 && (day.trained || totals.kcal > t.kcal * 0.3) && (
              <button className="link bubble-extra" onClick={() => setSnacks(true)}>
                💪 Protein-Snack-Ideen aus dem Supermarkt
              </button>
            )}
          </MascotSays>
        );
      })()}

      <div className="ai-quick-row">
        <button className="ai-quick" onClick={() => setAdding({ meal: mealForNow(), mode: 'ai' })}>
          ✨ Was hast du gegessen? Einfach beschreiben…
        </button>
        {speechSupported && (
          <button className="mic big" onClick={() => setAdding({ meal: mealForNow(), mode: 'voice' })} aria-label="Mahlzeit einsprechen">
            🎤
          </button>
        )}
      </div>

      {MEALS.map((m) => {
        const entries = day?.entries.filter((e) => e.meal === m.id) ?? [];
        const kcal = entries.reduce((s, e) => s + e.kcal, 0);
        return (
          <section key={m.id} className="card meal">
            <div className="meal-head">
              <h2>
                <span aria-hidden>{m.icon}</span> {m.label}
              </h2>
              <span className="muted">{fmt(kcal)} kcal</span>
              <button className="add" onClick={() => setAdding({ meal: m.id, mode: 'search' })} aria-label={`${m.label} hinzufügen`}>
                +
              </button>
            </div>
            {entries.length === 0 && <p className="meal-empty">Noch nichts hier. Tipp auf + zum Hinzufügen.</p>}
            {entries.map((e) => (
              <button key={e.id} className="entry" onClick={() => setEditing(e)}>
                <div className="entry-main">
                  <span className="entry-name">
                    {e.name}
                    {e.source === 'ai' && <span className="badge">KI</span>}
                  </span>
                  <span className="muted small">
                    {[e.brand, e.amount_g ? `${fmt(e.amount_g)} g` : null].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <span className="entry-kcal">{fmt(e.kcal)}</span>
              </button>
            ))}
          </section>
        );
      })}

      {adding && (
        <AddFood
          date={date}
          meal={adding.meal}
          initialMode={adding.mode}
          aiEnabled={aiEnabled}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setAdding(null);
            load();
          }}
        />
      )}
      {snacks && <ProteinSnacks date={date} onClose={() => setSnacks(false)} onAdded={load} />}
      {editing && (
        <EditEntry
          entry={editing}
          onClose={() => setEditing(null)}
          onChanged={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </>
  );
}

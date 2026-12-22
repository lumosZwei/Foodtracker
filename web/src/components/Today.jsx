import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { MEALS, addDays, fmt, formatDay, isoDate, mealLabel } from '../util.js';
import AddFood from './AddFood.jsx';
import EditEntry from './EditEntry.jsx';
import ProteinSnacks from './ProteinSnacks.jsx';
import Ring from './Ring.jsx';
import { MascotSays } from './Mascot.jsx';
import { mascotMessage } from '../tips.js';

function MacroBar({ label, value, target }) {
  const pct = target ? Math.min(100, (value / target) * 100) : 0;
  return (
    <div className="macro">
      <span>{label}</span>
      <div className="bar">
        <div className="bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <span>
        <strong>{fmt(value)}</strong> / {fmt(target)} g
      </span>
    </div>
  );
}

const SEEN_KEY = 'bissen:krümel-gesehen';

const GLASS = 250; // ml

function WaterCard({ date, ml, target, onChange }) {
  const set = async (v) => {
    const next = Math.max(0, v);
    onChange(next); // sofort anzeigen, Server folgt
    await api.put(`/water/${date}`, { ml: next }).catch(() => onChange(ml)); // fehlgeschlagen: alten Stand zeigen
  };
  return (
    <section className="card water">
      <div className="water-main">
        <h2>
          Wasser{' '}
          <span className="muted">
            {fmt(ml / 1000, 2)} / {fmt(target / 1000, 1)} l
          </span>
        </h2>
        <div className="glasses" aria-hidden="true">
          {Array.from({ length: Math.ceil(target / GLASS) }, (_, i) => (
            <span key={i} className={ml >= (i + 1) * GLASS ? 'full' : ''} />
          ))}
        </div>
      </div>
      <button className="water-btn" onClick={() => set(ml - GLASS)} disabled={!ml} aria-label="Ein Glas weniger">
        <Icon name="minus" />
      </button>
      <button className="water-btn plus" onClick={() => set(ml + GLASS)} aria-label="Ein Glas (250 ml) mehr">
        <Icon name="plus" />
      </button>
    </section>
  );
}

export default function Today({ aiEnabled }) {
  const [date, setDate] = useState(isoDate());
  const [day, setDay] = useState(null);
  const [adding, setAdding] = useState(null); // { meal, mode }
  const [editing, setEditing] = useState(null);
  const [snacks, setSnacks] = useState(false);
  const [seen, setSeen] = useState(() => localStorage.getItem(SEEN_KEY));
  const [error, setError] = useState(null);

  const latest = useRef(date);
  latest.current = date;

  const load = useCallback(async () => {
    try {
      const d = await api.get(`/day/${date}`);
      if (latest.current !== date) return; // inzwischen weitergeblättert
      setDay(d);
      setError(null);
    } catch (err) {
      if (latest.current === date) setError(err.message);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load]);

  // App wieder im Vordergrund oder online: neu laden, und nach Mitternacht von gestern auf den neuen Tag springen
  const today = useRef(isoDate());
  useEffect(() => {
    const wake = () => {
      if (document.hidden) return;
      const before = today.current;
      today.current = isoDate();
      if (today.current !== before && date === before) setDate(today.current);
      else load();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, [date, load]);

  async function copyYesterday(meal) {
    try {
      const prev = await api.get(`/day/${addDays(date, -1)}`);
      const items = prev.entries.filter((e) => e.meal === meal);
      if (!items.length) return setError('Gestern gab es dazu keine Einträge.');
      await api.post('/entries', items.map(({ id, user_id, created_at, ...e }) => ({ ...e, date })));
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveFavorite(meal, entries) {
    const name = window.prompt('Name für diese Lieblingsmahlzeit:', mealLabel(meal));
    if (!name?.trim()) return;
    try {
      await api.post('/favorites', { name, items: entries.map(({ id, user_id, created_at, date, meal, ...e }) => e) });
      setError(null);
      window.alert(`„${name.trim()}" gespeichert. Du findest sie oben, wenn du auf + tippst.`);
    } catch (err) {
      setError(err.message);
    }
  }

  // verbrannte Trainingskalorien kommen auf das Tagesziel drauf
  const t = day?.targets && { ...day.targets, kcal: day.targets.kcal + (day.burned || 0) };
  const totals = day?.totals ?? { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const remaining = t ? t.kcal - totals.kcal : 0;
  const stale = !!day && day.date !== date; // zeigt noch den alten Tag, bis der neue geladen ist: solange nichts antippbar

  return (
    <>
      <header className="top brandbar">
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
        <span className={`streak ${day?.streak ? '' : 'zero'}`} title="Tage in Folge eingetragen">
          <Icon name="nut" /> {day?.streak ?? 0}
        </span>
      </header>

      {error && <p className="error">{error}</p>}
      {!day && !error && <p className="muted center">Krümel holt dein Tagebuch…</p>}

      <div className={`day ${stale ? 'stale' : ''}`} inert={stale}>
        {t && (
          <section className="card summary">
            <div className="summary-main">
              <strong className="kcal-left">{fmt(Math.abs(remaining))}</strong>
              <span className="kcal-label">{remaining < 0 ? 'kcal zu viel' : 'kcal übrig'}</span>
              <span className="kcal-line">
                {fmt(totals.kcal)} von {fmt(t.kcal)} gegessen
              </span>
              {(day.burned > 0 || day.steps != null) && (
                <span className="kcal-line">
                  {day.burned > 0 && (
                    <span>
                      <Icon name="flame" /> +{fmt(day.burned)} Bewegung
                    </span>
                  )}
                  {day.steps != null && (
                    <span>
                      <Icon name="steps" /> {fmt(day.steps)} Schritte
                    </span>
                  )}
                </span>
              )}
            </div>
            <Ring value={totals.kcal} target={t.kcal} />
            <div className="macros">
              <MacroBar label="Eiweiß" value={totals.protein} target={t.protein} />
              <MacroBar label="Kohlenhydrate" value={totals.carbs} target={t.carbs} />
              <MacroBar label="Fett" value={totals.fat} target={t.fat} />
            </div>
          </section>
        )}

        {day && t && (() => {
          const msg = mascotMessage({ totals, targets: t, entries: day.entries, isToday: date === isoDate(), trained: day.trained });
          // Krümel meldet sich nur, wenn er etwas Neues zu sagen hat
          const id = `${date}|${msg.text}`;
          if (seen === id) return null;
          const dismiss = () => {
            localStorage.setItem(SEEN_KEY, id);
            setSeen(id);
          };
          return (
            <MascotSays key={msg.mood + msg.text} mood={msg.mood} size={64} bounce={false}>
              <button className="bubble-close" onClick={dismiss} aria-label="Krümels Hinweis ausblenden">
                <Icon name="close" />
              </button>
              {msg.text}
              {day.streak >= 2 && date === isoDate() && (
                <span className="bubble-extra">{day.streak} Tage in Folge! Mein Vorrat wächst.</span>
              )}
              {totals.protein < t.protein * 0.9 && (day.trained || totals.kcal > t.kcal * 0.3) && (
                <button className="link bubble-extra" onClick={() => setSnacks(true)}>
                  Protein-Snack-Ideen aus dem Supermarkt
                </button>
              )}
            </MascotSays>
          );
        })()}

        {t && <WaterCard date={date} ml={day.water} target={t.water} onChange={(ml) => setDay((d) => (d.date === date ? { ...d, water: ml } : d))} />}

        {day && MEALS.map((m) => {
          const entries = day?.entries.filter((e) => e.meal === m.id) ?? [];
          const kcal = entries.reduce((s, e) => s + e.kcal, 0);
          const menu = (
            <details className="user-actions meal-menu">
              <summary aria-label={`Mehr zu ${m.label}`}><Icon name="more" /></summary>
              <div>
                {entries.length > 0 && (
                  <button className="link" onClick={(ev) => { ev.currentTarget.closest('details').open = false; saveFavorite(m.id, entries); }}>
                    <Icon name="star" /> Als Favorit speichern
                  </button>
                )}
                <button className="link" onClick={(ev) => { ev.currentTarget.closest('details').open = false; copyYesterday(m.id); }}>
                  <Icon name="again" /> Wie gestern
                </button>
              </div>
            </details>
          );
          const add = (
            <button className={`add ${entries.length ? '' : 'ghost'}`} onClick={() => setAdding({ meal: m.id, mode: 'search' })} aria-label={`${m.label} hinzufügen`}>
              <Icon name="plus" />
            </button>
          );
          if (!entries.length)
            return (
              <section key={m.id} className="card meal empty">
                <div className="meal-head">
                  <h2>
                    {m.label} <span className="muted small">· noch leer</span>
                  </h2>
                  {menu}
                  {add}
                </div>
              </section>
            );
          return (
            <section key={m.id} className="card meal">
              <div className="meal-head">
                <h2>
                  {m.label}
                </h2>
                <span className="muted">{fmt(kcal)} kcal</span>
                {menu}
                {add}
              </div>
              {entries.map((e) => (
                <button key={e.id} className="entry" onClick={() => setEditing(e)}>
                  <div className="entry-main">
                    <span className="entry-name">{e.name}</span>
                    <span className="muted small">
                      {e.source === 'ai' && <span className="badge">KI</span>}
                      {[e.brand, e.amount_g ? `${fmt(e.amount_g)} g` : null].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <span className="entry-kcal">{fmt(e.kcal)}</span>
                </button>
              ))}
            </section>
          );
        })}
      </div>

      {adding && (
        <AddFood
          date={date}
          meal={adding.meal}
          initialMode={adding.mode}
          aiEnabled={aiEnabled}
          onClose={() => setAdding(null)}
          onAdded={(keepOpen) => {
            if (!keepOpen) setAdding(null);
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

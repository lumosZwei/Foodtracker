import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { MEALS, fmt, scale } from '../util.js';
import Scanner from './Scanner.jsx';
import Sheet from './Sheet.jsx';
import { Mascot, MascotSays } from './Mascot.jsx';
import { useSpeech } from '../useSpeech.js';

/** Menge wählen und Lebensmittel (Werte pro 100 g) eintragen */
function PortionPicker({ food, onBack, onAdd }) {
  const [grams, setGrams] = useState(food.amount_g || food.serving_g || 100);
  const v = scale(food, Number(grams) || 0);
  const presets = [
    food.serving_g && { label: food.serving_label || `1 Portion (${fmt(food.serving_g)} g)`, g: food.serving_g },
    { label: '100 g', g: 100 },
    { label: '50 g', g: 50 },
    { label: '250 g', g: 250 },
  ].filter(Boolean);

  return (
    <div className="portion">
      <button className="link" onClick={onBack}>
        ‹ Zurück
      </button>
      <h3>{food.name}</h3>
      {food.brand && <p className="muted">{food.brand}</p>}
      <p className="muted small">
        pro 100 g: {fmt(food.kcal_100)} kcal · E {fmt(food.protein_100, 1)} · K {fmt(food.carbs_100, 1)} · F {fmt(food.fat_100, 1)}
      </p>
      <label className="field">
        Menge (g/ml)
        <input type="number" inputMode="decimal" min="0" value={grams} onChange={(e) => setGrams(e.target.value)} autoFocus />
      </label>
      <div className="chips">
        {presets.map((p) => (
          <button key={p.label} className="chip" onClick={() => setGrams(p.g)}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="totals-line">
        <strong>{fmt(v.kcal)} kcal</strong>
        <span className="muted">
          E {fmt(v.protein, 1)} g · K {fmt(v.carbs, 1)} g · F {fmt(v.fat, 1)} g
        </span>
      </div>
      <button
        className="primary wide"
        disabled={!(Number(grams) > 0)}
        onClick={() =>
          onAdd({
            name: food.name,
            brand: food.brand,
            barcode: food.barcode,
            amount_g: Number(grams),
            kcal_100: food.kcal_100,
            protein_100: food.protein_100,
            carbs_100: food.carbs_100,
            fat_100: food.fat_100,
            source: food.source === 'ai' ? 'ai' : food.barcode ? 'off' : food.source || 'manual',
            ...v,
          })
        }
      >
        Hinzufügen
      </button>
    </div>
  );
}

function SearchTab({ onPick }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const seq = useRef(0);

  useEffect(() => {
    api.get('/recent').then(setRecent).catch(() => {});
  }, []);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 3) {
      setResults(null);
      return;
    }
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const r = await api.get(`/foods/search?q=${encodeURIComponent(query)}`);
        if (id === seq.current) setResults(r);
      } catch (err) {
        if (id === seq.current) setError(err.message);
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [q]);

  const local = q.trim()
    ? recent.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()))
    : recent;

  return (
    <>
      <input className="search" type="search" placeholder="Lebensmittel suchen…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      {local.length > 0 && (
        <>
          <h4 className="list-title">Zuletzt gegessen</h4>
          <ul className="list">
            {local.slice(0, q ? 5 : 15).map((f) => (
              <li key={`r-${f.last_id}`}>
                <button onClick={() => onPick(f)}>
                  <span>
                    {f.name}
                    {f.brand && <span className="muted small"> · {f.brand}</span>}
                  </span>
                  <span className="muted small">
                    {f.kcal_100 != null ? `${fmt(f.kcal_100)} kcal/100 g` : `${fmt(f.kcal)} kcal`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {loading && <p className="muted">Suche in Open Food Facts…</p>}
      {error && <p className="error">{error}</p>}
      {results && (
        <>
          <h4 className="list-title">Open Food Facts</h4>
          {results.length === 0 && (
            <MascotSays mood="wow" size={60} bounce={false}>
              Hmm, das kenne ich nicht. Probier die KI-Eingabe oder trag es manuell ein.
            </MascotSays>
          )}
          <ul className="list">
            {results.map((f, i) => (
              <li key={`${f.barcode}-${i}`}>
                <button onClick={() => onPick(f)}>
                  <span>
                    {f.name}
                    {f.brand && <span className="muted small"> · {f.brand}</span>}
                  </span>
                  <span className="muted small">{fmt(f.kcal_100)} kcal/100 g</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function ScanTab({ onPick }) {
  const [status, setStatus] = useState(null);
  const [scanning, setScanning] = useState(true);
  const [missing, setMissing] = useState(null); // Barcode, den Open Food Facts nicht kennt
  const [name, setName] = useState('');
  const [reading, setReading] = useState(false);

  async function lookup(code) {
    setScanning(false);
    setMissing(null);
    setStatus(`Barcode ${code} wird gesucht…`);
    try {
      onPick(await api.get(`/foods/barcode/${code}`));
    } catch (err) {
      if (err.status === 404) {
        setMissing(code);
        setStatus(`Produkt ${code} kenne ich noch nicht. Fotografier die Nährwerttabelle, dann lese ich sie ab und merke sie mir.`);
      } else setStatus(err.message);
    }
  }

  async function readLabel(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setReading(true);
    setStatus('Ich lese die Nährwerttabelle…');
    try {
      const image = await shrinkPhoto(file, 1600);
      onPick(await api.post(`/foods/barcode/${missing}/label`, { image, name }));
    } catch (err) {
      setStatus(err.message);
    } finally {
      setReading(false);
    }
  }

  return (
    <>
      {scanning && <Scanner onDetected={lookup} />}
      {status && <p className="muted">{status}</p>}
      {missing && (
        <>
          <input placeholder="Name des Produkts (optional)" value={name} onChange={(e) => setName(e.target.value)} />
          <label className={`primary wide${reading ? ' disabled' : ''}`}>
            📷 Nährwerttabelle fotografieren
            <input type="file" accept="image/*" capture="environment" onChange={readLabel} disabled={reading} hidden />
          </label>
        </>
      )}
      {!scanning && (
        <button className="secondary wide" onClick={() => { setStatus(null); setMissing(null); setScanning(true); }}>
          Erneut scannen
        </button>
      )}
    </>
  );
}

/** Foto verkleinern (max. 1280 px, JPEG), damit der Upload auch im Mobilnetz flott ist */
async function shrinkPhoto(file, max = 1280) {
  const bmp = await createImageBitmap(file);
  const f = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * f);
  canvas.height = Math.round(bmp.height * f);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

function AiTab({ meal, setMeal, onAddMany, autoListen = false }) {
  const [text, setText] = useState('');
  const [items, setItems] = useState(null);
  const [note, setNote] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const speech = useSpeech({
    onFinal: (spoken) => {
      // Gesprochenes an vorhandenen Text anhängen und direkt schätzen lassen
      const full = [text.trim(), spoken].filter(Boolean).join(', ');
      setText(full);
      analyse(null, full);
    },
  });

  useEffect(() => {
    if (autoListen && speech.supported) speech.start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [photo, setPhoto] = useState(null);

  async function pickPhoto(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const image = await shrinkPhoto(file);
      setPhoto(image);
      analyse(null, text, image);
    } catch {
      setError('Das Foto konnte nicht gelesen werden.');
    }
  }

  async function analyse(e, input = text, image = photo) {
    e?.preventDefault();
    if (!input.trim() && !image) return;
    setLoading(true);
    setError(null);
    try {
      const r = image ? await api.post('/ai/photo', { image, text: input }) : await api.post('/ai/parse', { text: input });
      setItems(r.items.map((i) => ({ ...i, keep: true })));
      setNote(r.note);
      if (r.meal) setMeal(r.meal);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function update(idx, key, value) {
    setItems((list) =>
      list.map((it, i) => {
        if (i !== idx) return it;
        if (key === 'amount_g' && it.amount_g > 0 && Number(value) > 0) {
          // Nährwerte proportional zur Menge anpassen
          const f = Number(value) / it.amount_g;
          return {
            ...it,
            amount_g: Number(value),
            kcal: Math.round(it.kcal * f),
            protein: Math.round(it.protein * f * 10) / 10,
            carbs: Math.round(it.carbs * f * 10) / 10,
            fat: Math.round(it.fat * f * 10) / 10,
          };
        }
        return { ...it, [key]: value };
      })
    );
  }

  const chosen = items?.filter((i) => i.keep) ?? [];
  const sum = chosen.reduce((s, i) => s + Number(i.kcal || 0), 0);

  return (
    <>
      {speech.listening ? (
        <MascotSays mood="wow" size={64}>
          Ich höre zu… 👂
          <span className="bubble-extra">{speech.transcript || 'z. B. „Käsebrot mit Gouda und ein Glas Milch“'}</span>
        </MascotSays>
      ) : (
        !items &&
        !loading && (
          <MascotSays mood="normal" size={64} bounce={false}>
            Beschreib mir, was du gegessen hast, tipp aufs 🎤 und sag es mir, oder mach mit 📷 ein Foto vom Teller!
          </MascotSays>
        )
      )}
      {speech.error && <p className="error">{speech.error}</p>}
      {loading && (
        <div className="thinking">
          <Mascot mood="wow" size={64} bounce />
          <span>Krümel rechnet nach…</span>
        </div>
      )}
      <form onSubmit={analyse} className="ai-form">
        <div className="ai-input">
          <textarea
            rows={3}
            placeholder="z. B. 2 Brötchen mit Butter und Gouda, dazu ein Cappuccino"
            value={speech.listening ? speech.transcript : text}
            onChange={(e) => setText(e.target.value)}
            readOnly={speech.listening}
            autoFocus={!autoListen}
          />
          {speech.supported && (
            <button
              type="button"
              className={`mic ${speech.listening ? 'on' : ''}`}
              onClick={speech.listening ? speech.stop : speech.start}
              aria-label={speech.listening ? 'Aufnahme stoppen' : 'Spracheingabe starten'}
            >
              {speech.listening ? '■' : '🎤'}
            </button>
          )}
          <label className="mic photo" aria-label="Foto der Mahlzeit">
            📷
            <input type="file" accept="image/*" capture="environment" onChange={pickPhoto} hidden />
          </label>
        </div>
        {photo && (
          <div className="photo-preview">
            <img src={photo} alt="Dein Foto" />
            <button type="button" className="link small" onClick={() => setPhoto(null)}>
              Foto entfernen
            </button>
          </div>
        )}
        <button className="primary wide" disabled={loading || speech.listening || (!text.trim() && !photo)}>
          {loading ? 'Schätze…' : '✨ Nährwerte schätzen'}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {items && (
        <>
          {note && <p className="muted small">{note}</p>}
          <ul className="ai-items">
            {items.map((it, idx) => (
              <li key={idx} className={it.keep ? '' : 'off'}>
                <label className="ai-check">
                  <input type="checkbox" checked={it.keep} onChange={(e) => update(idx, 'keep', e.target.checked)} />
                  <input className="ai-name" value={it.name} onChange={(e) => update(idx, 'name', e.target.value)} />
                </label>
                <div className="ai-values">
                  <label>
                    g<input type="number" inputMode="decimal" value={it.amount_g ?? ''} onChange={(e) => update(idx, 'amount_g', e.target.value)} />
                  </label>
                  <label>
                    kcal<input type="number" inputMode="decimal" value={it.kcal} onChange={(e) => update(idx, 'kcal', e.target.value)} />
                  </label>
                  <span className="muted small">
                    E {fmt(it.protein, 1)} · K {fmt(it.carbs, 1)} · F {fmt(it.fat, 1)}
                    {it.confidence === 'low' && ' · unsicher'}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <MealSelect meal={meal} setMeal={setMeal} />
          <button
            className="primary wide"
            disabled={!chosen.length}
            onClick={() =>
              onAddMany(
                chosen.map((i) => {
                  const g = Number(i.amount_g) || null;
                  const per100 = (v) => (g ? Math.round((Number(v) / g) * 1000) / 10 : null);
                  return {
                    name: i.name,
                    amount_g: g,
                    kcal: Number(i.kcal) || 0,
                    protein: Number(i.protein) || 0,
                    carbs: Number(i.carbs) || 0,
                    fat: Number(i.fat) || 0,
                    kcal_100: g ? Math.round((Number(i.kcal) / g) * 100) : null,
                    protein_100: per100(i.protein),
                    carbs_100: per100(i.carbs),
                    fat_100: per100(i.fat),
                    source: 'ai',
                  };
                })
              )
            }
          >
            {chosen.length} Einträge hinzufügen ({fmt(sum)} kcal)
          </button>
        </>
      )}
    </>
  );
}

function FavoritesTab({ onAddMany }) {
  const [favs, setFavs] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api.get('/favorites').then(setFavs).catch((err) => setError(err.message));
  }, []);
  async function remove(f) {
    if (!window.confirm(`„${f.name}" aus den Favoriten löschen?`)) return;
    await api.del(`/favorites/${f.id}`);
    setFavs(favs.filter((x) => x.id !== f.id));
  }
  if (error) return <p className="error">{error}</p>;
  if (!favs) return <p className="muted">Lädt…</p>;
  if (!favs.length)
    return (
      <MascotSays mood="normal" size={60} bounce={false}>
        Noch keine Favoriten. Tipp im Tagebuch bei einer Mahlzeit auf ⭐, dann kannst du sie hier mit einem Tipp wieder eintragen.
      </MascotSays>
    );
  return (
    <ul className="list">
      {favs.map((f) => (
        <li key={f.id} className="fav">
          <button onClick={() => onAddMany(f.items)}>
            <span>
              {f.name}
              <span className="muted small"> · {f.items.map((i) => i.name).join(', ')}</span>
            </span>
            <span className="muted small">{fmt(f.items.reduce((s, i) => s + i.kcal, 0))} kcal</span>
          </button>
          <button className="link small" onClick={() => remove(f)} aria-label={`${f.name} löschen`}>
            ✕
          </button>
        </li>
      ))}
    </ul>
  );
}

function ManualTab({ onAdd }) {
  const [f, setF] = useState({ name: '', amount_g: '', kcal: '', protein: '', carbs: '', fat: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="manual"
      onSubmit={(e) => {
        e.preventDefault();
        onAdd({
          name: f.name,
          amount_g: Number(f.amount_g) || null,
          kcal: Number(f.kcal) || 0,
          protein: Number(f.protein) || 0,
          carbs: Number(f.carbs) || 0,
          fat: Number(f.fat) || 0,
          source: 'manual',
        });
      }}
    >
      <label className="field">
        Name
        <input value={f.name} onChange={set('name')} required autoFocus />
      </label>
      <div className="grid2">
        <label className="field">
          Menge (g)
          <input type="number" inputMode="decimal" value={f.amount_g} onChange={set('amount_g')} />
        </label>
        <label className="field">
          Kalorien
          <input type="number" inputMode="decimal" value={f.kcal} onChange={set('kcal')} required />
        </label>
        <label className="field">
          Eiweiß (g)
          <input type="number" inputMode="decimal" value={f.protein} onChange={set('protein')} />
        </label>
        <label className="field">
          Kohlenhydrate (g)
          <input type="number" inputMode="decimal" value={f.carbs} onChange={set('carbs')} />
        </label>
        <label className="field">
          Fett (g)
          <input type="number" inputMode="decimal" value={f.fat} onChange={set('fat')} />
        </label>
      </div>
      <button className="primary wide">Hinzufügen</button>
    </form>
  );
}

function MealSelect({ meal, setMeal }) {
  return (
    <div className="chips meal-select">
      {MEALS.map((m) => (
        <button key={m.id} type="button" className={`chip ${meal === m.id ? 'active' : ''}`} onClick={() => setMeal(m.id)}>
          {m.icon} {m.label}
        </button>
      ))}
    </div>
  );
}

export default function AddFood({ date, meal: initialMeal, initialMode = 'search', aiEnabled, onClose, onAdded }) {
  const [mode, setMode] = useState(initialMode === 'voice' ? 'ai' : initialMode);
  const [meal, setMeal] = useState(initialMeal);
  const [picked, setPicked] = useState(null);
  const [error, setError] = useState(null);

  async function save(entries) {
    try {
      await api.post('/entries', entries.map((e) => ({ ...e, date, meal })));
      onAdded();
    } catch (err) {
      setError(err.message);
    }
  }

  const tabs = [
    { id: 'search', label: '🔎 Suche' },
    { id: 'scan', label: '📷 Scan' },
    { id: 'ai', label: '✨ KI' },
    { id: 'favorites', label: '⭐ Favoriten' },
    { id: 'manual', label: '✏️ Manuell' },
  ];

  return (
    <Sheet onClose={onClose} title="Hinzufügen">
      {!picked && (
        <>
          <MealSelect meal={meal} setMeal={setMeal} />
          <div className="tabs">
            {tabs.map((t) => (
              <button key={t.id} className={mode === t.id ? 'active' : ''} onClick={() => setMode(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
      {picked ? (
        <PortionPicker
          food={picked}
          onBack={() => setPicked(null)}
          onAdd={(e) => save([e])}
        />
      ) : (
        <>
          {mode === 'search' && (
            <SearchTab
              onPick={(f) =>
                f.kcal_100 != null
                  ? setPicked(f)
                  : save([{ name: f.name, brand: f.brand, amount_g: f.amount_g, kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat, source: f.source }])
              }
            />
          )}
          {mode === 'scan' && <ScanTab onPick={setPicked} />}
          {mode === 'ai' && !aiEnabled && (
            <MascotSays mood="sleepy" size={72} bounce={false}>
              Die KI ist noch nicht eingerichtet. Trag deinen <strong>DEEPSEEK_API_KEY</strong> in die <code>.env</code> ein und starte den Server neu. Dann kannst du hier tippen oder sprechen!
            </MascotSays>
          )}
          {mode === 'ai' && aiEnabled && <AiTab meal={meal} setMeal={setMeal} onAddMany={save} autoListen={initialMode === 'voice'} />}
          {mode === 'favorites' && <FavoritesTab onAddMany={save} />}
          {mode === 'manual' && <ManualTab onAdd={(e) => save([e])} />}
        </>
      )}
    </Sheet>
  );
}

import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { MEALS, fmt, mealLabel, once, rescale, scale } from '../util.js';
import NumberInput from './NumberInput.jsx';
import Sheet from './Sheet.jsx';
import { MascotSays } from './Mascot.jsx';
import { speechSupported, useSpeech } from '../useSpeech.js';

// Die Barcode-Bibliothek ist groß, deshalb erst beim Scannen laden
const Scanner = lazy(() => import('./Scanner.jsx'));

/** Menge wählen und Lebensmittel (Werte pro 100 g) eintragen */
function PortionPicker({ food, onBack, onAdd }) {
  const [grams, setGrams] = useState(food.amount_g || food.serving_g || 100);
  const v = scale(food, Number(grams) || 0);
  const presets = [
    food.serving_g && { label: food.serving_label || `1 Portion (${fmt(food.serving_g, 1)} g)`, g: food.serving_g },
    { label: '100 g', g: 100 },
    { label: '50 g', g: 50 },
    { label: '250 g', g: 250 },
  ].filter(Boolean);

  return (
    <div className="portion">
      <button className="link" onClick={onBack}>
        <Icon name="left" /> Zurück
      </button>
      <h3>{food.name}</h3>
      {food.brand && <p className="muted">{food.brand}</p>}
      <p className="muted small">
        pro 100 g: {fmt(food.kcal_100)} kcal · E {fmt(food.protein_100, 1)} · K {fmt(food.carbs_100, 1)} · F {fmt(food.fat_100, 1)}
      </p>
      <label className="field">
        Menge (g/ml)
        <NumberInput thousands value={grams} onChange={setGrams} autoFocus />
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

const pickEntry = ({ name, brand, barcode, amount_g, kcal, protein, carbs, fat, kcal_100, protein_100, carbs_100, fat_100, source }) => ({
  name, brand, barcode, amount_g, kcal, protein, carbs, fat, kcal_100, protein_100, carbs_100, fat_100, source,
});

/** Ein Feld für alles: Favoriten + Zuletzt, beim Tippen eigene Treffer, KI-Schätzung und Open Food Facts */
function SearchTab({ q, setQ, aiEnabled, meal, onPick, onQuickAdd, onAi, onVoice, onScan, onManual }) {
  const [results, setResults] = useState(null);
  const [recent, setRecent] = useState([]);
  const [favs, setFavs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.get('/favorites').then(setFavs).catch(() => {});
  }, []);

  useEffect(() => {
    let stale = false;
    api.get(`/recent?meal=${meal}`).then((r) => stale || setRecent(r)).catch(() => {});
    return () => {
      stale = true;
    };
  }, [meal]);

  useEffect(() => {
    const query = q.trim();
    setLoading(false);
    setError(null);
    if (query.length < 3) {
      setResults(null);
      return;
    }
    let stale = false; // weitergetippt oder gelöscht: alte Antwort verwerfen
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await api.get(`/foods/search?q=${encodeURIComponent(query)}`);
        if (!stale) setResults(r);
      } catch (err) {
        if (!stale) setError(err.message);
      } finally {
        if (!stale) setLoading(false);
      }
    }, 700);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q]);

  async function removeFav(f) {
    if (!window.confirm(`„${f.name}" aus den Favoriten löschen?`)) return;
    await api.del(`/favorites/${f.id}`).catch(() => {});
    setFavs(favs.filter((x) => x.id !== f.id));
  }

  const query = q.trim().toLowerCase();
  const match = (name) => !query || name.toLowerCase().includes(query);
  const own = [
    ...favs.filter((f) => match(f.name)).map((f) => ({ key: `f-${f.id}`, fav: f, name: f.name, sub: `${f.items.map((i) => i.name).join(', ')} · ${fmt(f.items.reduce((s, i) => s + i.kcal, 0))} kcal`, items: f.items.map(pickEntry) })),
    ...recent.filter((r) => match(r.name)).map((r) => ({
      key: `r-${r.last_id}`,
      food: r,
      name: r.name,
      sub: [r.brand, r.amount_g ? `${fmt(r.amount_g, 1)} g` : null, `${fmt(r.kcal)} kcal`].filter(Boolean).join(' · '),
      items: [pickEntry(r)],
    })),
  ].slice(0, query ? 6 : 20);

  return (
    <>
      <div className="search-box">
        <input type="search" placeholder="Was hast du gegessen?" aria-label="Was hast du gegessen?" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <button className="search-btn" onClick={onScan} aria-label="Barcode scannen" title="Barcode scannen">
          <Icon name="barcode" />
        </button>
        {aiEnabled && speechSupported && (
          <button className="search-btn mic-btn" onClick={onVoice} aria-label="Mahlzeit einsprechen" title="Einsprechen">
            <Icon name="mic" />
          </button>
        )}
      </div>

      {aiEnabled && query.length >= 2 && (
        <div className="ai-suggest">
          <button className="ai-suggest-main" onClick={() => onAi(q.trim())}>
            <Icon name="sparkle" /> „{q.trim()}“ von Krümel schätzen lassen
          </button>
          <label className="search-btn" aria-label="Foto vom Teller dazu" title="Foto vom Teller">
            <Icon name="camera" />
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => e.target.files?.[0] && onAi(q.trim(), e.target.files[0])} />
          </label>
        </div>
      )}

      {own.length > 0 && (
        <>
          <h4 className="list-title">{query ? 'Deine Treffer' : 'Favoriten & zuletzt'}</h4>
          <ul className="list quick">
            {own.map((o) => (
              <li key={o.key}>
                <button className="quick-main" onClick={() => (o.food?.kcal_100 != null ? onPick(o.food) : onQuickAdd(o.items, o.name))}>
                  <span className="quick-name">
                    {o.fav && <span className="fav-star" aria-label="Favorit"><Icon name="star" /> </span>}
                    {o.name}
                  </span>
                  <span className="muted small">{o.sub}</span>
                </button>
                {o.fav && (
                  <button className="link small" onClick={() => removeFav(o.fav)} aria-label={`${o.name} aus den Favoriten löschen`}>
                    <Icon name="close" />
                  </button>
                )}
                <button className="add" onClick={() => onQuickAdd(o.items, o.name)} aria-label={`${o.name} eintragen`}>
                  <Icon name="plus" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {!query && !own.length && (
        <MascotSays mood="normal" size={60} bounce={false}>
          Such ein Lebensmittel, scann einen Barcode{aiEnabled ? ' oder beschreib mir einfach, was du gegessen hast' : ''}. Was du oft isst, steht danach hier zum schnellen Eintragen.
        </MascotSays>
      )}

      {loading && <p className="muted">Suche in Open Food Facts…</p>}
      {error && <p className="error">{error}</p>}
      {results && results.length > 0 && (
        <>
          <h4 className="list-title">Open Food Facts</h4>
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
      {results && results.length === 0 && !own.length && <p className="muted">In Open Food Facts nichts gefunden.</p>}

      <button className="link manual-link" onClick={onManual}>
        Selbst eintragen (Kalorien und Makros)
      </button>
    </>
  );
}

function AiTab({ setMeal, onAddMany, initialText = '', initialPhoto = null, autoListen = false }) {
  const [text, setText] = useState(initialText);
  const [items, setItems] = useState(null);
  const [note, setNote] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [photo, setPhoto] = useState(null);
  const speech = useSpeech({
    onFinal: (spoken) => {
      // Gesprochenes an vorhandenen Text anhängen und direkt schätzen lassen
      const full = [text.trim(), spoken].filter(Boolean).join(', ');
      setText(full);
      analyse(null, full);
    },
  });

  useEffect(() => {
    if (initialPhoto) loadPhoto(initialPhoto);
    else if (autoListen && speech.supported) speech.start();
    else if (initialText) analyse(null, initialText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pickPhoto(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) loadPhoto(file);
  }

  async function loadPhoto(file) {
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
      setItems(r.items);
      setNote(r.note);
      if (r.meal) setMeal(r.meal);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Menge ändern: Nährwerte proportional mitziehen
  function setAmount(idx, value) {
    setItems((list) => list.map((it, i) => (i === idx ? rescale(it, value) : it)));
  }

  const sum = items?.reduce((s, i) => s + Number(i.kcal || 0), 0) ?? 0;

  return (
    <>
      {speech.listening && (
        <MascotSays mood="wow" size={64}>
          {speech.ready ? 'Ich höre zu…' : 'Moment, das Mikrofon startet…'}
          <span className="bubble-extra">
            {speech.ready ? speech.transcript || 'z. B. „Käsebrot mit Gouda und ein Glas Milch“' : 'Fragt dein Browser nach dem Mikrofon, erlaub es bitte.'}
          </span>
        </MascotSays>
      )}
      {speech.error && <p className="error">{speech.error}</p>}
      <form onSubmit={analyse} className="ai-form">
        <div className="ai-input">
          <textarea
            rows={2}
            placeholder="z. B. 2 Brötchen mit Butter und Gouda, dazu ein Cappuccino"
            value={speech.listening ? speech.transcript : text}
            onChange={(e) => setText(e.target.value)}
            readOnly={speech.listening}
            autoFocus={!autoListen && !initialText}
          />
          {speech.supported && (
            <button
              type="button"
              className={`mic ${speech.listening ? 'on' : ''}`}
              onClick={speech.listening ? speech.stop : speech.start}
              aria-label={speech.listening ? 'Aufnahme stoppen' : 'Spracheingabe starten'}
            >
              <Icon name={speech.listening ? 'stop' : 'mic'} />
            </button>
          )}
          <label className="mic photo" aria-label="Foto der Mahlzeit">
            <Icon name="camera" />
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
        {!items && (
          <button className="primary wide" disabled={loading || speech.listening || (!text.trim() && !photo)}>
            {loading ? 'Krümel rechnet nach…' : 'Nährwerte schätzen'}
          </button>
        )}
      </form>
      {error && <p className="error">{error}</p>}
      {items && (
        <>
          {note && <p className="muted small">{note}</p>}
          <ul className="list ai-result">
            {items.map((it, idx) => (
              <li key={idx}>
                <span className="ai-result-name">
                  <strong>{it.name}</strong>
                  <span className="muted small">
                    E {fmt(it.protein)} · K {fmt(it.carbs)} · F {fmt(it.fat)}
                    {it.confidence === 'low' && ' · unsicher'}
                    {it.source === 'off' && ` · ${[it.brand, 'Open Food Facts'].filter(Boolean).join(', ')}`}
                  </span>
                </span>
                <label className="ai-amount">
                  <NumberInput thousands value={it.amount_g ?? ''} onChange={(v) => setAmount(idx, v)} aria-label={`Menge ${it.name} in Gramm`} />
                  g
                </label>
                <strong className="ai-kcal">{fmt(it.kcal)}</strong>
                <button className="link" onClick={() => setItems(items.filter((_, i) => i !== idx))} aria-label={`${it.name} entfernen`}>
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
          <button className="link small" disabled={loading} onClick={() => analyse()}>
            {loading ? 'Krümel rechnet nach…' : 'Mit geändertem Text neu schätzen'}
          </button>
          <button
            className="primary wide"
            disabled={!items.length || items.some((i) => (i.base ?? i).amount_g > 0 && !(Number(i.amount_g) > 0))}
            onClick={() =>
              onAddMany(
                items.map((i) => {
                  const g = Number(i.amount_g) || null;
                  const per100 = (v) => (g ? Math.round((Number(v) / g) * 1000) / 10 : null);
                  return {
                    name: i.name,
                    brand: i.brand,
                    barcode: i.barcode,
                    amount_g: g,
                    kcal: Number(i.kcal) || 0,
                    protein: Number(i.protein) || 0,
                    carbs: Number(i.carbs) || 0,
                    fat: Number(i.fat) || 0,
                    kcal_100: i.kcal_100 ?? per100(i.kcal),
                    protein_100: i.protein_100 ?? per100(i.protein),
                    carbs_100: i.carbs_100 ?? per100(i.carbs),
                    fat_100: i.fat_100 ?? per100(i.fat),
                    source: i.source ?? 'ai',
                  };
                })
              )
            }
          >
            {items.length} eintragen · {fmt(sum)} kcal
          </button>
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
      {scanning && (
        <Suspense fallback={<p className="muted">Kamera startet…</p>}>
          <Scanner onDetected={lookup} />
        </Suspense>
      )}
      {status && <p className="muted">{status}</p>}
      {missing && (
        <>
          <input placeholder="Name des Produkts (optional)" value={name} onChange={(e) => setName(e.target.value)} />
          <label className={`primary wide${reading ? ' disabled' : ''}`}>
            <Icon name="camera" /> Nährwerttabelle fotografieren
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

function ManualTab({ onAdd }) {
  const [f, setF] = useState({ name: '', amount_g: '', kcal: '', protein: '', carbs: '', fat: '' });
  const setNum = (k) => (v) => setF({ ...f, [k]: v });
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
        <input value={f.name} onChange={(e) => setNum('name')(e.target.value)} required autoFocus />
      </label>
      <div className="grid2">
        <label className="field">
          Menge (g)
          <NumberInput thousands value={f.amount_g} onChange={setNum('amount_g')} />
        </label>
        <label className="field">
          Kalorien
          <NumberInput thousands value={f.kcal} onChange={setNum('kcal')} required />
        </label>
        <label className="field">
          Eiweiß (g)
          <NumberInput value={f.protein} onChange={setNum('protein')} />
        </label>
        <label className="field">
          Kohlenhydrate (g)
          <NumberInput value={f.carbs} onChange={setNum('carbs')} />
        </label>
        <label className="field">
          Fett (g)
          <NumberInput value={f.fat} onChange={setNum('fat')} />
        </label>
      </div>
      <button className="primary wide">Hinzufügen</button>
    </form>
  );
}


export default function AddFood({ date, meal: initialMeal, initialMode = 'search', aiEnabled, onClose, onAdded }) {
  // mode: search | scan | ai | manual; ai trägt Starttext, Foto oder Mikro mit
  const [mode, setMode] = useState(initialMode === 'voice' ? { id: 'ai', voice: true } : { id: initialMode });
  const [meal, setMeal] = useState(initialMeal);
  const [picked, setPicked] = useState(null);
  const [q, setQ] = useState(''); // hier, damit „Zurück“ die Suche behält
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null); // { text, ids }

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const saving = useRef(false); // Doppeltipp soll nicht doppelt eintragen

  async function save(entries) {
    if (saving.current) return;
    saving.current = true;
    try {
      await api.post('/entries', entries.map((e) => ({ ...e, date, meal })));
      onAdded();
    } catch (err) {
      setError(err.message);
    } finally {
      saving.current = false;
    }
  }

  // Ein Tipp: sofort eintragen, Fenster bleibt offen, Rückgängig im Hinweis
  async function quickAdd(entries, name) {
    try {
      const created = await api.post('/entries', entries.map((e) => ({ ...e, date, meal })));
      setError(null);
      setToast({ text: `${name} eingetragen · ${fmt(created.reduce((s, e) => s + e.kcal, 0))} kcal`, ids: created.map((e) => e.id) });
      onAdded(true);
    } catch (err) {
      setError(err.message);
    }
  }

  async function undo() {
    const ids = toast.ids;
    setToast(null);
    try {
      await Promise.all(ids.map((id) => api.del(`/entries/${id}`)));
      onAdded(true);
    } catch (err) {
      setError(err.message);
    }
  }

  const back = (
    <button className="link back" onClick={() => setMode({ id: 'search' })}>
      <Icon name="left" /> Zurück
    </button>
  );

  const heading = (
    <label className="meal-title">
      <span className="sr-only">Mahlzeit</span>
      <select value={meal} onChange={(e) => setMeal(e.target.value)}>
        {MEALS.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Sheet onClose={onClose} title={`${mealLabel(meal)} eintragen`} heading={heading}>
      {error && <p className="error">{error}</p>}
      {picked ? (
        <PortionPicker food={picked} onBack={() => setPicked(null)} onAdd={(e) => save([e])} />
      ) : (
        <>
          {mode.id === 'search' && (
            <SearchTab
              q={q}
              setQ={setQ}
              aiEnabled={aiEnabled}
              meal={meal}
              onPick={(f) => setPicked(f)}
              onQuickAdd={(entries, name) => once(`quick:${name}`, () => quickAdd(entries, name))}
              onAi={(text, photo) => setMode({ id: 'ai', text, photo })}
              onVoice={() => setMode({ id: 'ai', voice: true })}
              onScan={() => setMode({ id: 'scan' })}
              onManual={() => setMode({ id: 'manual' })}
            />
          )}
          {mode.id !== 'search' && back}
          {mode.id === 'scan' && <ScanTab onPick={setPicked} />}
          {mode.id === 'ai' && !aiEnabled && (
            <MascotSays mood="sleepy" size={72} bounce={false}>
              Die KI ist noch nicht eingerichtet. Trag deinen <strong>DEEPSEEK_API_KEY</strong> ein und starte den Server neu.
            </MascotSays>
          )}
          {mode.id === 'ai' && aiEnabled && (
            <AiTab setMeal={setMeal} onAddMany={save} initialText={mode.text} initialPhoto={mode.photo} autoListen={mode.voice} />
          )}
          {mode.id === 'manual' && <ManualTab onAdd={(e) => save([e])} />}
        </>
      )}
      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          <button onClick={undo}>Rückgängig</button>
        </div>
      )}
    </Sheet>
  );
}

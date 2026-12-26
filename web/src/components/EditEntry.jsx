import { useState } from 'react';
import { api } from '../api.js';
import { MEALS, fmt, scale } from '../util.js';
import NumberInput from './NumberInput.jsx';
import Sheet from './Sheet.jsx';

export default function EditEntry({ entry, onClose, onChanged }) {
  const per100 = entry.kcal_100 != null;
  const [meal, setMeal] = useState(entry.meal);
  const [grams, setGrams] = useState(entry.amount_g ?? '');
  const [vals, setVals] = useState({ kcal: entry.kcal, protein: entry.protein, carbs: entry.carbs, fat: entry.fat });
  const [error, setError] = useState(null);

  // Menge unverändert: gespeicherte Werte behalten, Umrechnen über 100 g würde sie runden
  const computed = per100 && Number(grams) > 0 && Number(grams) !== entry.amount_g ? scale(entry, Number(grams)) : vals;

  async function save() {
    try {
      await api.patch(`/entries/${entry.id}`, { meal, amount_g: Number(grams) || null, ...computed });
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove() {
    try {
      await api.del(`/entries/${entry.id}`);
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  const setV = (k) => (v) => setVals({ ...vals, [k]: v });

  return (
    <Sheet title={entry.name} onClose={onClose}>
      {entry.brand && <p className="muted">{entry.brand}</p>}
      <div className="chips meal-select">
        {MEALS.map((m) => (
          <button key={m.id} className={`chip ${meal === m.id ? 'active' : ''}`} onClick={() => setMeal(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      <label className="field">
        Menge (g/ml)
        <NumberInput thousands value={grams} onChange={setGrams} />
      </label>
      {per100 ? (
        <div className="totals-line">
          <strong>{fmt(computed.kcal)} kcal</strong>
          <span className="muted">
            E {fmt(computed.protein, 1)} g · K {fmt(computed.carbs, 1)} g · F {fmt(computed.fat, 1)} g
          </span>
        </div>
      ) : (
        <div className="grid2">
          <label className="field">
            Kalorien
            <NumberInput thousands value={vals.kcal} onChange={setV('kcal')} />
          </label>
          <label className="field">
            Eiweiß (g)
            <NumberInput value={vals.protein} onChange={setV('protein')} />
          </label>
          <label className="field">
            Kohlenhydrate (g)
            <NumberInput value={vals.carbs} onChange={setV('carbs')} />
          </label>
          <label className="field">
            Fett (g)
            <NumberInput value={vals.fat} onChange={setV('fat')} />
          </label>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <button className="primary wide" onClick={save} disabled={per100 && entry.amount_g > 0 && !(Number(grams) > 0)}>
        Speichern
      </button>
      <button className="danger wide" onClick={remove}>
        Löschen
      </button>
    </Sheet>
  );
}

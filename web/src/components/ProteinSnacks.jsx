import { useState } from 'react';
import { api } from '../api.js';
import { fmt, scale } from '../util.js';
import { PROTEIN_SNACKS } from '../gym.js';
import Sheet from './Sheet.jsx';
import { MascotSays } from './Mascot.jsx';

/** Eiweißreiche Supermarkt-Snacks, mit einem Tipp als Snack eintragen */
export default function ProteinSnacks({ date, onClose, onAdded }) {
  const [added, setAdded] = useState(null);
  const [error, setError] = useState(null);

  async function add(s) {
    try {
      await api.post('/entries', {
        date,
        meal: 'snack',
        name: s.name,
        amount_g: s.portion,
        kcal_100: s.kcal_100,
        protein_100: s.protein_100,
        carbs_100: s.carbs_100,
        fat_100: s.fat_100,
        ...scale(s, s.portion),
      });
      setAdded(s.name);
      setError(null);
      onAdded?.();
    } catch (err) {
      setError(err.message);
    }
  }

  // nach Eiweiß pro 100 kcal sortiert: am meisten Eiweiß fürs Geld (Kalorien)
  const list = [...PROTEIN_SNACKS].sort((a, b) => b.protein_100 / b.kcal_100 - a.protein_100 / a.kcal_100);

  return (
    <Sheet title="Protein-Snacks aus dem Supermarkt" onClose={onClose}>
      <MascotSays mood={added ? 'proud' : 'happy'} size={60} bounce={false}>
        {added ? `${added} ist in deinen Snacks gelandet. Mampf! 💪` : 'Meine Lieblinge mit viel Eiweiß. Tipp drauf, dann trag ich es als Snack ein.'}
      </MascotSays>
      {error && <p className="error">{error}</p>}
      <ul className="list">
        {list.map((s) => {
          const v = scale(s, s.portion);
          return (
            <li key={s.name}>
              <button onClick={() => add(s)}>
                <span className="entry-main">
                  <span className="entry-name">{s.name}</span>
                  <span className="muted small">
                    {s.portionLabel} ({fmt(s.portion)} g) · {fmt(v.kcal)} kcal
                  </span>
                </span>
                <strong className="snack-protein">{fmt(v.protein)} g Eiweiß</strong>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="muted small">Richtwerte, je nach Marke etwas anders. Du kannst den Eintrag danach im Tagebuch anpassen.</p>
    </Sheet>
  );
}

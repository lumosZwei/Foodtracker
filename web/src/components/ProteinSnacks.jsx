import { useState } from 'react';
import { api } from '../api.js';
import { fmt, once, scale } from '../util.js';
import Sheet from './Sheet.jsx';
import { MascotSays } from './Mascot.jsx';

// Eiweißreiche Snacks aus dem Supermarkt. Richtwerte pro 100 g, je nach Marke leicht anders.
const PROTEIN_SNACKS = [
  { name: 'Skyr natur', portion: 150, portionLabel: '1/3 Becher', kcal_100: 63, protein_100: 11, carbs_100: 4, fat_100: 0.2 },
  { name: 'Magerquark', portion: 250, portionLabel: '1 Becher', kcal_100: 67, protein_100: 12, carbs_100: 4, fat_100: 0.3 },
  { name: 'Harzer Käse', portion: 100, portionLabel: '1/2 Rolle', kcal_100: 113, protein_100: 27, carbs_100: 0, fat_100: 0.5 },
  { name: 'Hüttenkäse', portion: 200, portionLabel: '1 Becher', kcal_100: 98, protein_100: 12.5, carbs_100: 3, fat_100: 4.3 },
  { name: 'Thunfisch im eigenen Saft', portion: 150, portionLabel: '1 Dose', kcal_100: 110, protein_100: 26, carbs_100: 0, fat_100: 1 },
  { name: 'Hähnchenbrust-Aufschnitt', portion: 100, portionLabel: '1 Packung', kcal_100: 105, protein_100: 21, carbs_100: 1.5, fat_100: 1.5 },
  { name: 'Beef Jerky', portion: 25, portionLabel: '1 Tütchen', kcal_100: 260, protein_100: 45, carbs_100: 9, fat_100: 4 },
  { name: 'Protein-Pudding', portion: 200, portionLabel: '1 Becher', kcal_100: 75, protein_100: 10, carbs_100: 6, fat_100: 1.5 },
  { name: 'Protein-Milchdrink', portion: 330, portionLabel: '1 Flasche', kcal_100: 60, protein_100: 8, carbs_100: 4.5, fat_100: 1 },
  { name: 'Proteinriegel', portion: 45, portionLabel: '1 Riegel', kcal_100: 370, protein_100: 33, carbs_100: 30, fat_100: 12 },
  { name: 'Eier, gekocht', portion: 120, portionLabel: '2 Eier', kcal_100: 155, protein_100: 13, carbs_100: 1, fat_100: 11 },
  { name: 'Edamame (TK)', portion: 150, portionLabel: '1/3 Beutel', kcal_100: 125, protein_100: 12, carbs_100: 6, fat_100: 5 },
  { name: 'Geröstete Erdnüsse', portion: 30, portionLabel: '1 Handvoll', kcal_100: 600, protein_100: 27, carbs_100: 12, fat_100: 48 },
];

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
        {added ? `${added} ist in deinen Snacks gelandet. Mampf!` : 'Meine Lieblinge mit viel Eiweiß. Tipp drauf, dann trag ich es als Snack ein.'}
      </MascotSays>
      {error && <p className="error">{error}</p>}
      <ul className="list">
        {list.map((s) => {
          const v = scale(s, s.portion);
          return (
            <li key={s.name}>
              <button onClick={() => once(`snack:${s.name}`, () => add(s))}>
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

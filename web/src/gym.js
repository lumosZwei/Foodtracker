// Vorschläge für den Gym-Tracker. Aktivitäten spiegeln ACTIVITY_MET im Server.
export const EXERCISES = [
  'Bankdrücken', 'Kniebeuge', 'Kreuzheben', 'Schulterdrücken', 'Rudern', 'Klimmzüge', 'Latziehen', 'Dips',
  'Beinpresse', 'Ausfallschritte', 'Bizepscurls', 'Trizepsdrücken', 'Seitheben', 'Hip Thrust', 'Wadenheben', 'Liegestütze',
];

export const ACTIVITIES = [
  { id: 'strength', label: 'Krafttraining', icon: '🏋️' },
  { id: 'running', label: 'Laufen', icon: '🏃' },
  { id: 'cycling', label: 'Radfahren', icon: '🚴' },
  { id: 'swimming', label: 'Schwimmen', icon: '🏊' },
  { id: 'hiit', label: 'HIIT / Zirkel', icon: '🔥' },
  { id: 'walking', label: 'Spazieren', icon: '🚶' },
  { id: 'yoga', label: 'Yoga / Dehnen', icon: '🧘' },
  { id: 'other', label: 'Sonstiges', icon: '⭐' },
];

export const activityOf = (id) => ACTIVITIES.find((a) => a.id === id) ?? ACTIVITIES.at(-1);

// Eiweißreiche Snacks aus dem Supermarkt. Richtwerte pro 100 g, je nach Marke leicht anders.
export const PROTEIN_SNACKS = [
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

// Kohlenhydrate am Tag vor dem Training, g pro kg Körpergewicht.
// Burke et al. 2011 (J Sports Sci 29 Suppl 1): 5–7 g/kg bei ~1 Std. Training, 10–12 g/kg Carb-Loading vor >90 Min.
// Kraftsport: Slater & Phillips 2011 (4–7 g/kg).
export const CARB_PLANS = [
  { id: 'short', label: 'Kraft / bis 1 Std.', gkg: 5, why: 'Für eine normale Einheit füllen sich deine Speicher damit über Nacht wieder auf. Mehr bringt nichts.', ideas: '1 Teller Nudeln ≈ 90 g · 2 Scheiben Brot ≈ 40 g · 1 Banane ≈ 25 g' },
  { id: 'mid', label: 'Ausdauer 1–1,5 Std.', gkg: 7, why: 'Damit sind deine Speicher für eine längere Einheit gut gefüllt.', ideas: '1 großer Teller Reis ≈ 110 g · 100 g Haferflocken ≈ 60 g · 2 Bananen ≈ 50 g' },
  { id: 'long', label: 'Ausdauer über 1,5 Std.', gkg: 10, why: 'Das ist Carb-Loading. Es lohnt sich nur bei langen Einheiten, am besten schon ab vorgestern.', ideas: 'Viele kleine Portionen: Nudeln, Reis, Brot, Saft. Wenig Fett und Ballaststoffe, damit es nicht zu viel wird.' },
];

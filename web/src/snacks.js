// Eiweißreiche Snacks aus dem deutschen Supermarkt. Richtwerte pro 100 g/ml, je nach Marke leicht anders.
const s = (name, hint, kcal_100, protein_100, carbs_100, fat_100, serving_g, serving_label) => ({
  name, hint, kcal_100, protein_100, carbs_100, fat_100, serving_g, serving_label, source: 'manual',
});

export const PROTEIN_SNACKS = [
  s('Harzer Käse', 'Kühlregal Käse, fast ohne Fett', 120, 28, 0, 0.6, 50, '½ Rolle (50 g)'),
  s('Thunfisch im eigenen Saft', 'Konserven, direkt aus der Dose', 110, 26, 0, 0.8, 130, '1 Dose (130 g)'),
  s('Hähnchenbrust-Aufschnitt', 'Wursttheke oder Kühlregal', 100, 21, 1.5, 1.5, 80, '1 Packung (80 g)'),
  s('Magerquark', 'Mit Beeren oder Zimt', 67, 12, 4, 0.3, 250, '1 Becher (250 g)'),
  s('Skyr natur', 'Isländischer Joghurt, sehr cremig', 63, 11, 4, 0.2, 150, '1 Portion (150 g)'),
  s('High-Protein-Pudding', 'Kühlregal bei den Desserts', 75, 10, 6, 1.4, 200, '1 Becher (200 g)'),
  s('High-Protein-Drink', 'Milchmischgetränk, z. B. Schoko', 62, 8, 5, 0.6, 330, '1 Flasche (330 ml)'),
  s('Körniger Frischkäse', 'Hüttenkäse, gut mit Gurke', 98, 12.5, 2.6, 4.3, 200, '1 Becher (200 g)'),
  s('Beef Jerky', 'Snackregal, praktisch für unterwegs', 260, 40, 12, 4, 25, '1 Tüte (25 g)'),
  s('Proteinriegel', 'Kassenbereich oder Sportregal', 350, 33, 30, 10, 45, '1 Riegel (45 g)'),
  s('Mozzarella light', 'Mit Tomate als schneller Teller', 160, 19, 1, 9, 125, '1 Kugel (125 g)'),
  s('Edamame', 'Tiefkühlregal, kurz kochen und salzen', 120, 11, 6, 5, 100, '1 Schale (100 g)'),
  s('Eier, gekocht', 'Oft fertig gekocht bei den Eiern', 155, 13, 1, 11, 60, '1 Ei (60 g)'),
  s('Geröstete Kichererbsen', 'Snackregal, knusprig', 390, 20, 48, 10, 30, '1 Handvoll (30 g)'),
]
  .map((x) => ({ ...x, per100kcal: Math.round((x.protein_100 / x.kcal_100) * 1000) / 10 }))
  .sort((a, b) => b.per100kcal - a.per100kcal);

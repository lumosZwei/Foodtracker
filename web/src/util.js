export const MEALS = [
  { id: 'breakfast', label: 'Frühstück', icon: '☀️' },
  { id: 'lunch', label: 'Mittagessen', icon: '🍲' },
  { id: 'dinner', label: 'Abendessen', icon: '🌙' },
  { id: 'snack', label: 'Snacks', icon: '🍎' },
];

export const mealLabel = (id) => MEALS.find((m) => m.id === id)?.label ?? id;

export function isoDate(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

export function formatDay(iso) {
  const today = isoDate();
  if (iso === today) return 'Heute';
  if (iso === addDays(today, -1)) return 'Gestern';
  if (iso === addDays(today, 1)) return 'Morgen';
  return new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Vorschlag für die Mahlzeit nach Uhrzeit */
export function mealForNow() {
  const h = new Date().getHours();
  if (h < 10) return 'breakfast';
  if (h < 15) return 'lunch';
  if (h >= 17 && h < 22) return 'dinner';
  return 'snack';
}

export const fmt = (n, digits = 0) =>
  (Number(n) || 0).toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** Nährwerte für eine Menge aus Werten pro 100 g berechnen */
export function scale(food, grams) {
  const f = grams / 100;
  return {
    kcal: Math.round((food.kcal_100 || 0) * f),
    protein: Math.round((food.protein_100 || 0) * f * 10) / 10,
    carbs: Math.round((food.carbs_100 || 0) * f * 10) / 10,
    fat: Math.round((food.fat_100 || 0) * f * 10) / 10,
  };
}

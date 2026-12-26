export const MEALS = [
  { id: 'breakfast', label: 'Frühstück' },
  { id: 'lunch', label: 'Mittagessen' },
  { id: 'dinner', label: 'Abendessen' },
  { id: 'snack', label: 'Snacks' },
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

export const fmt = (n, digits = 0) =>
  (Number(n) || 0).toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** Getippte Zahl als Text mit Punkt: "78,5" -> "78.5". Alles andere fliegt raus, bei `whole` auch Punkt und Komma. */
export const numText = (raw, whole = false) =>
  whole ? raw.replace(/\D/g, '') : raw.replace(/,/g, '.').replace(/[^\d.]/g, '').replace(/(\..*)\./, '$1');

/** Für kcal und Gramm: "1.200" ist hier 1200, denn drei Nachkommastellen ergeben dort keinen Sinn. */
export const thousandsText = (raw) => numText(raw.replace(/^([1-9]\d{0,2})[.,](\d{3})$/, '$1$2'));

const running = new Set();
/** Doppeltipp abfangen: dieselbe Aktion läuft erst 500 ms nach ihrem Ende wieder. */
export async function once(key, fn) {
  if (running.has(key)) return;
  running.add(key);
  try {
    await fn();
  } finally {
    setTimeout(() => running.delete(key), 500);
  }
}

/** Menge eines KI-Vorschlags ändern. Rechnet immer von der ersten Schätzung aus, damit Löschen und Neutippen nichts verfälscht. */
export function rescale(item, value) {
  const base = item.base ?? item;
  const f = base.amount_g > 0 && value !== '' ? Number(value) / base.amount_g : 1;
  const r1 = (v) => Math.round(v * f * 10) / 10;
  return { ...item, base, amount_g: value, kcal: Math.round(base.kcal * f), protein: r1(base.protein), carbs: r1(base.carbs), fat: r1(base.fat) };
}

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

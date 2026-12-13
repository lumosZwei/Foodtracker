export const ACTIVITY = {
  sedentary: 1.2,   // Bürojob, kaum Bewegung
  light: 1.375,     // 1–3x Sport pro Woche
  moderate: 1.55,   // 3–5x Sport pro Woche
  active: 1.725,    // 6–7x Sport pro Woche
  very_active: 1.9, // körperliche Arbeit + Sport
};

// kcal pro Tag Abweichung vom Erhaltungsbedarf
export const GOALS = {
  lose_fast: -750,
  lose: -500,
  maintain: 0,
  gain: 300,
};

export const DEFAULT_PROFILE = {
  sex: 'male',
  age: 30,
  heightCm: 180,
  weightKg: 80,
  activity: 'light',
  goal: 'lose',
  kcalOverride: null,
  // Makroverteilung in Prozent der Kalorien
  macros: { protein: 30, carbs: 40, fat: 30 },
};

/** Grundumsatz nach Mifflin-St Jeor */
export function bmr({ sex, age, heightCm, weightKg }) {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return sex === 'female' ? base - 161 : base + 5;
}

export function computeTargets(profile) {
  const p = { ...DEFAULT_PROFILE, ...profile };
  const tdee = bmr(p) * (ACTIVITY[p.activity] ?? ACTIVITY.light);
  const minKcal = p.sex === 'female' ? 1200 : 1500;
  const auto = Math.max(minKcal, tdee + (GOALS[p.goal] ?? 0));
  const kcal = Math.round(p.kcalOverride || auto);
  const m = p.macros ?? DEFAULT_PROFILE.macros;
  return {
    bmr: Math.round(bmr(p)),
    tdee: Math.round(tdee),
    kcal,
    protein: Math.round((kcal * m.protein) / 100 / 4),
    carbs: Math.round((kcal * m.carbs) / 100 / 4),
    fat: Math.round((kcal * m.fat) / 100 / 9),
    water: Math.round((p.weightKg * 35) / 250) * 250, // ml, Faustregel 35 ml je kg
  };
}

const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;

export function sumEntries(entries) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const e of entries) {
    t.kcal += e.kcal;
    t.protein += e.protein;
    t.carbs += e.carbs;
    t.fat += e.fat;
  }
  return { kcal: Math.round(t.kcal), protein: r1(t.protein), carbs: r1(t.carbs), fat: r1(t.fat) };
}

export { r1 };

// Was Krümel je nach Tagesstand sagt. Liefert { mood, text }.
const pick = (list, seed) => list[seed % list.length];

export function mascotMessage({ totals, targets, entries, isToday, trained = false, hour = new Date().getHours(), seed = new Date().getDate() }) {
  const kcal = totals.kcal;
  const goal = targets.kcal;
  const ratio = goal ? kcal / goal : 0;
  const proteinOk = totals.protein >= targets.protein * 0.9;

  if (!entries.length) {
    if (!isToday) return { mood: 'sleepy', text: 'Für diesen Tag hab ich nichts in meinen Backen gespeichert.' };
    if (hour >= 22 || hour < 5) return { mood: 'sleepy', text: 'Gähn… noch nichts eingetragen. Schnell noch nachholen?' };
    if (hour < 11) return { mood: 'normal', text: pick(['Guten Morgen! Was gab’s zum Frühstück?', 'Moin! Ich hab Hunger auf Daten. Was hast du gegessen?'], seed) };
    return { mood: 'normal', text: 'Hallo! Erzähl mir, was du heute gegessen hast. Ich rechne mit.' };
  }
  if (trained && !proteinOk && ratio < 1.1) {
    const missing = Math.round(targets.protein - totals.protein);
    return { mood: 'happy', text: `Trainingstag! 💪 Dir fehlen noch ${missing} g Eiweiß. Skyr, Quark oder Harzer Käse helfen deinen Muskeln.` };
  }
  if (ratio > 1.1) return { mood: 'wow', text: pick(['Huch, ein bisschen drüber! Morgen ist ein neuer Tag.', 'Oha, heute war ein Festmahl! Kein Stress, das gleicht sich aus.'], seed) };
  if (ratio >= 0.9) {
    return { mood: 'proud', text: proteinOk ? 'Volltreffer! Kalorien und Eiweiß passen perfekt. 🎉' : 'Ziel erreicht! Super gemacht! 🎉' };
  }
  if (ratio >= 0.6) return { mood: 'happy', text: `Läuft! Noch ${Math.round(goal - kcal)} kcal bis zu deinem Ziel.` };
  if (!proteinOk && ratio > 0.3) return { mood: 'happy', text: 'Guter Start! Denk an etwas Eiweiß, z. B. Quark, Eier oder Linsen.' };
  return { mood: 'happy', text: pick(['Schön, dass du dabei bist! Weiter so.', 'Mampf! Gut eingetragen.', 'Jeder Bissen zählt. Du machst das toll!'], seed) };
}

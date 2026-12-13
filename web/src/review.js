// Krümels Wochenrückblick: die letzten 7 Tage im Vergleich zum Ziel und zur Woche davor.
// days: [{ date, kcal, protein, burned }] (nur Tage mit Einträgen), today: YYYY-MM-DD
import { addDays } from './util.js';

const avg = (list, k) => (list.length ? list.reduce((s, d) => s + d[k], 0) / list.length : 0);

export function weeklyReview(days, targets, today) {
  const from = addDays(today, -6);
  const prevFrom = addDays(today, -13);
  const week = days.filter((d) => d.date >= from && d.date <= today && d.kcal > 0);
  const prev = days.filter((d) => d.date >= prevFrom && d.date < from && d.kcal > 0);

  if (!week.length) return { mood: 'sleepy', lines: ['Diese Woche ist mein Vorratslager leer. Trag ein paar Mahlzeiten ein, dann gibt’s nächste Woche einen Rückblick!'] };

  const kcal = avg(week, 'kcal');
  const onTarget = week.filter((d) => Math.abs(d.kcal - (targets.kcal + (d.burned || 0))) <= targets.kcal * 0.1).length;
  const proteinDays = week.filter((d) => d.protein >= targets.protein * 0.9).length;
  const lines = [`Du hast an ${week.length} von 7 Tagen eingetragen${week.length === 7 ? ', jeden Tag! 🌰' : '.'}`];
  lines.push(`Im Schnitt ${Math.round(kcal)} kcal am Tag, dein Ziel sind ${targets.kcal}. ${onTarget} ${onTarget === 1 ? 'Tag lag' : 'Tage lagen'} im grünen Bereich.`);
  lines.push(proteinDays >= 5 ? `Eiweiß-Profi: An ${proteinDays} Tagen hast du dein Eiweißziel geschafft! 💪` : `Eiweißziel an ${proteinDays} ${proteinDays === 1 ? 'Tag' : 'Tagen'} geschafft. Ein Skyr oder Harzer am Nachmittag hilft.`);
  if (prev.length) {
    const diff = Math.round(kcal - avg(prev, 'kcal'));
    if (Math.abs(diff) >= 50) lines.push(`Das sind ${Math.abs(diff)} kcal ${diff < 0 ? 'weniger' : 'mehr'} pro Tag als letzte Woche.`);
  }
  const mood = onTarget >= 4 || proteinDays >= 5 ? 'proud' : week.length >= 4 ? 'happy' : 'normal';
  return { mood, lines };
}

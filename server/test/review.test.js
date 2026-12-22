import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklyReview } from '../../web/src/review.js';

test('Wochenrückblick zählt Tage, Ziel und Vergleich zur Vorwoche', () => {
  const t = { kcal: 2000, protein: 120 };
  const days = [
    { date: '2026-12-01', kcal: 2600, protein: 80 }, // Vorwoche
    { date: '2026-12-08', kcal: 2000, protein: 130 },
    { date: '2026-12-10', kcal: 1950, protein: 125 },
    { date: '2026-12-13', kcal: 2500, protein: 60 },
  ];
  const r = weeklyReview(days, t, '2026-12-13');
  assert.match(r.lines[0], /3 von 7/);
  assert.match(r.lines[1], /2150 kcal.*2 Tage/);
  assert.match(r.lines[2], /an 2 Tagen/);
  assert.match(r.lines[3], /450 kcal weniger/);
  assert.equal(weeklyReview([], t, '2026-12-13').mood, 'sleepy');
});

test('Wochenrückblick rechnet aktive Kalorien zum Ziel', () => {
  // 2500 gegessen, 500 aktiv verbrannt: wie im Tagebuch im Ziel
  const r = weeklyReview([{ date: '2026-12-13', kcal: 2500, protein: 0, burned: 500 }], { kcal: 2000, protein: 120 }, '2026-12-13');
  assert.match(r.lines[1], /1 Tag lag/);
});

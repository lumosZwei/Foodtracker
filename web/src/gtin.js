/** Prüft die Prüfziffer einer EAN-8/EAN-13 (GTIN). Halb gelesene Barcodes fallen hier durch. */
export function validGtin(code) {
  if (!/^(\d{8}|\d{13})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop();
  // Von rechts gezählt: abwechselnd Gewicht 3 und 1
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

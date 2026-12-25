import { numText } from '../util.js';

/**
 * Zahlenfeld für Handys. Bewusst nicht type="number": das verschluckt je nach Browsersprache das Komma (aus 78,5 wird 785).
 * onChange bekommt den Text mit Punkt ("78.5"). inputMode="numeric" lässt nur ganze Zahlen zu.
 */
export default function NumberInput({ value, onChange, inputMode = 'decimal', ...rest }) {
  return (
    <input
      type="text"
      inputMode={inputMode}
      autoComplete="off"
      value={String(value ?? '').replace('.', ',')}
      onChange={(e) => onChange(numText(e.target.value, inputMode === 'numeric'))}
      onFocus={(e) => e.target.select()} // Tippen ersetzt den alten Wert, statt ihn zu verlängern
      {...rest}
    />
  );
}

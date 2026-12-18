import { useEffect, useState } from 'react';
import { api } from '../api.js';

const fmtTime = (t) => new Date(`${t.replace(' ', 'T')}Z`).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });

/** Schlüssel und Anleitung für den Apple-Health-Kurzbefehl */
export default function HealthSync() {
  const [info, setInfo] = useState(null);
  const [key, setKey] = useState(null); // nur direkt nach dem Erzeugen bekannt
  const [error, setError] = useState(null);
  const url = `${window.location.origin}/api/health/sync`;

  useEffect(() => {
    api.get('/health/key').then(setInfo, (err) => setError(err.message));
  }, []);

  async function create() {
    if (info?.exists && !window.confirm('Neuen Schlüssel erzeugen? Der alte hört sofort auf zu funktionieren.')) return;
    try {
      const r = await api.post('/health/key');
      setKey(r.key);
      setInfo({ ...info, exists: true });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <details>
      <summary>❤️ Apple Health verbinden</summary>
      <p className="muted small">
        Ein iPhone-Kurzbefehl schickt einmal am Tag Schritte, aktive Kalorien und dein Gewicht an Bissen. Die aktiven Kalorien
        erhöhen dein Tagesziel. Der Schlüssel gehört nur zu deinem Konto.
      </p>
      {info?.lastSync && <p className="small">Zuletzt empfangen: {fmtTime(info.lastSync)}</p>}
      {key ? (
        <>
          <p className="small">
            <strong>Dein Schlüssel</strong> (wird nur jetzt angezeigt):
          </p>
          <input readOnly value={key} onFocus={(e) => e.target.select()} aria-label="Health-Schlüssel" />
          <button className="secondary wide" onClick={() => navigator.clipboard?.writeText(key)}>
            Schlüssel kopieren
          </button>
        </>
      ) : (
        <button className="secondary wide" onClick={create}>
          {info?.exists ? 'Neuen Schlüssel erzeugen' : 'Schlüssel erzeugen'}
        </button>
      )}
      {error && <p className="error">{error}</p>}
      <p className="small">
        <strong>Adresse:</strong>
      </p>
      <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Adresse für den Kurzbefehl" />
      <ol className="small">
        <li>Kurzbefehle-App öffnen, mit + einen neuen Kurzbefehl anlegen.</li>
        <li>
          Aktion <em>Health-Beispiele suchen</em>: Typ <em>Schritte</em>, Startdatum <em>ist heute</em>. Danach <em>Statistik berechnen</em>:
          <em> Summe</em>.
        </li>
        <li>
          Dasselbe noch mal mit Typ <em>Aktive Energie</em> und <em>Summe</em>.
        </li>
        <li>
          Optional fürs Gewicht: <em>Health-Beispiele suchen</em>, Typ <em>Gewicht</em>, Startdatum <em>ist heute</em>, Limit 1.
        </li>
        <li>
          <em>Datum formatieren</em>: <em>Aktuelles Datum</em>, Format <em>Eigenes</em>, <code>yyyy-MM-dd</code>.
        </li>
        <li>
          <em>Inhalte von URL abrufen</em> mit der Adresse oben. Methode <em>POST</em>, Header <code>Authorization</code> mit dem Wert{' '}
          <code>Bearer</code>, Leerzeichen, dein Schlüssel. Anforderungstext <em>JSON</em> mit den Feldern <code>date</code> (Text:
          formatiertes Datum), <code>steps</code>, <code>activeKcal</code> und <code>weightKg</code> (jeweils Zahl: die Ergebnisse von
          oben).
        </li>
        <li>Einmal von Hand starten und Health erlauben. Die Antwort zeigt, was gespeichert wurde.</li>
        <li>
          Unter <em>Automation</em> eine neue <em>Tageszeit</em>-Automation anlegen, z. B. täglich 21 Uhr, <em>Sofort ausführen</em>, die diesen
          Kurzbefehl startet.
        </li>
      </ol>
      <p className="muted small">Das iPhone schickt nur, wenn es zu der Zeit entsperrt ist. Sonst kommen die Daten beim nächsten Lauf.</p>
    </details>
  );
}

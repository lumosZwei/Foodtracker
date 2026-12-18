import { useCallback, useEffect, useRef, useState } from 'react';

// Spracherkennung über die Web Speech API des Browsers (kostenlos, kein Server nötig).
// Unterstützt von Chrome/Edge (Desktop + Android) und Safari (iOS/macOS). Firefox kann es nicht.
const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export const speechSupported = !!Recognition;

// Nach so viel Stille wird die Aufnahme automatisch beendet
const SILENCE_MS = 2200;
// Bis zum ersten erkannten Wort warten wir länger: Chrome liefert das erste Ergebnis oft erst nach 1–3 s
const FIRST_WORD_MS = 8000;
// Spätestens nach dieser Zeit ist Schluss
const MAX_MS = 30000;

const ERRORS = {
  'not-allowed': 'Mikrofon-Zugriff verweigert. Klick auf das Schloss-Symbol in der Adresszeile und erlaube das Mikrofon.',
  'service-not-allowed': 'Spracherkennung ist in diesem Browser blockiert.',
  'no-speech': 'Ich hab nichts gehört. Versuch es nochmal!',
  'audio-capture': 'Kein Mikrofon gefunden.',
  network:
    'Der Spracherkennungs-Dienst des Browsers ist nicht erreichbar. In eingebetteten Browsern (z. B. App-Fenstern) und manchen Chromium-Varianten fehlt er. Öffne die App in Google Chrome oder Safari, oder diktiere über die Tastatur (Mac: zweimal Fn drücken).',
  'language-not-supported': 'Deutsch wird von der Spracherkennung dieses Browsers nicht unterstützt.',
};

/**
 * Baut den Text aus allen Ergebnissen neu auf. Manche Browser (v. a. Chrome auf Android)
 * liefern jedes Teilergebnis kumulativ, also "Käse", "Käsebrot", "Käsebrot mit Käse".
 * Ein Teil, der mit dem vorherigen beginnt, ersetzt diesen deshalb statt ihn zu verdoppeln.
 */
export function buildTranscript(results) {
  const finals = [];
  let interim = '';
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const t = (r[0]?.transcript || '').trim();
    if (!t) continue;
    if (r.isFinal) {
      const prev = finals.at(-1);
      if (prev && t.toLowerCase().startsWith(prev.toLowerCase())) finals[finals.length - 1] = t;
      else if (!prev || !prev.toLowerCase().endsWith(t.toLowerCase())) finals.push(t);
    } else {
      interim = t;
    }
  }
  const final = finals.join(' ');
  if (interim && final && interim.toLowerCase().startsWith(final.toLowerCase())) {
    return { final, full: interim };
  }
  return { final, full: [final, interim].filter(Boolean).join(' ') };
}

/**
 * @param {object} opts
 * @param {(text: string) => void} opts.onFinal  wird mit dem fertigen Text aufgerufen, wenn das Sprechen endet
 */
export function useSpeech({ onFinal, lang = 'de-DE' } = {}) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState(null);
  const recRef = useRef(null);
  const textRef = useRef('');
  const timers = useRef({});
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  const clearTimers = () => {
    clearTimeout(timers.current.silence);
    clearTimeout(timers.current.max);
  };

  const stop = useCallback(() => {
    clearTimers();
    recRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    if (!Recognition) {
      setError('Dein Browser kann keine Spracherkennung. Nutze Chrome, Edge oder Safari, oder das Mikrofon deiner Handy-Tastatur.');
      return;
    }
    if (recRef.current) return; // läuft schon
    const rec = new Recognition();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = true; // nicht bei der ersten kurzen Pause abbrechen, wir beenden selbst nach Stille
    rec.maxAlternatives = 1;
    textRef.current = '';
    setTranscript('');
    setError(null);

    const armSilence = (ms = SILENCE_MS) => {
      clearTimeout(timers.current.silence);
      timers.current.silence = setTimeout(() => rec.stop(), ms);
    };

    let startedAt = 0;
    let lastError = null;
    rec.onstart = () => {
      startedAt = Date.now();
      armSilence(FIRST_WORD_MS);
      timers.current.max = setTimeout(() => rec.stop(), MAX_MS);
    };
    rec.onresult = (e) => {
      const { final, full } = buildTranscript(e.results);
      // Zwischenergebnisse zählen auch, falls der Browser beim Stoppen nichts mehr finalisiert
      textRef.current = full || final;
      setTranscript(full);
      armSilence();
    };
    rec.onerror = (e) => {
      lastError = e.error;
      console.warn('[Bissen] Spracherkennung-Fehler:', e.error, e.message);
      if (e.error === 'aborted') return;
      if (e.error === 'no-speech' && textRef.current) return;
      setError(ERRORS[e.error] || `Spracherkennung fehlgeschlagen (${e.error}).`);
    };
    rec.onend = () => {
      // Abgebrochene Aufnahme (z. B. doppelt gemountet im StrictMode) darf die laufende nicht stoppen
      if (recRef.current !== rec) return;
      clearTimers();
      setListening(false);
      recRef.current = null;
      const text = textRef.current.trim();
      if (text) onFinalRef.current?.(text);
      else if (!lastError && (!startedAt || Date.now() - startedAt < 1500)) {
        // Browser hat sofort und ohne Fehler aufgehört: typisch für Browser ohne funktionierende Spracherkennung
        setError(
          'Die Aufnahme wurde vom Browser sofort beendet. Das passiert z. B. in eingebetteten Browsern oder Chromium-Varianten ohne Google-Spracherkennung. Öffne die App in Google Chrome oder Safari, oder diktiere über die Tastatur (Mac: zweimal Fn drücken).'
        );
      }
    };

    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
      navigator.vibrate?.(30);
    } catch (err) {
      recRef.current = null;
      setError(`Mikrofon konnte nicht starten: ${err.message}`);
    }
  }, [lang]);

  useEffect(
    () => () => {
      clearTimers();
      const rec = recRef.current;
      recRef.current = null; // onend soll nach dem Schließen nichts mehr auslösen
      rec?.abort();
    },
    []
  );

  return { supported: speechSupported, listening, transcript, error, start, stop };
}

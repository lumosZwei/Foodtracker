import { useCallback, useEffect, useRef, useState } from 'react';

// Spracherkennung über die Web Speech API des Browsers (kostenlos, kein Server nötig).
// Unterstützt von Chrome/Edge (Desktop + Android) und Safari (iOS/macOS). Firefox kann es nicht.
const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export const speechSupported = !!Recognition;

const ERRORS = {
  'not-allowed': 'Mikrofon-Zugriff verweigert. Erlaube das Mikrofon in den Browser-Einstellungen.',
  'service-not-allowed': 'Spracherkennung ist in diesem Browser blockiert.',
  'no-speech': 'Ich hab nichts gehört. Versuch es nochmal!',
  'audio-capture': 'Kein Mikrofon gefunden.',
  network: 'Spracherkennung braucht eine Internetverbindung.',
};

/**
 * @param {object} opts
 * @param {(text: string) => void} opts.onFinal  wird mit dem fertigen Text aufgerufen, wenn das Sprechen endet
 */
export function useSpeech({ onFinal, lang = 'de-DE' } = {}) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState(null);
  const recRef = useRef(null);
  const finalRef = useRef('');
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  const stop = useCallback(() => recRef.current?.stop(), []);

  const start = useCallback(() => {
    if (!Recognition) {
      setError('Dein Browser kann keine Spracherkennung. Nutze das Mikrofon deiner Handy-Tastatur.');
      return;
    }
    recRef.current?.abort();
    const rec = new Recognition();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false; // endet automatisch nach einer Sprechpause
    rec.maxAlternatives = 1;
    finalRef.current = '';
    setTranscript('');
    setError(null);

    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalRef.current += r[0].transcript;
        else interim += r[0].transcript;
      }
      setTranscript((finalRef.current + interim).trim());
    };
    rec.onerror = (e) => {
      if (e.error !== 'aborted') setError(ERRORS[e.error] || `Spracherkennung fehlgeschlagen (${e.error}).`);
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
      const text = finalRef.current.trim();
      if (text) onFinalRef.current?.(text);
    };

    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
      navigator.vibrate?.(30);
    } catch (err) {
      setError(err.message);
    }
  }, [lang]);

  useEffect(() => () => recRef.current?.abort(), []);

  return { supported: speechSupported, listening, transcript, error, start, stop };
}

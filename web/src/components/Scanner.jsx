import { useEffect, useRef, useState } from 'react';
import { BarcodeDetector as ZXingDetector, prepareZXingModule } from 'barcode-detector/ponyfill';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { validGtin } from '../gtin.js';

// WASM-Datei selbst ausliefern statt vom CDN zu laden (funktioniert auch offline)
prepareZXingModule({
  overrides: {
    locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
  },
});

// Nur EAN: UPC-E wurde oft fälschlich aus Teilen eines langen Codes gelesen. UPC-A liest ZXing ohnehin als EAN-13.
const FORMATS = ['ean_13', 'ean_8'];
const CONFIRM = 3; // so oft muss derselbe Code hintereinander erkannt werden

async function createDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      if (FORMATS.some((f) => supported.includes(f))) return new window.BarcodeDetector({ formats: FORMATS });
    } catch {
      /* auf ZXing ausweichen */
    }
  }
  return new ZXingDetector({ formats: FORMATS });
}

export default function Scanner({ onDetected }) {
  const videoRef = useRef(null);
  const [error, setError] = useState(null);
  const [manual, setManual] = useState('');
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  useEffect(() => {
    let stream;
    let stopped = false;
    let timer;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (stopped) return stream.getTracks().forEach((t) => t.stop()); // schon geschlossen: Kamera wieder aus
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        const detector = await createDetector();
        let last = null;
        let hits = 0;
        const tick = async () => {
          if (stopped) return;
          try {
            if (video.readyState >= 2) {
              const codes = await detector.detect(video);
              const code = codes.find((c) => validGtin(c.rawValue))?.rawValue ?? null;
              hits = code && code === last ? hits + 1 : code ? 1 : 0;
              last = code;
              if (hits >= CONFIRM) {
                stopped = true;
                navigator.vibrate?.(60);
                onDetectedRef.current(code);
                return;
              }
            }
          } catch {
            /* einzelner Frame fehlgeschlagen */
          }
          timer = setTimeout(tick, 150);
        };
        tick();
      } catch (err) {
        setError(
          err.name === 'NotAllowedError'
            ? 'Kamerazugriff verweigert. Erlaube die Kamera in den Browser-Einstellungen.'
            : err.name === 'NotFoundError'
              ? 'Keine Kamera gefunden. Tipp den Barcode unten ein.'
              : `Kamera nicht verfügbar (${err.message}).${window.isSecureContext ? '' : ' Die Kamera braucht HTTPS.'}`
        );
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="scanner">
      {error ? <p className="error">{error}</p> : <video ref={videoRef} playsInline muted />}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          onDetected(manual);
        }}
      >
        <input inputMode="numeric" placeholder="Barcode eintippen" aria-label="Barcode" pattern="\d{6,14}" title="6 bis 14 Ziffern" required value={manual} onChange={(e) => setManual(e.target.value.replace(/\D/g, ''))} />
        <button className="secondary">Suchen</button>
      </form>
    </div>
  );
}

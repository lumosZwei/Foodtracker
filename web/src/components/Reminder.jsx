import { useEffect, useState } from 'react';
import { api } from '../api.js';

const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const keyBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Schalter für die Mittags-Erinnerung auf diesem Gerät */
export default function Reminder() {
  const [sub, setSub] = useState(undefined); // undefined = lädt, null = aus
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then(setSub, () => setSub(null));
  }, []);

  async function toggle(on) {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      if (on) {
        const permission = await Notification.requestPermission();
        if (permission === 'denied') throw new Error('Benachrichtigungen sind für Bissen blockiert. Erlaub sie in den Browser-Einstellungen.');
        if (permission !== 'granted') throw new Error('Dafür brauche ich deine Erlaubnis. Schalte die Erinnerung noch mal ein und wähl im Browser „Zulassen“.');
        const { publicKey } = await api.get('/push');
        const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
        await api.post('/push', { endpoint: s.endpoint, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
        setSub(s);
      } else if (sub) {
        await api.del('/push', { endpoint: sub.endpoint });
        await sub.unsubscribe();
        setSub(null);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <label className="toggle">
        <input type="checkbox" checked={!!sub} disabled={!supported || busy || sub === undefined} onChange={(e) => toggle(e.target.checked)} />
        <span>Erinnerung um 13 Uhr, wenn ich noch nichts eingetragen habe</span>
      </label>
      {!supported && (
        <p className="muted small">Dieses Gerät kann keine Benachrichtigungen. Auf dem iPhone geht es, wenn du Bissen zum Home-Bildschirm hinzufügst.</p>
      )}
      {error && <p className="error">{error}</p>}
    </>
  );
}

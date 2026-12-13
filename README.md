# Bissen

Bissen ist ein Kalorien- und Trainings-Tracker als Web-App (PWA), die man auf dem Handy wie eine normale App installiert. Die Idee war eine kostenlose Alternative zu Apps wie Yazio, ohne Werbung und ohne Abo. Er läuft wahlweise auf einem Raspberry Pi zu Hause oder kostenlos auf Cloudflare Workers.

Mahlzeiten trägt man über die Lebensmittelsuche, per Barcode-Scan oder in freiem Text ein. Aus "2 Brötchen mit Butter und ein Cappuccino" macht ein Sprachmodell (DeepSeek) einzelne Einträge mit Nährwerten, die man vor dem Speichern prüft. Das kostet ein paar Cent im Monat. Durch die App führt Krümel, ein Hamster, der Tipps gibt und Nüsse für jeden Tag in Folge sammelt.

<p>
  <img src="docs/screenshots/tagebuch.png" width="200" alt="Tagebuch mit Kalorienring, Makros und Wasser">
  <img src="docs/screenshots/ki-eingabe.png" width="200" alt="KI-Eingabe: Freitext wird zu einzelnen Einträgen">
  <img src="docs/screenshots/training.png" width="200" alt="Training mit Sätzen pro Übung">
  <img src="docs/screenshots/verlauf.png" width="200" alt="Verlauf mit Wochenrückblick und Kalorien der letzten 7 Tage">
</p>

## Was die App kann

- Tagebuch mit Frühstück, Mittag, Abend und Snacks, dazu Kalorienring, Makro-Balken und Wasserzähler
- Kalorienziel aus Größe, Gewicht, Alter, Aktivität und Ziel (Mifflin-St Jeor). Ziel und Makroverteilung lassen sich auch selbst festlegen.
- Lebensmittelsuche über [Open Food Facts](https://world.openfoodfacts.org), zuletzt gegessene Lebensmittel und gespeicherte Lieblingsmahlzeiten
- Barcode-Scanner über die Handykamera (EAN/UPC), auch ohne native Browser-Unterstützung dank ZXing als WebAssembly
- KI-Eingabe per Text, Sprache oder Foto vom Teller. Die Vorschläge lassen sich vor dem Speichern bearbeiten.
- Training mit Sätzen pro Übung, Rekorden, Verlauf pro Übung und Ausdauer-Aktivitäten. Verbrannte Kalorien schätzt die App über MET-Werte und rechnet sie dem Tagesziel gut.
- Verlauf mit Kalorien der letzten 7 Tage, Gewichtskurve und einem Wochenrückblick von Krümel
- Freunde mit gemeinsamer Wochen-Rangliste
- Erinnerung per Web Push, wenn mittags noch nichts eingetragen ist
- Konten für mehrere Personen. Das erste Konto ist Admin und verwaltet die anderen.
- Export aller eigenen Daten als JSON oder CSV, Passwort ändern und Konto löschen

## Aufbau

```mermaid
flowchart LR
  Handy["Browser / PWA<br>React + Vite"] -->|/api| API["Hono-App<br>server/src/app.js"]
  API --> Store["store.js"]
  Store -->|Pi| SQLite["node:sqlite"]
  Store -->|Cloudflare| D1["D1"]
  API --> OFF["Open Food Facts"]
  API --> DS["DeepSeek API"]
  Cron["Cron"] --> Push["Web Push"]
  Cron --> KV["Backups in KV"]
```

| Teil | Technik |
| --- | --- |
| `web/` | React 19 und Vite, als PWA mit Service Worker |
| `server/` | [Hono](https://hono.dev). Auf dem Pi mit Node.js und SQLite, auf Cloudflare als Worker mit D1 |
| `server/test/` | 34 Tests mit dem eingebauten Test-Runner von Node |
| `deploy/` | systemd-Dienst, Installations-, Update- und Backup-Skript für den Pi |
| `.github/workflows/` | CI (Tests und Build bei jedem Push) und ein stündlicher Erreichbarkeits-Check |

## Entscheidungen

Derselbe Server-Code läuft auf dem Pi und auf Cloudflare. `server/src/store.js` ist eine kleine asynchrone Schnittstelle (`get`, `all`, `run`, `batch`) mit je einer Umsetzung für `node:sqlite` und für D1. Die Routen wissen nicht, wo sie laufen. Lokal und in den Tests reicht deshalb Node ohne Cloudflare-Konto.

Hono statt Express, weil Hono auf Web-Standards (`Request`, `Response`) aufbaut und ohne Anpassung in Node und in Workers läuft.

Kaum Abhängigkeiten. Der Server braucht nur Hono. Passwörter hasht die App mit PBKDF2 aus der Web Crypto API. Web Push ist selbst geschrieben und schickt bewusst keine Nutzdaten mit, dann genügt die VAPID-Signatur und die Verschlüsselung nach RFC 8291 entfällt. Den Text der Benachrichtigung setzt der Service Worker.

Der API-Key für DeepSeek bleibt auf dem Server. Der Browser spricht nie direkt mit dem Sprachmodell. Die Antwort des Modells prüft `sanitizeItems` und schneidet sie zu, bevor sie zurück an die App geht, und jeder Nutzer hat ein Tageslimit für KI-Anfragen.

DeepSeek statt eines teureren Modells, weil eine Mahlzeit aus Freitext zu schätzen keine große Aufgabe ist. Eine Eingabe braucht rund 1.000 Tokens und kostet weit unter 0,1 Cent.

Für den Betrieb im offenen Netz gibt es eine Login-Sperre nach 10 Fehlversuchen in 15 Minuten, höchstens 5 Registrierungen pro Stunde und IP, ein wöchentliches SQL-Backup in KV und einen GitHub-Workflow, der bei einem Ausfall ein Issue öffnet.

## Lokal starten

Voraussetzung ist Node.js 22.13 oder neuer.

```bash
npm install
cp .env.example .env    # DEEPSEEK_API_KEY eintragen, ohne Key ist nur die KI-Eingabe aus
npm run dev             # Server auf :8787, Frontend auf :5173
npm test                # Server-Tests
```

Beim ersten Öffnen legt man ein Konto an, das automatisch Admin ist.

## Auf einem Raspberry Pi betreiben

Getestet mit einem Pi 3B+ (1 GB RAM) und Raspberry Pi OS Lite (64-Bit).

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git
git clone https://github.com/lumosZwei/Foodtracker.git bissen
cd bissen
./deploy/install.sh             # Abhängigkeiten, Build, .env und systemd-Dienst "bissen"
nano .env                       # DEEPSEEK_API_KEY=sk-...
sudo systemctl restart bissen
```

Einen Key gibt es unter [platform.deepseek.com](https://platform.deepseek.com/api_keys). Das Modell wählt `DEEPSEEK_MODEL`, die aktuellen IDs stehen unter [Models & Pricing](https://api-docs.deepseek.com/quick_start/pricing).

Kamera und App-Installation brauchen HTTPS. Am einfachsten geht das mit [Tailscale](https://tailscale.com), dann ist die App nur für die eigenen Geräte erreichbar und am Router muss kein Port offen sein. In der Tailscale-Adminkonsole unter *DNS* vorher MagicDNS und HTTPS Certificates einschalten.

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
sudo tailscale serve --bg 8787
```

Danach läuft die App unter `https://<pi-name>.<dein-tailnet>.ts.net`. Auf dem iPhone installiert man sie in Safari über *Teilen → Zum Home-Bildschirm*, auf Android in Chrome über *App installieren*.

Pflege:

```bash
./deploy/update.sh             # neueste Version holen und neu starten
./deploy/backup.sh             # Datenbank nach backups/ sichern (behält 30 Stück)
journalctl -u bissen -f        # Logs ansehen
```

Für ein tägliches Backup per `crontab -e`: `0 3 * * * /home/pi/bissen/deploy/backup.sh`

## Auf Cloudflare Workers betreiben

Im kostenlosen Workers-Plan liegt das Frontend als statische Dateien bei Cloudflare, die API läuft als Worker und die Daten in D1.

1. Unter *Workers & Pages* einen Worker mit dem eigenen Fork verbinden. Build-Befehl `npm run build`, Deploy-Befehl `npx wrangler deploy`.
2. Eine D1-Datenbank und einen KV-Namespace für Backups anlegen und ihre IDs in `wrangler.jsonc` eintragen. Die Tabellen legt der Worker beim ersten Aufruf an.
3. `DEEPSEEK_API_KEY` im Worker unter *Settings → Variables and Secrets* als Secret anlegen.
4. Jeder Push auf `main` baut und veröffentlicht die App neu.

Die Seite ist dann öffentlich. Das erste Konto direkt nach dem Deploy anlegen und die Selbst-Registrierung ausgeschaltet lassen.

Der freie Plan erlaubt 100.000 Aufrufe am Tag, 10 ms Rechenzeit pro Aufruf und 5 GB in D1. Für ein paar Personen reicht das.

Lokal mit Workers-Umgebung testen: `npm run build && npx wrangler dev` (lokale D1 auf Port 8787).

Backups: Jeden Montag um 03:17 UTC legt der Worker `backup-JJJJ-MM-TT.sql` im KV-Namespace ab und hebt es 60 Tage auf. Zurückspielen mit `npx wrangler d1 execute bissen --remote --file backup-….sql`. Für die letzten 7 Tage geht auch D1 Time Travel: `npx wrangler d1 time-travel restore bissen --timestamp=…`.

Ausfall-Alarm: Der Workflow *Erreichbarkeit* fragt stündlich die Adresse aus dem Repository-Secret `UPTIME_URL` ab (zum Beispiel `https://…/api/session`). Ist die Seite nicht erreichbar, öffnet er ein Issue mit dem Label `ausfall` und schließt es wieder, sobald sie antwortet. Ohne das Secret wird der Check übersprungen.

# Bissen

Bissen ist ein Kalorien- und Trainings-Tracker als Web-App (PWA), die man auf dem Handy wie eine normale App installiert. Sie ist kostenlos, ohne Werbung und ohne Abo. Sie läuft im kostenlosen Plan von Cloudflare Workers.

Mahlzeiten trägt man über die Lebensmittelsuche, per Barcode-Scan oder in freiem Text ein. Aus "2 Brötchen mit Butter und ein Cappuccino" macht ein Sprachmodell (DeepSeek) einzelne Einträge mit Nährwerten, die man vor dem Speichern prüft. Das kostet ein paar Cent im Monat. Durch die App führt Krümel, ein Hamster, der Tipps gibt und Nüsse für jeden Tag in Folge sammelt.

<p>
  <img src="docs/screenshots/tagebuch.png" width="200" alt="Tagebuch mit Kalorien-Taler, Makros und Wasser">
  <img src="docs/screenshots/eintragen.png" width="200" alt="Eintragen: ein Suchfeld mit Favoriten und zuletzt Gegessenem">
  <img src="docs/screenshots/ki-eingabe.png" width="200" alt="KI-Eingabe: Freitext wird zu einzelnen Einträgen">
  <img src="docs/screenshots/training.png" width="200" alt="Training mit Kohlenhydrat-Empfehlung für morgen">
  <img src="docs/screenshots/verlauf.png" width="200" alt="Verlauf mit Wochenrückblick und Kalorien der letzten 7 Tage">
</p>

## Was die App kann

- Drei Bereiche: Tagebuch, Verlauf (mit Training) und Profil
- Tagebuch mit Frühstück, Mittag, Abend und Snacks, dazu ein Taler, von dem mit jeder Mahlzeit abgebissen wird, Makro-Balken und Wasserzähler
- Kalorienziel aus Größe, Gewicht, Alter, Aktivität und Ziel (Mifflin-St Jeor). Ziel und Makroverteilung lassen sich auch selbst festlegen.
- Ein Suchfeld zum Eintragen: Lebensmittelsuche über [Open Food Facts](https://world.openfoodfacts.org), zuletzt gegessene Lebensmittel (was zur Mahlzeit passt, steht oben) und gespeicherte Lieblingsmahlzeiten. Suchergebnisse speichert der Server 7 Tage zwischen, damit das Limit von Open Food Facts reicht und bei einem Ausfall alte Treffer kommen.
- Barcode-Scanner über die Handykamera (EAN-13 und EAN-8), auch ohne native Browser-Unterstützung dank ZXing als WebAssembly. Ein Code zählt erst nach drei gleichen Treffern mit gültiger Prüfziffer.
- Kennt Open Food Facts einen Barcode nicht, fotografiert man die Nährwerttabelle. Die KI liest sie ab und die App merkt sich das Produkt unter dem Barcode.
- KI-Eingabe per Text, Sprache oder Foto vom Teller. Die Vorschläge lassen sich vor dem Speichern bearbeiten.
- Protein-Snack-Vorschläge im Tagebuch und beim Training
- Training (unter *Verlauf*) mit Sätzen pro Übung, Rekorden, Verlauf pro Übung und Ausdauer-Aktivitäten. Verbrannte Kalorien schätzt die App über MET-Werte und rechnet sie dem Tagesziel gut.
- "Morgen Training?": Kohlenhydrat-Empfehlung für den Vortag in drei Stufen (5, 7 oder 10 g pro kg Körpergewicht) mit Balken für das heute Gegessene
- Verlauf mit Kalorien der letzten 7 Tage, Gewichtskurve und einem Wochenrückblick von Krümel
- Freunde mit gemeinsamer Wochen-Rangliste
- Erinnerung per Web Push, wenn mittags noch nichts eingetragen ist
- Apple Health per iPhone-Kurzbefehl: Schritte, aktive Kalorien und Gewicht. Jedes Konto hat einen eigenen Schlüssel (Profil → Apple Health verbinden, dort steht auch die Anleitung). Die aktiven Kalorien erhöhen das Tagesziel, mit eingetragenem Training wird das Größere genommen, nicht addiert.
- Konten für mehrere Personen. Das erste Konto ist Admin und verwaltet die anderen.
- Export aller eigenen Daten als JSON oder CSV, Passwort ändern und Konto löschen

## Aufbau

```mermaid
flowchart LR
  Handy["Browser / PWA<br>React + Vite"] -->|/api| API["Hono-App<br>server/src/app.js"]
  API --> Store["store.js"]
  Store -->|Produktion| D1["D1"]
  Store -->|lokal, Tests| SQLite["node:sqlite"]
  API --> OFF["Open Food Facts"]
  API --> DS["DeepSeek API"]
  Cron["Cron"] --> Push["Web Push"]
  Cron --> KV["Backups in KV"]
```

| Teil | Technik |
| --- | --- |
| `web/` | React 19 und Vite, als PWA mit Service Worker |
| `server/` | [Hono](https://hono.dev) als Cloudflare Worker mit D1. Lokal läuft derselbe Code mit Node.js und SQLite. |
| `server/test/` | 44 Tests mit dem eingebauten Test-Runner von Node |
| `.github/workflows/` | CI (Tests und Build bei jedem Push) und ein stündlicher Erreichbarkeits-Check |

## Entscheidungen

Derselbe Server-Code läuft auf Cloudflare und lokal in Node. `server/src/store.js` ist eine kleine asynchrone Schnittstelle (`get`, `all`, `run`, `batch`) mit je einer Umsetzung für `node:sqlite` und für D1. Die Routen wissen nicht, wo sie laufen. Lokal und in den Tests reicht deshalb Node ohne Cloudflare-Konto.

Hono statt Express, weil Hono auf Web-Standards (`Request`, `Response`) aufbaut und ohne Anpassung in Node und in Workers läuft.

Kaum Abhängigkeiten. Der Server braucht nur Hono. Passwörter hasht die App mit PBKDF2 aus der Web Crypto API. Web Push ist selbst geschrieben und schickt bewusst keine Nutzdaten mit, dann genügt die VAPID-Signatur und die Verschlüsselung nach RFC 8291 entfällt. Den Text der Benachrichtigung setzt der Service Worker.

Der API-Key für DeepSeek bleibt auf dem Server. Der Browser spricht nie direkt mit dem Sprachmodell. Die Antwort des Modells prüft `sanitizeItems` und schneidet sie zu, bevor sie zurück an die App geht, und jeder Nutzer hat ein Tageslimit für KI-Anfragen.

DeepSeek statt eines teureren Modells, weil eine Mahlzeit aus Freitext zu schätzen keine große Aufgabe ist. Eine Eingabe braucht rund 1.000 Tokens und kostet weit unter 0,1 Cent.

Die App nutzt `deepseek-flash` und nicht `deepseek-v4-pro`. In einem Test mit 10 typischen Eingaben war Pro nicht genauer, aber rund 6-mal langsamer und 6-mal teurer, und die Hälfte seiner Antworten war abgeschnitten. Fotos kann nur Flash lesen. Details und Rohdaten stehen in [docs/deepseek-vergleich.md](docs/deepseek-vergleich.md).

<img src="docs/deepseek-vergleich.svg" width="640" alt="Vergleich: Flash 10 von 10 gültige Antworten in 2,5 s für 0,66 $ pro 1.000 Einträge, Pro 5 von 10 in 14,9 s für 4,39 $">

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

## Auf Cloudflare Workers veröffentlichen

Die App läuft ausschließlich auf Cloudflare Workers. Im kostenlosen Plan liegt das Frontend als statische Dateien bei Cloudflare, die API läuft als Worker und die Daten in D1. Die Konfiguration steht in `wrangler.jsonc`.

1. Unter *Workers & Pages* einen Worker mit dem eigenen Fork verbinden (Workers Builds). Build-Befehl `npm run build`, Deploy-Befehl `npx wrangler deploy`.
2. Eine D1-Datenbank und einen KV-Namespace für Backups anlegen und ihre IDs in `wrangler.jsonc` eintragen. Die Tabellen legt der Worker beim ersten Aufruf an.
3. `DEEPSEEK_API_KEY` im Worker unter *Settings → Variables and Secrets* als Secret anlegen.
4. Jeder Push auf `main` baut und veröffentlicht die App neu. Pull Requests bekommen eine Vorschau-Version mit eigener, leerer Datenbank (`previews` in `wrangler.jsonc`), damit Tests dort keine echten Daten berühren. Ob ein Deploy geklappt hat, zeigt der Check *Workers Builds* am Commit auf GitHub.

Die Seite ist dann öffentlich. Das erste Konto direkt nach dem Deploy anlegen und die Selbst-Registrierung ausgeschaltet lassen. Auf dem iPhone installiert man die App in Safari über *Teilen → Zum Home-Bildschirm*, auf Android in Chrome über *App installieren*.

Der freie Plan erlaubt 100.000 Aufrufe am Tag, 10 ms Rechenzeit pro Aufruf und 5 GB in D1. Für ein paar Personen reicht das.

Lokal mit Workers-Umgebung testen: `npm run build && npx wrangler dev` (lokale D1 auf Port 8787).

Backups: Jeden Montag um 03:17 UTC legt der Worker `backup-JJJJ-MM-TT.sql` im KV-Namespace ab und hebt es 60 Tage auf. Zurückspielen mit `npx wrangler d1 execute bissen --remote --file backup-….sql`. Für die letzten 7 Tage geht auch D1 Time Travel: `npx wrangler d1 time-travel restore bissen --timestamp=…`.

Ausfall-Alarm: Der Workflow *Erreichbarkeit* fragt stündlich die Adresse aus dem Repository-Secret `UPTIME_URL` ab (zum Beispiel `https://…/api/session`). Ist die Seite nicht erreichbar, öffnet er ein Issue mit dem Label `ausfall` und schließt es wieder, sobald sie antwortet. Ohne das Secret wird der Check übersprungen.

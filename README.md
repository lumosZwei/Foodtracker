# Bissen

Ein selbst gehosteter Kalorien- und Makro-Tracker als Web-App (PWA), gebaut für einen Raspberry Pi.
Mahlzeiten trägst du über die Lebensmittelsuche, per Barcode-Scan oder einfach in freiem Text ein. Die Texteingabe schätzt DeepSeek für ein paar Cent im Monat.

## Funktionen

- **Tagebuch** mit Frühstück, Mittag, Abend und Snacks, Kalorienring und Makro-Balken
- **Kalorienziel** aus Größe, Gewicht, Alter, Aktivität und Ziel (Mifflin-St Jeor), optional mit eigenem Ziel und eigener Makroverteilung
- **Lebensmittelsuche** über [Open Food Facts](https://world.openfoodfacts.org) und Liste der zuletzt gegessenen Lebensmittel
- **Barcode-Scanner** über die Handykamera (EAN/UPC), offline-fähig über ZXing-WASM
- **KI-Eingabe**: "2 Brötchen mit Butter und ein Cappuccino" wird zu einzelnen Einträgen, die du vor dem Speichern prüfen und anpassen kannst
- **Verlauf**: Kalorien der letzten 7 Tage und Gewichtskurve
- **Konten** für mehrere Personen: Jeder sieht nur seine eigenen Daten. Das erste Konto ist Admin und kann weitere Konten anlegen, Passwörter zurücksetzen und die Selbst-Registrierung freischalten.
- **Export** aller eigenen Daten als JSON, Passwort ändern und Konto löschen

## Aufbau

| Teil | Technik |
| --- | --- |
| `web/` | React + Vite, als PWA installierbar |
| `server/` | [Hono](https://hono.dev). Auf dem Pi mit Node.js und SQLite über das eingebaute `node:sqlite`, auf Cloudflare Workers mit D1 |
| `deploy/` | systemd-Dienst, Installations-, Update- und Backup-Skript |
| `wrangler.jsonc` | Konfiguration für Cloudflare Workers |

Der DeepSeek-API-Key liegt nur in der `.env` auf dem Server. Der Browser spricht nie direkt mit DeepSeek.

## Installation auf dem Raspberry Pi

Getestet für den Pi 3B+ (1 GB RAM). Empfohlen ist **Raspberry Pi OS Lite (64-Bit)**.

**1. Node.js 22 installieren**

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git
node -v   # mindestens v22.13
```

**2. Repo klonen und installieren**

```bash
git clone https://github.com/lumosZwei/Foodtracker.git bissen
cd bissen
./deploy/install.sh
```

Das Skript installiert die Abhängigkeiten, baut das Frontend, legt eine `.env` an und richtet den Dienst `bissen` ein.

**3. API-Key eintragen**

```bash
nano .env                       # DEEPSEEK_API_KEY=sk-...
sudo systemctl restart bissen
```

Einen Key bekommst du unter [platform.deepseek.com](https://platform.deepseek.com/api_keys). Lade dort ein paar Euro Guthaben auf, das reicht für Monate.
Welches Modell verwendet wird, steuerst du mit `DEEPSEEK_MODEL`. Die aktuellen Modell-IDs stehen unter [Models & Pricing](https://api-docs.deepseek.com/quick_start/pricing).

**4. HTTPS einrichten (nötig für Kamera und App-Installation)**

Am einfachsten geht das mit [Tailscale](https://tailscale.com). Dann ist die App nur für deine eigenen Geräte erreichbar, ohne offene Ports am Router.

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
sudo tailscale serve --bg 8787
```

Aktiviere vorher in der Tailscale-Adminkonsole unter *DNS* die Optionen **MagicDNS** und **HTTPS Certificates**.
Danach erreichst du die App unter `https://<pi-name>.<dein-tailnet>.ts.net`. Installiere Tailscale auch auf dem Handy.

Alternative: ein [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/), falls du eine eigene Domain hast. Lass dann die Selbst-Registrierung ausgeschaltet, weil die App öffentlich erreichbar ist.

**5. Konto anlegen**

Beim ersten Öffnen legst du dein Konto an. Es ist automatisch Admin. Weitere Konten erstellst du unter *Profil → Nutzerverwaltung*. Daten aus einer älteren Version ohne Konten werden dem ersten Konto zugeordnet.

**6. Auf dem Handy installieren**

- iPhone: Seite in Safari öffnen, dann *Teilen* und *Zum Home-Bildschirm*
- Android: Seite in Chrome öffnen, dann im Menü *App installieren*

## Betrieb auf Cloudflare Workers (kostenlos)

Statt auf dem Pi kann Bissen auch auf Cloudflare laufen, im kostenlosen Workers-Plan. Das Frontend liegt dann als statische Dateien bei Cloudflare, die API läuft als Worker, die Daten liegen in einer D1-Datenbank. Die App ist unter `https://foodtracker.<dein-name>.workers.dev` öffentlich erreichbar, mit HTTPS.

1. Im Cloudflare-Dashboard unter *Workers & Pages* einen Worker `foodtracker` mit diesem GitHub-Repo verbinden. Build-Befehl `npm run build`, Deploy-Befehl `npx wrangler deploy`.
2. Eine D1-Datenbank anlegen und ihre ID in `wrangler.jsonc` unter `d1_databases` eintragen. Die Tabellen legt der Worker beim ersten Aufruf selbst an.
3. Den DeepSeek-Key als Secret hinterlegen: im Worker unter *Settings → Variables and Secrets* `DEEPSEEK_API_KEY` als Typ *Secret* anlegen.
4. Jeder Push auf `main` baut und veröffentlicht die App neu.

Das erste angelegte Konto wird Admin. Leg es direkt nach dem ersten Deploy an, weil die Seite öffentlich ist. Lass die Selbst-Registrierung aus und leg Konten für andere unter *Profil → Nutzerverwaltung* an.

Grenzen des kostenlosen Plans: 100.000 API-Aufrufe pro Tag, 10 ms Rechenzeit pro Aufruf und 5 GB in D1. Für ein paar Personen reicht das gut.

Lokal testen: `npm run build && npx wrangler dev`, dann läuft alles mit einer lokalen D1 auf Port 8787.

### Backup und Überwachung

- **Backup:** Jeden Montag um 03:17 UTC legt der Worker eine SQL-Datei mit Konten, Einträgen und Gewichten im KV-Namespace `bissen-backups` ab (`backup-JJJJ-MM-TT.sql`, 60 Tage aufbewahrt). Zurückspielen: Datei im Dashboard unter *Storage & Databases → KV* herunterladen, dann `npx wrangler d1 execute bissen --remote --file backup-….sql`. Für die letzten 7 Tage geht es auch minutengenau mit D1 Time Travel: `npx wrangler d1 time-travel restore bissen --timestamp=…`.
- **Ausfall-Alarm:** Die GitHub Action *Erreichbarkeit* prüft stündlich die Seite. Ist sie nicht erreichbar, öffnet sie ein Issue mit dem Label `ausfall`, das sich von selbst schließt, sobald die Seite wieder läuft.
- **Schutz:** Login-Sperre nach 10 Fehlversuchen in 15 Minuten, höchstens 5 Registrierungen pro Stunde und IP, und 200 KI-Anfragen pro Nutzer und Tag.

## Pflege

```bash
./deploy/update.sh             # neueste Version holen und neu starten
./deploy/backup.sh             # Datenbank nach backups/ sichern (behält 30 Stück)
journalctl -u bissen -f        # Logs ansehen
```

Für ein tägliches Backup trägst du mit `crontab -e` diese Zeile ein:
`0 3 * * * /home/pi/bissen/deploy/backup.sh`

## Entwicklung

```bash
npm install
cp .env.example .env    # API-Key eintragen
npm run dev             # Server auf :8787, Frontend auf :5173
npm test                # Server-Tests
```

## Kosten

- Hosting: 0 € (dein Pi, Strom ca. 3 W)
- Open Food Facts: kostenlos
- DeepSeek: etwa 1.000 Tokens pro KI-Eingabe, also deutlich unter 0,1 Cent. Selbst bei 10 Eingaben am Tag sind das wenige Cent im Monat.

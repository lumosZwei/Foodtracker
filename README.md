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
| `server/` | Node.js + [Hono](https://hono.dev), SQLite über das eingebaute `node:sqlite` (keine nativen Module, nichts zu kompilieren) |
| `deploy/` | systemd-Dienst, Installations-, Update- und Backup-Skript |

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

#!/usr/bin/env bash
# Installiert Bissen auf dem Raspberry Pi als systemd-Dienst.
# Aufruf im Repo-Ordner:  ./deploy/install.sh
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DIR"

if ! command -v node >/dev/null; then
  echo "Node.js fehlt. Installiere es mit:"
  echo "  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs"
  exit 1
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
NODE_MINOR=$(node -p 'process.versions.node.split(".")[1]')
if [ "$NODE_MAJOR" -lt 22 ] || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -lt 13 ]; }; then
  echo "Node.js $(node -v) ist zu alt, Bissen braucht mindestens 22.13."
  exit 1
fi

echo "==> Abhängigkeiten installieren (dauert auf dem Pi 3B+ ein paar Minuten)"
npm ci --no-audit --no-fund

echo "==> Frontend bauen"
npm run build

if [ ! -f .env ]; then
  cp .env.example .env
  echo "==> .env angelegt. Trag dort deinen DEEPSEEK_API_KEY ein."
fi
mkdir -p data

echo "==> systemd-Dienst einrichten"
sed -e "s#__USER__#$(id -un)#" -e "s#__DIR__#$DIR#g" -e "s#__NODE__#$(command -v node)#" \
  deploy/bissen.service | sudo tee /etc/systemd/system/bissen.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now bissen
sudo systemctl restart bissen

PORT=$(grep -E '^PORT=' .env | cut -d= -f2); PORT=${PORT:-8787}
echo
echo "Fertig. Bissen läuft auf Port $PORT."
echo "Logs:     journalctl -u bissen -f"
echo "HTTPS:    sudo tailscale serve --bg $PORT   (siehe README)"

#!/usr/bin/env bash
# Holt die neueste Version und startet Bissen neu.
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
npm ci --no-audit --no-fund
npm run build
sudo systemctl restart bissen
echo "Aktualisiert auf $(git rev-parse --short HEAD)."

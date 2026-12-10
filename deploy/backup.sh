#!/usr/bin/env bash
# Sichert die Datenbank (z. B. per Cronjob: 0 3 * * * /pfad/zu/bissen/deploy/backup.sh)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
STAMP=$(date +%Y-%m-%d)
node -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('data/bissen.db');
db.exec(\"VACUUM INTO 'backups/bissen-$STAMP.db'\");
" 2>/dev/null
ls -1t backups/bissen-*.db | tail -n +31 | xargs -r rm --
echo "Backup: backups/bissen-$STAMP.db"

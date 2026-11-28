#!/usr/bin/env bash
set -euo pipefail
cd /app/backend
./mvnw --batch-mode --no-transfer-progress test > /app/.tools/backend-checks.log 2>&1 || {
  tail -n 70 /app/.tools/backend-checks.log
  exit 1
}
tail -n 9 /app/.tools/backend-checks.log
cd /app/frontend
node scripts/verify-system.mjs

#!/usr/bin/env bash
# Starts backend (:8000) and frontend (:4200) together. Ctrl+C stops both.
#   ./dev.sh                         # offline demo model
#   MODEL_PROVIDER=anthropic ANTHROPIC_API_KEY=... ./dev.sh
set -euo pipefail
cd "$(dirname "$0")"

(cd backend && uv run uvicorn app.main:app --reload --port 8000) &
BACK=$!
(cd frontend && npx ng serve --port 4200) &
FRONT=$!
trap 'kill $BACK $FRONT 2>/dev/null' EXIT INT TERM
wait

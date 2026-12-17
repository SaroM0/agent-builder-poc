#!/usr/bin/env bash
# Starts backend (:8000) and frontend (:4200) together. Ctrl+C stops both.
#   ./dev.sh                         # offline demo model
#   MODEL_PROVIDER=anthropic ANTHROPIC_API_KEY=... ./dev.sh
set -euo pipefail
cd "$(dirname "$0")"
export NG_CLI_ANALYTICS=false  # the analytics prompt kills a backgrounded ng serve

(cd backend && uv run uvicorn app.main:app --reload --port 8000) &
BACK=$!
(cd frontend && npx ng serve --port 4200) &
FRONT=$!
trap 'kill $BACK $FRONT 2>/dev/null' EXIT INT TERM
echo "Frontend: http://localhost:4200  (API: http://localhost:8000/docs)"
wait

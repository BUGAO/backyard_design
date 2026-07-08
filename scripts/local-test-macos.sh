#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

API_ADDR="${GARDEN_API_ADDR:-:8080}"
FRONTEND_HOST="${GARDEN_FRONTEND_HOST:-127.0.0.1}"
FRONTEND_PORT="${GARDEN_FRONTEND_PORT:-5173}"
DB_PATH="${GARDEN_DB_PATH:-data/garden.db}"

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing required command: $1" >&2
    exit 1
  fi
}

cleanup() {
  if [[ -n "${API_PID:-}" ]]; then
    kill "$API_PID" >/dev/null 2>&1 || true
  fi
  if [[ -n "${UI_PID:-}" ]]; then
    kill "$UI_PID" >/dev/null 2>&1 || true
  fi
}

trap cleanup EXIT INT TERM

require_command go
require_command npm

if [[ ! -d node_modules ]]; then
  echo "Installing frontend dependencies..."
  npm install
fi

mkdir -p "$(dirname "$DB_PATH")"

echo "Starting Garden API on ${API_ADDR}..."
GARDEN_API_ADDR="$API_ADDR" GARDEN_DB_PATH="$DB_PATH" go run ./cmd/server &
API_PID=$!

echo "Starting Vite frontend on http://${FRONTEND_HOST}:${FRONTEND_PORT}/..."
npm run dev -- --host "$FRONTEND_HOST" --port "$FRONTEND_PORT" &
UI_PID=$!

cat <<EOF

Garden Design Workbench is starting:
  Frontend: http://${FRONTEND_HOST}:${FRONTEND_PORT}/
  Backend:  http://127.0.0.1${API_ADDR}
  Database: ${DB_PATH}

Press Ctrl+C to stop both processes.
EOF

while kill -0 "$API_PID" >/dev/null 2>&1 && kill -0 "$UI_PID" >/dev/null 2>&1; do
  sleep 1
done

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

resolve_go_command() {
  if [[ -n "${GOROOT:-}" && -x "${GOROOT}/bin/go" ]]; then
    echo "${GOROOT}/bin/go"
    return
  fi
  command -v go
}

go_version_number() {
  GOTOOLCHAIN=local "$1" version | awk '{print $3}' | sed 's/^go//'
}

required_go_version() {
  awk '$1 == "go" { print $2; exit }' go.mod
}

version_ge() {
  local current="$1"
  local required="$2"
  local current_major current_minor current_patch required_major required_minor required_patch
  IFS=. read -r current_major current_minor current_patch <<<"$current"
  IFS=. read -r required_major required_minor required_patch <<<"$required"
  current_patch="${current_patch:-0}"
  required_patch="${required_patch:-0}"

  if (( current_major != required_major )); then
    (( current_major > required_major ))
    return
  fi
  if (( current_minor != required_minor )); then
    (( current_minor > required_minor ))
    return
  fi
  (( current_patch >= required_patch ))
}

check_go_version() {
  local current required
  current="$(go_version_number "$GO_CMD")"
  required="$(required_go_version)"
  if ! version_ge "$current" "$required"; then
    echo "Local Go ${current} is too old. This project requires Go ${required} or newer." >&2
    echo "The script will not auto-download another Go toolchain; switch your local Go version and retry." >&2
    exit 1
  fi
  echo "Using local Go ${current}: ${GO_CMD}"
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

require_command npm
GO_CMD="$(resolve_go_command)"
check_go_version

if [[ ! -d node_modules ]]; then
  echo "Installing frontend dependencies..."
  npm install
fi

mkdir -p "$(dirname "$DB_PATH")"

echo "Starting Garden API on ${API_ADDR}..."
GOTOOLCHAIN=local GARDEN_API_ADDR="$API_ADDR" GARDEN_DB_PATH="$DB_PATH" "$GO_CMD" run ./cmd/server &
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

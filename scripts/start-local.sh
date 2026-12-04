#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ ! -f .env ]]; then
  cp .env.example .env
fi
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build -- --outDir ../backend/static

set -a
source ./.env
set +a
exec python -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port 8000

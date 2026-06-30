#!/usr/bin/env bash
# Screenshot a page of the live lift app, authenticated as the linked agent user.
# Composes the general `browser` skill engine (~/.claude/skills/browser/shot.mjs) with lift's
# base URL + bearer auth. Auth works because hooks.server.ts resolves the session from the
# `Authorization: Bearer` header on page loads (Better Auth bearer plugin).
#
# Usage:  lift-shot.sh [route] [out.png] [extra shot.mjs flags...]
#   route   path on the app, default "/" (dashboard). e.g. /workout /history /login
#   out     PNG path, default "$SCRATCH/lift.png" or /tmp/lift.png
# Public routes (/login, /api, /llms.txt) don't need the token but it's harmless to send.
set -euo pipefail

ROUTE="${1:-/}"
OUT="${2:-/tmp/lift.png}"
shift || true; shift || true   # remaining args pass through to shot.mjs

ENGINE="$HOME/.claude/skills/browser/shot.mjs"
CREDS="$HOME/.config/lift/credentials"

# Base URL + token from the lift CLI credentials (falls back to the stable prod alias).
BASE="https://lift-cyan.vercel.app"
TOKEN=""
if [ -f "$CREDS" ]; then
  # credentials is JSON with no .json extension → read + JSON.parse (require() won't parse it).
  read_field() { node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync('$CREDS','utf8'));process.stdout.write(c['$1']||'')" 2>/dev/null || true; }
  BASE=$(read_field base); BASE="${BASE:-https://lift-cyan.vercel.app}"
  TOKEN=$(read_field token)
fi

if [ ! -f "$ENGINE" ]; then
  echo "lift-shot: missing browser engine at $ENGINE — set up the 'browser' skill first" >&2
  exit 1
fi

ARGS=(--url "$BASE$ROUTE" --full --out "$OUT")
[ -n "$TOKEN" ] && ARGS+=(--header "Authorization: Bearer $TOKEN")

node "$ENGINE" "${ARGS[@]}" "$@"

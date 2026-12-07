#!/bin/sh
# Starts the backend. When GBRAIN_TOKEN is not given, it is read from the token file the search container writes on its
# first start (a shared, read-only volume), so a new installation needs no copying of tokens by hand.
set -eu

tokens=/shared/gbrain
if [ -z "${GBRAIN_TOKEN:-}" ] && [ -s "$tokens/kb-all.token" ]; then
  GBRAIN_TOKEN="$(cat "$tokens/kb-all.token")"
  export GBRAIN_TOKEN
fi
if [ -z "${GBRAIN_TOKEN_KB_ENG:-}" ] && [ -s "$tokens/kb-eng.token" ]; then
  GBRAIN_TOKEN_KB_ENG="$(cat "$tokens/kb-eng.token")"
  export GBRAIN_TOKEN_KB_ENG
fi

exec java -jar /app/knowledgebridge.jar

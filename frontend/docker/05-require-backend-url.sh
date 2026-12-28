#!/bin/sh
# Runs before nginx starts. Without a valid BACKEND_URL, nginx would start fine and then answer
# every /api request with a 500 - stopping here keeps the previous deploy running instead.
set -eu

case "${BACKEND_URL:-}" in
  http://* | https://*) ;;
  *)
    echo "$0: BACKEND_URL must be the backend's address, e.g. https://api.example.com (got '${BACKEND_URL:-}')" >&2
    exit 1
    ;;
esac

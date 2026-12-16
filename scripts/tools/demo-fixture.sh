#!/usr/bin/env bash
#
# Record the playable demo's fixture, frontend/src/demo/fixture.json, from the local stack.
#
# Reads the November and December 2026 reviews' rows and the merchant memory from the local
# stack's database, scales every amount by one factor it draws and never stores, renames the
# merchants that point at the person, then plays the demo's run through the backend's own API
# in-process (no card agent, no model call, no sign-in) and saves what the page asks for at each
# step. It stops, writing nothing, if the fixture would hold a renamed merchant, a value of
# scripts/lib/params.sh or secrets.sh, or a row that keeps its amount. It reads the local stack
# only; there is no --ec2.
#
#   ./scripts/tools/demo-fixture.sh
#   -h, --help    show this help
#
# Review the merchants in the written fixture before committing it.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=../common.sh
source "$SCRIPT_DIR/common.sh"

case "${1:-}" in
  -h|--help) print_help; exit 0 ;;
  "") ;;
  *) print_help >&2; exit 2 ;;
esac

ensure_backend_venv
cd "$BACKEND"
LANGGRAPH_STRICT_MSGPACK=true "$BACKEND_VENV/bin/python" "$ROOT/scripts/tools/demo_fixture.py"

#!/usr/bin/env bash
# Prove the gate on a real WordPress: start the server, empty the ledger, and
# check that the window holds for `limit` reads and refuses the rest before the
# query runs.
#
#   WORDPRESS_DIR=/path/to/wordpress ./ports/wordpress/verify.sh
#
# No /tmp: the ledger and the server log live under the WordPress tree, so a
# wiped scratch directory is the only thing that can lose them.
set -uo pipefail

: "${WORDPRESS_DIR:?set WORDPRESS_DIR to a WordPress install with the mu-plugin linked}"
PORT="${PORT:-12000}"   # must match the site URL, or WordPress answers 301
LIMIT="${LIMIT:-5}"
GATE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/pipestruct-gate.php"
MU="$WORDPRESS_DIR/wp-content/mu-plugins"
LOG="$WORDPRESS_DIR/wp-content/pipestruct-verify.log"
LEDGER="$WORDPRESS_DIR/wp-content/uploads/pipestruct-ledger.json"

mkdir -p "$MU"
ln -sfn "$GATE" "$MU/pipestruct-gate.php"   # -f: the link may be dangling after a move
rm -f "$LEDGER"

export PIPESTRUCT_GATE=1
export PIPESTRUCT_GATE_LIMIT="$LIMIT"
export PIPESTRUCT_GATE_HOOK=parse_request

php -S "127.0.0.1:$PORT" -t "$WORDPRESS_DIR" > "$LOG" 2>&1 &
SERVER=$!
trap 'kill "$SERVER" 2>/dev/null' EXIT
for _ in $(seq 1 40); do
  curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break
  sleep 0.25
done
rm -f "$LEDGER"   # the readiness probe spends a token; the window starts here

fail=0
for i in $(seq 1 $((LIMIT + 2))); do
  headers=$(curl -s -D - -o /dev/null "http://127.0.0.1:$PORT/")
  status=$(printf '%s' "$headers" | head -1 | awk '{print $2}')
  action=$(printf '%s' "$headers" | grep -i '^x-pipestruct-action' | tr -d '\r' | cut -d' ' -f2)
  queries=$(printf '%s' "$headers" | grep -i '^x-pipestruct-queries' | tr -d '\r' | cut -d' ' -f2)
  if [ "$i" -le "$LIMIT" ]; then
    want=200; wantAction=forward
  else
    want=429; wantAction=drop
  fi
  line="request $i: $status $action${queries:+ ($queries queries)}"
  if [ "$status" = "$want" ] && [ "$action" = "$wantAction" ]; then
    echo "ok   $line"
  else
    echo "FAIL $line (wanted $want $wantAction)"
    fail=1
  fi
  if [ -n "${queries:-}" ] && [ "$queries" -ge 10 ]; then
    echo "FAIL the refusal paid for the main query ($queries); is the hook template_redirect?"
    fail=1
  fi
done

[ -s "$LEDGER" ] || { echo "FAIL no ledger was written at $LEDGER"; fail=1; }
echo
[ "$fail" = 0 ] && echo "PASS: $LIMIT reads forwarded, the rest refused before the query" || echo "FAILED"
exit "$fail"

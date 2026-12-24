#!/bin/bash
# ship.sh <players> <weights.bin>: exports weights to shared/ai/models and refreshes the test fixture.
set -e
root=$(cd "$(dirname "$0")/../.." && pwd); tmp=$(mktemp)
target=${CARGO_TARGET_DIR:-$root/ai/sim/target}
${PYTHON:-python3} "$root/ai/train/export.py" "$2" "$root/shared/ai/models/players$1.ts" "$tmp"
mkdir -p "$root/shared/ai/__tests__/fixtures"
"$target/release/fixture" "$1" "$tmp" 7 > "$root/shared/ai/__tests__/fixtures/network$1.json"
rm "$tmp"

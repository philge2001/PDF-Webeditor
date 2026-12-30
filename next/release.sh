#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$PWD/../.tools/bin:$HOME/.cargo/bin:$PATH"
if [[ -z "${CLASSIC_DIST:-}" ]]; then
  bash ../scripts/build.sh
fi
npm run engine
npm run build
npm run budget
node package-classic.mjs

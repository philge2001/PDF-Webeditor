#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$PWD/../../.tools/bin:${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
build_module() {
  local name="$1"
  shift
  cargo build --locked --release --target wasm32-unknown-unknown "$@"
  wasm-bindgen --target web --out-dir pkg --out-name "$name" "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/engine.wasm"
  if command -v wasm-opt >/dev/null; then
    wasm-opt -Oz --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext \
      --enable-mutable-globals --enable-reference-types --enable-multivalue \
      "pkg/${name}_bg.wasm" -o "pkg/${name}_bg.wasm"
  fi
}
build_module engine
build_module export --features export

#!/usr/bin/env bash
# Rebuilds pkg/ (the committed WASM artifact) and runs the Rust tests.
# Needs only Docker: the toolchain lives in the rust:1 image, with the crate
# registry cached in the `csl-wasm-cargo` volume. Commit pkg/ after a rebuild;
# the Outline image build has no Rust and uses the committed files as-is.
set -euo pipefail
cd "$(dirname "$0")"
docker run --rm -v csl-wasm-cargo:/usr/local/cargo/registry -v "$PWD":/w -w /w rust:1 bash -euc "
  cargo test --quiet
  rustup target add wasm32-unknown-unknown >/dev/null
  v=\$(grep -A1 'name = \"wasm-bindgen\"' Cargo.lock | sed -n 's/version = \"\(.*\)\"/\1/p')
  cargo install --quiet wasm-bindgen-cli --version \"\$v\"
  cargo build --quiet --release --target wasm32-unknown-unknown
  rm -rf pkg
  wasm-bindgen --target web --out-dir pkg target/wasm32-unknown-unknown/release/csl_wasm.wasm
  chown -R $(id -u):$(id -g) /w"
ls -l pkg/csl_wasm_bg.wasm

#!/usr/bin/env bash
# Gets Rattle's source at one commit and the Rust toolchain that it pins, all under .rattle/.
set -euo pipefail

source toolchain/pins.sh
rustup=1.29.4
rustup_sha256=dd881cd289f588cae10e098b675fe77e2dc66cba7246a2ef2381f33a0f363c13
host=x86_64-unknown-linux-gnu

mkdir -p .rattle
if [ ! -x "$CARGO_HOME/bin/rustup" ]; then
  curl -fsSL -o .rattle/rustup-init "https://static.rust-lang.org/rustup/archive/$rustup/$host/rustup-init"
  echo "$rustup_sha256  .rattle/rustup-init" | sha256sum --check --quiet
  chmod +x .rattle/rustup-init
  .rattle/rustup-init -y --no-modify-path --profile minimal --default-host "$host" --default-toolchain none
fi

if [ ! -d .rattle/src/.git ]; then
  git init --quiet .rattle/src
  git -C .rattle/src remote add origin https://github.com/anthropics/rattle.git
fi
git -C .rattle/src fetch --quiet --depth 1 origin "$rattle"
git -C .rattle/src checkout --quiet --detach FETCH_HEAD

# rustup reads the version from antt/rust-toolchain.toml.
cd .rattle/src/antt
rustup toolchain install --no-self-update
rustup target add x86_64-unknown-linux-musl

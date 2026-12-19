#!/usr/bin/env bash
# Builds the proof checker, AnTT, and puts it and its library into .toolchain/.
# Needs git, a C compiler and Rust 1.99, which `pixi run setup` brings along.
set -euo pipefail
cd "$(dirname "$0")/.."
source toolchain/pins.sh

out=.toolchain
if [ -x $out/antt ] && [ "$(cat $out/commit 2> /dev/null)" = "$rattle" ]; then
  echo "AnTT is up to date"
  exit 0
fi

source=$out/source
if [ ! -d $source/.git ]; then
  git init --quiet $source
  git -C $source remote add origin https://github.com/anthropics/rattle.git
  git -C $source sparse-checkout set antt
fi
git -C $source fetch --quiet --depth 1 --filter=blob:none origin "$rattle"
git -C $source checkout --quiet --detach FETCH_HEAD

# Fat link-time optimization needs more memory than a small CI machine has.
(cd $source/antt && CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 \
  cargo build --release --locked --package antt)

rm -rf "${out:?}/lib" "$out/commit"
# Its files may be links into the source tree, which goes away.
cp -RL $source/antt/lib $out/lib
cp $source/antt/LICENSE $source/antt/NOTICE.md $out/
cp $source/antt/target/release/antt $out/antt
echo "$rattle" > $out/commit
rm -rf $source

#!/usr/bin/env bash
# Builds .rattle/src/rattle/build/rattle. With that compiler there already, a rebuild takes about 45 minutes.
set -euo pipefail

cd .rattle/src/rattle
if [ -x build/rattle ]; then
  cp build/rattle build/rattle.previous
  ./bootstrap.sh build/rattle.previous
else
  ./bootstrap.sh
fi

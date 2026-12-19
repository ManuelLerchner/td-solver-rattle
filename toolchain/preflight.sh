#!/usr/bin/env bash
# Fails early if the bootstrap, which takes hours, can't succeed here. The limits are from Rattle's README.
set -euo pipefail

failed=0
require() { # NAME FOUND OK
  if [ "$3" = 1 ]; then echo "ok    $1: $2"; else echo "FAIL  $1: $2"; failed=1; fi
}
at_least() { [ "$1" -ge "$2" ] && echo 1 || echo 0; }

arch="$(uname -sm)"
require "x86-64 Linux" "$arch" "$([ "$arch" = "Linux x86_64" ] && echo 1 || echo 0)"
if grep -qw avx2 /proc/cpuinfo; then avx2=1; else avx2=0; fi
require "AVX2" "$([ $avx2 = 1 ] && echo yes || echo no)" "$avx2"

# A machine sold as 32 GiB reports a little less.
memory="$(awk '/^MemTotal/ { print int($2 / 1048576) }' /proc/meminfo)"
require "32 GiB of memory" "$memory GiB" "$(at_least "$memory" 30)"
disk="$(df -Pk . | awk 'NR == 2 { print int($4 / 1048576) }')"
require "20 GiB of free disk" "$disk GiB" "$(at_least "$disk" 20)"

cores="$(nproc)"
[ "$cores" -ge 12 ] || echo "note  $cores cores: the README's 4 to 6 hours are for 12"
exit "$failed"

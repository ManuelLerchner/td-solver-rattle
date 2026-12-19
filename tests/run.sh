#!/usr/bin/env bash
# Checks the proofs from scratch, what the examples evaluate to, that broken variants are rejected,
# and that the playground and the Rattle solver agree with the proofs.
# Compiles nothing for the page: `pixi run wasm` does that. Needs python3, node and rustc.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
antt=$root/.toolchain/antt
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
failed=0

pass() { echo "ok    $1"; }
fail() { echo "FAIL  $1"; failed=1; }

# Without --allow-holes or --allow-axioms, antt refuses holes and axioms.
if "$antt" check --no-cache src > "$scratch/log" 2>&1; then
  pass "proofs: $(tail -1 "$scratch/log")"
else
  cat "$scratch/log"
  fail "proofs"
fi

evaluates() { # NAME EXPECTED
  local found
  found="$("$antt" nf --no-cache src/SideExample.antt "$1" 2> /dev/null)" || found="an error"
  if [ "$found" = "$2" ]; then pass "$1"; else fail "$1: expected $2, found $found"; fi
}
evaluates lock_set_result "some ((true, false), (true, false), (false, false), (true, true), (false, false))"
evaluates calls_result "some ((true, false), (true, false), (true, false), false)"

# The change has to apply, and the refusal has to name the declaration that it breaks.
rejects() { # NAME FILE OLD NEW DECLARATION
  local copy=$scratch/$1 text status=0
  mkdir "$copy"
  cp -R src antt-project.json "$copy"
  ln -s "$root/.toolchain" "$copy/.toolchain"
  text="$(cat "src/$2")"
  if [[ $text != *"$3"* ]]; then fail "$1: src/$2 no longer has the text to change"; return; fi
  printf '%s\n' "${text%%"$3"*}$4${text#*"$3"}" > "$copy/src/$2"
  (cd "$copy" && "$antt" check --no-cache src) > "$copy/log" 2>&1 || status=$?
  if [ $status = 1 ] && grep -q "TypeMismatch: in \`$5\`" "$copy/log"; then
    pass "rejected: $1"
  else
    tail -20 "$copy/log"
    fail "$1: exit status $status, expected 1 and a type mismatch in $5"
  fi
}
rejects "a contribution replaces the old value" Side.antt \
  '((L k).widen (st.env k) d)' 'd' le_raised
rejects "reads are not recorded" Side.antt \
  'note (r.1) y x' 'r.1' ask_for_ok
rejects "widening may lose the old value" Side.antt \
  'leq a (widen a b) ≡ true' 'leq b (widen a b) ≡ true' le_raised
rejects "a wrong expected lock set" SideExample.antt \
  '≡ some ((true, false), (true, false), (false, false), (true, true)' \
  '≡ some ((true, true), (true, false), (false, false), (true, true)' lock_set

if python3 toolchain/extract.py --check && node tests/model.js; then pass "extracted solver"; else fail "extracted solver"; fi
if [ -e site/solver.wasm ]; then
  node tests/site.js || fail "playground"
  node tests/rattle.js || fail "Rattle solver"
else
  fail "playground: there is no site/solver.wasm, so run \`pixi run wasm\` first"
fi

exit $failed

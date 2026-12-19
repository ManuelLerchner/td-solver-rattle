// Runs solver.wasm: the solver in src/solver.rt, with web/playground.rs around it.
"use strict";
const TdSolver = (() => {
let module = null;

async function load(bytes) { module = await WebAssembly.compile(bytes); }

// Each answer gets a new instance, as one that has failed can't be used again.
function answer(text) {
  const { memory, space, answer_at } = new WebAssembly.Instance(module).exports;
  const bytes = new TextEncoder().encode(text), at = space(bytes.length);
  new Uint8Array(memory.buffer, at, bytes.length).set(bytes);
  const found = answer_at(at, bytes.length);
  return new TextDecoder().decode(new Uint8Array(memory.buffer, Number(BigInt.asUintN(32, found >> 32n)), Number(BigInt.asUintN(32, found))));
}

return { load, answer };
})();
if (typeof module !== "undefined") module.exports = TdSolver;

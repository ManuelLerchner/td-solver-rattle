// Tests the playground with site/solver.wasm: known results, refused input, and random systems.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const Sys = require("../site/system.js");
const examples = require("../site/examples.js");
const Graph = require("../site/graph.js");
const Solver = require("../site/solver.js");
const Model = require("./model.js");
const { randomSystems, largeSystems } = require("./systems.js");

async function main() {
await Solver.load(fs.readFileSync(path.join(__dirname, "../site/solver.wasm")));

const results = (text) => {
  const system = Sys.parse(text);
  return Object.fromEntries(Sys.solve(system).rows.filter((r) => r.solved || r.received).map((r) => [r.name, Sys.show(system, r.value)]));
};

const expected = {
  "Counting loop": { head: "[0, ∞]", body: "[0, ∞]", exit: "[10, ∞]" },
  "Lock sets": { u2: "{}", u3: "{}", u4: "{}", u5: "{}", u6: "{a}", u7: "{a}", u8: "{}", u11: "{}", u12: "{a}", u13: "{a, b}", u14: "{a, b}", u15: "{b}", u16: "{}", lock_g: "{a}" },
  "Recursive calls": { main: "{a}", entry: "{a}", exit: "{a}" },
  "Reaching definitions": { first: "{d1}", loop: "{d1, d2, d3}", left: "{d2}", right: "{d3}", end: "{d1, d2, d3}" },
};
assert.deepEqual(Object.keys(expected), examples.map((e) => e.name));
for (const { name, text } of examples) {
  const found = results(text);
  assert.deepEqual(found, expected[name], name);
}
console.log(`ok    ${examples.length} examples`);

// A graph has the unknowns of the equations, and an edge for each that an equation reads.
const reads = (e) => e === null || "lit" in e ? [] : "var" in e ? [e.var] : [...reads(e.left), ...reads(e.right)];
for (const { name, text, program, graph } of examples) {
  const system = Sys.parse(text);
  assert.ok(program, name);
  assert.deepEqual(Object.keys(graph.nodes).sort(), system.unknowns.map((u) => u.name).sort(), name);
  assert.deepEqual(graph.edges.map(([from, to]) => `${from} ${to}`).sort(),
    system.unknowns.flatMap((u) => [...new Set(reads(u.rhs))].map((from) => `${from} ${u.name}`)).sort(), name);
  for (const pair of Object.keys(graph.sides ?? {})) assert.ok(Graph.effects(system).some((e) => e.join(" ") === pair), `${name}: ${pair}`);
}
console.log("ok    the examples' graphs match their equations");

const refused = [
  ["", 1, /Start with a domain/], ["domain sign\na = 1", 1, /A domain is/], ["domain interval\n", 2, /no equations/],
  ["domain interval\na = b", 2, /"b" has no equation/], ["domain interval\na = 1\na = 2", 3, /two equations/],
  ["domain interval\na += 1", 2, /equation above/], ["domain interval\na = [2,1]", 2, /above the upper/],
  ["domain interval\na = 1 |", 2, /end of line/], ["domain interval\na = 1000001", 2, /at most/],
  ["domain interval\na = {x}", 2, /Expected an interval/], ["domain may {x}\na = {y}", 2, /not an element/],
  ["domain may {}\na = empty", 1, /at least one/], ["domain interval\na = 1\nsolve b", 3, /isn't an unknown/],
  ["domain interval\na = <script>", 2, /Unexpected character/], ["domain interval\na = " + "(".repeat(200), 2, /too deeply/],
];
for (const [text, line, message] of refused) {
  assert.throws(() => Sys.parse(text), (e) => e instanceof Sys.Mistake && e.line === line && message.test(e.message), text.slice(0, 60));
}
console.log(`ok    ${refused.length} mistakes are refused`);

// The solver of the proofs gives the same.
const systems = [...examples.map((e) => e.text), ...randomSystems(3000), ...Object.values(largeSystems(Sys.LIMITS.unknowns))].map(Sys.parse);
const rowsOf = (system, rows) => rows.map((r) => `${r.solved} ${Sys.show(system, r.value)}`);
for (const system of systems) assert.deepEqual(rowsOf(system, Sys.solve(system).rows), rowsOf(system, Model.solve(system)), Sys.input(system));
console.log(`ok    ${systems.length} systems: the page and the solver of the proofs agree on every value`);

// Systems at the size limit have to finish. A long chain is the deepest, and a dense one the busiest.
const n = Sys.LIMITS.unknowns;
for (const [name, text] of Object.entries(largeSystems(n))) {
  const start = performance.now();
  results(text);
  const ms = Math.round(performance.now() - start);
  assert.ok(ms < 10000, `${name} took ${ms} ms`);
  console.log(`ok    ${name} of ${n} unknowns: ${ms} ms`);
}
}

main().catch((error) => { console.error(error); process.exit(1); });

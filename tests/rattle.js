// Tests the Rattle solver, which rustc compiles for this machine: what the page shows as its input is Rust code that gives
// what the page shows as its output, and a large system is no problem.
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const Solver = require("../site/solver.js");
const Sys = require("../site/system.js");
const examples = require("../site/examples.js");
const { withCrates, glue } = require("../toolchain/wasm.js");
const { randomSystems } = require("./systems.js");

const CHAIN = 20000;
const chain = `interval ${CHAIN - 1} ${CHAIN} 0 lit 0 0 ` + [...Array(CHAIN - 1).keys()].map((i) => `0 + lit 1 1 var ${i}`).join(" ");

async function main() {
  await Solver.load(fs.readFileSync(path.join(__dirname, "../site/solver.wasm")));
  const systems = [...examples.map((e) => e.text), ...randomSystems(150)].map(Sys.parse);
  const calls = systems.map((system, i) => `#[test]
fn system_${i}() {
  same(${Sys.input(system)}, ${Sys.output(Sys.solve(system))});
}
`).join("");
  withCrates(null, (rustc, scratch) => {
    rustc("--crate-type", "rlib", "--crate-name", "playground", "--extern", "solver", glue);
    fs.writeFileSync(path.join(scratch, "shown.rs"), `
use solver::domains::{Interval::{self, *}, IntervalOp::*, May, Must, SetOp::*};
use solver::solver::{solve, Effect, Equation, Expr::*, Solution};

trait Plain { fn plain(&self) -> (u64, Option<u64>, bool); }
impl Plain for Interval { fn plain(&self) -> (u64, Option<u64>, bool) { match *self { Empty => (0, None, true), Range(a, b) => (a, b, false) } } }
impl Plain for May { fn plain(&self) -> (u64, Option<u64>, bool) { (self.0, None, false) } }
impl Plain for Must { fn plain(&self) -> (u64, Option<u64>, bool) { (self.0, None, false) } }

fn same<D: Plain>(found: Option<Solution<D>>, shown: Option<Solution<D>>) {
  let (found, shown) = (found.unwrap(), shown.unwrap());
  assert_eq!(found.solved, shown.solved);
  let plain = |values: &[D]| values.iter().map(Plain::plain).collect::<Vec<_>>();
  assert_eq!(plain(&found.values), plain(&shown.values));
}

#[test]
fn a_long_chain() {
  // The solver is recursive, and a thread can have a larger stack than the program itself.
  std::thread::Builder::new().stack_size(1 << 30).spawn(|| {
    let found = playground::answer("${chain}");
    assert_eq!(found.lines().last(), Some("true Range(${CHAIN - 1}, Some(${CHAIN - 1}))"));
  }).unwrap().join().unwrap();
}
${calls}`);
    const test = path.join(scratch, "shown");
    rustc("--test", "--extern", "solver", "--extern", "playground", "-A", "unused_imports", "-o", test, "shown.rs");
    const found = execFileSync(test, { encoding: "utf8" });
    assert.match(found, new RegExp(`test result: ok. ${systems.length + 1} passed; 0 failed`));
  });
  console.log(`ok    ${systems.length} systems: the input that the page shows is Rust code, and gives the output that it shows`);
  console.log(`ok    a chain of ${CHAIN} unknowns`);
}

main().catch((error) => { console.error(error.stdout ?? error); process.exit(1); });

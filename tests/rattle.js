// Compares the solver in src/*.rt with the one extracted from the proofs. The Rattle compiler takes hours to
// build, so this compiles the code with rustc, which accepts it once the contracts and Rattle's own attributes are gone.
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const Sys = require("../site/system.js");
const examples = require("../site/examples.js");
const { randomSystems, largeSystems } = require("./systems.js");
const root = path.join(__dirname, "..");

function prefix(system) {
  const index = new Map(system.unknowns.map((u, i) => [u.name, i]));
  const value = (v) => system.domain !== "interval" ? v.reduce((bits, b, i) => bits + (b ? 2 ** i : 0), 0)
    : v === null ? "empty" : `${v[0]} ${v[1] === Infinity ? "inf" : v[1]}`;
  const expr = (e) => e === null ? "bot" : "lit" in e ? `lit ${value(e.lit)}` : "var" in e ? `var ${index.get(e.var)}`
    : `${e.op} ${expr(e.left)} ${expr(e.right)}`;
  return [system.domain, system.elements.length, index.get(system.goal), system.unknowns.length,
    ...system.unknowns.map((u) => `${u.sides.length} ${u.sides.map((s) => `${index.get(s.to)} ${expr(s.value)} `).join("")}${expr(u.rhs)}`),
  ].join(" ");
}

const show = (system, v) => system.domain !== "interval" ? v.reduce((bits, b, i) => bits + (b ? 2 ** i : 0), 0)
  : v === null ? "empty" : `${v[0]}..${v[1] === Infinity ? "inf" : v[1]}`;

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "td-rattle-"));
try {
  const rustc = (...options) => execFileSync("rustc",
    ["--edition", "2024", "-O", "-C", "overflow-checks=on", "-D", "warnings", ...options], { cwd: scratch, stdio: "inherit" });
  for (const name of fs.readdirSync(path.join(root, "src")).filter((f) => f.endsWith(".rt"))) {
    const code = fs.readFileSync(path.join(root, "src", name), "utf8")
      .replace(/^\s*(#\[total\]|#\[derive\(Drop\)\]|#!\[targets\(.*\)\]|ghost .*)\n/gm, "")
      .replace(/^ *ensures \{.*\}(;?)\n/gm, "$1\n");
    fs.writeFileSync(path.join(scratch, name.replace(".rt", ".rs")), code);
  }
  rustc("--crate-type", "rlib", "--crate-name", "solver", "-o", "libsolver.rlib", "lib.rs");
  const driver = path.join(scratch, "driver");
  rustc("--extern", "solver=libsolver.rlib", "-o", driver, path.join(root, "tests/rattle_driver.rs"));
  const run = (lines, stdio) => execFileSync(driver, { input: lines.join("\n"), encoding: "utf8", maxBuffer: 1 << 28, stdio: ["pipe", "pipe", stdio] }).trim().split("\n");

  const systems = [...examples.map((e) => e.text), ...randomSystems(3000), ...Object.values(largeSystems(Sys.LIMITS.unknowns))].map(Sys.parse);
  const found = run(systems.map(prefix), "ignore");
  assert.equal(found.length, systems.length);
  systems.forEach((system, i) => {
    const expected = Sys.solve(system).rows.map((r) => `${r.solved}:${show(system, r.value)}`).join(" ");
    assert.equal(found[i], expected, `system ${i}:\n${prefix(system)}`);
  });
  console.log(`ok    Rattle solver: ${systems.length} systems agree with the extracted solver`);

  const n = 20000, expr = (i) => `+ lit 1 1 var ${i}`;
  const chain = `interval 0 ${n - 1} ${n} 0 lit 0 0 ` + [...Array(n - 1).keys()].map((i) => `0 ${expr(i)}`).join(" ");
  assert.equal(run([chain], "inherit")[0].split(" ").at(-1), `true:${n - 1}..${n - 1}`);
  console.log(`ok    Rattle solver: a chain of ${n} unknowns`);
} finally {
  fs.rmSync(scratch, { recursive: true });
}

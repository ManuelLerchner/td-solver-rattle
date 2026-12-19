// Compiles the solver in src/*.rt to site/solver.wasm, which the playground runs.
//
// Rattle's own compiler makes programs for x86-64 Linux only. But rustc accepts the code too, once the contracts and
// Rattle's own attributes are gone. Nothing proves that rustc keeps its meaning, so the tests compare the results.
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const root = path.join(__dirname, "..");

// Runs `use` with a function that compiles for `target`, in a folder that has the crate `solver`.
function withCrates(target, use) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "td-solver-"));
  const rustc = (...options) => execFileSync("rustc", ["--edition", "2024", "-O", "-C", "overflow-checks=on", "-D", "warnings",
    ...target ? ["--target", target] : [], "-L", scratch, ...options], { cwd: scratch, stdio: "inherit" });
  try {
    for (const name of fs.readdirSync(path.join(root, "src")).filter((f) => f.endsWith(".rt"))) {
      const code = fs.readFileSync(path.join(root, "src", name), "utf8")
        .replace(/^\s*(#\[total\]|#\[derive\(Drop\)\]|#!\[targets\(.*\)\]|ghost .*)\n/gm, "")
        .replace(/^ *ensures \{.*\}(;?)\n/gm, "$1\n");
      fs.writeFileSync(path.join(scratch, name.replace(".rt", ".rs")), code);
    }
    rustc("--crate-type", "rlib", "--crate-name", "solver", "lib.rs");
    return use(rustc, scratch);
  } finally {
    fs.rmSync(scratch, { recursive: true });
  }
}

const glue = path.join(root, "web/playground.rs");
module.exports = { withCrates, glue };

if (require.main === module) {
  const to = path.join(root, "site/solver.wasm");
  withCrates("wasm32-unknown-unknown", (rustc) => rustc("--crate-type", "cdylib", "--extern", "solver", "-C", "strip=symbols", "-C", "link-arg=-zstack-size=8388608", "-o", to, glue));
  console.log(`wrote site/solver.wasm, ${fs.statSync(to).size} bytes`);
}

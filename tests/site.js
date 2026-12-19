// Tests the playground's solver: known results, refused input, and random systems that AnTT evaluates as well.
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const Sys = require("../site/system.js");
const examples = require("../site/examples.js");
const root = path.join(__dirname, "..");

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

// A fixed seed, so that a failure can be repeated.
let seed = 20261219;
const random = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const pick = (xs) => xs[random(xs.length)];

function randomSystem(kind) {
  const n = 2 + random(6), name = () => `x${random(n)}`;
  const literal = kind === "interval"
    ? () => { const a = random(12); return pick(["empty", `${a}`, `[${a},${a + random(8)}]`, `[${a},inf]`]); }
    : () => pick(["empty", "all", "{p}", "{q}", "{p,r}", "{q,r}"]);
  const ops = kind === "interval" ? ["|", "|", "&", "+"] : ["|", "&", "-"];
  const expr = (d) => d === 0 || random(4) === 0 ? pick([literal, name, name])() : `(${expr(d - 1)} ${pick(ops)} ${expr(d - 1)})`;
  const lines = [kind === "interval" ? "domain interval" : `domain ${kind} {p, q, r}`];
  for (let i = 0; i < n; i++) {
    lines.push(`x${i} = ${expr(2)}`);
    for (let k = random(3); k > 0; k--) lines.push(`  ${name()} += ${expr(1)}`);
  }
  return lines.concat(`solve ${name()}`).join("\n");
}

// The same system as AnTT reads it, and the result as AnTT prints it.
function inAntt(system) {
  const index = new Map(system.unknowns.map((u, i) => [u.name, i])), sets = system.domain !== "interval";
  const value = (v) => sets ? `(${v[0]}, (${v[1]}, ${v[2]}))` : v === null ? "none" : `some (${v[0]}, ${v[1] === Infinity ? "none" : `some ${v[1]}`})`;
  const op = sets ? { "|": "union", "&": "meet", "-": "minus" } : { "|": "hull", "&": "common", "+": "plus" };
  const expr = (e) => "lit" in e ? `(lit (${value(e.lit)}))` : "var" in e ? `(var ${index.get(e.var)})` : `(app ${op[e.op]} ${expr(e.left)} ${expr(e.right)})`;
  const list = (xs) => xs.map((x) => `${x} ∷ `).join("") + "[]";
  const equations = list(system.unknowns.map((u) =>
    `record { rhs = ${expr(u.rhs)}; sides = ${list(u.sides.map((s) => `(${index.get(s.to)}, ${expr(s.value)})`))} }`));
  return { call: `answers ${sets ? `${system.domain}s` : "interval"} (${equations}) ${system.unknowns.length} 60 ${index.get(system.goal)}`, value };
}

const rounds = 150, systems = [];
for (let i = 0; i < rounds; i++) systems.push(randomSystem(["interval", "may", "must"][i % 3]));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "td-site-"));
try {
  fs.cpSync(path.join(root, "src"), path.join(scratch, "src"), { recursive: true });
  fs.copyFileSync(path.join(root, "antt-project.json"), path.join(scratch, "antt-project.json"));
  fs.symlinkSync(path.join(root, ".toolchain"), path.join(scratch, ".toolchain"));
  fs.appendFileSync(path.join(scratch, "src/Lib.antt"), "pub mod Random\n");
  const parsed = systems.map(Sys.parse), calls = parsed.map(inAntt);
  const of = (sets) => calls.filter((_, i) => (i % 3 !== 0) === sets);
  fs.writeFileSync(path.join(scratch, "src/Random.antt"), `
from std.Bool use Bool, false, not, true, ◌&&◌, ◌||◌
from std.List use List, [], ◌∷◌
from std.Nat use ℕ
from std.Option use Option, none, some
from td.Domains use Bounded, Interval, common, held, hull, interval, may, pair, plus
from td.Playground use answers
from td.System use Equation, Expr, app, lit, var

abbrev Set : Type 0
Set = Bool × (Bool × Bool)

abbrev mays : Bounded Set
mays = pair may (pair may may)

abbrev musts : Bounded Set
musts = pair held (pair held held)

abbrev each : (Bool → Bool → Bool) → Set → Set → Set
each f a b = (f (a.0) (b.0), (f (a.1.0) (b.1.0), f (a.1.1) (b.1.1)))

abbrev union : Set → Set → Set
union = each (λ a b. a || b)

abbrev meet : Set → Set → Set
meet = each (λ a b. a && b)

abbrev minus : Set → Set → Set
minus = each (λ a b. a && not b)

intervals : List (Option (List (Bool × Interval)))
intervals = ${of(false).map((c) => `${c.call} ∷\n  `).join("")}[]

sets : List (Option (List (Bool × Set)))
sets = ${of(true).map((c) => `${c.call} ∷\n  `).join("")}[]
`);
  const antt = (name) => execFileSync(path.join(root, ".toolchain/antt"), ["nf", "--no-cache", "src/Random.antt", name],
    { cwd: scratch, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 });
  // AnTT prints numbers in unary.
  const plain = (s) => s.replace(/[\s()]/g, "").replace(/((?:std\.Nat\.suc)*)std\.Nat\.zero/g, (_, sucs) => sucs.length / "std.Nat.suc".length);
  const printed = (sets) => parsed.map((system, i) => {
    if ((i % 3 !== 0) !== sets) return "";
    return `some${Sys.solve(system).rows.map((r) => `${r.solved},${calls[i].value(r.value)}∷`).join("")}[]∷`;
  }).join("") + "[]";
  assert.equal(plain(printed(false)), plain(antt("intervals")));
  assert.equal(plain(printed(true)), plain(antt("sets")));
} finally {
  fs.rmSync(scratch, { recursive: true });
}
console.log(`ok    ${rounds} random systems: AnTT and the JavaScript agree on every value`);

// Systems at the size limit have to finish. A long chain is the deepest, and a dense one the busiest.
const n = Sys.LIMITS.unknowns, range = [...Array(n).keys()];
const large = {
  chain: ["domain interval", "x0 = 0", ...range.slice(1).map((i) => `x${i} = x${i - 1} + 1`)],
  ring: ["domain interval", ...range.map((i) => `x${i} = 0 | x${(i + 1) % n} + 1`)],
  dense: ["domain may {a,b,c,d,e,f,g,h}", ...range.map((i) => `x${i} = {${"abcdefgh"[i % 8]}} | ${range.filter((j) => j % 6 === i % 6 || j === (i + 1) % n).map((j) => `x${j}`).join(" | ")}`)],
};
for (const [name, lines] of Object.entries(large)) {
  const start = performance.now();
  results(lines.join("\n"));
  const ms = Math.round(performance.now() - start);
  assert.ok(ms < 10000, `${name} took ${ms} ms`);
  console.log(`ok    ${name} of ${n} unknowns: ${ms} ms`);
}

// The solver of the proofs, as JavaScript that toolchain/extract.py generates, to compare the Rattle solver with. Run by
// itself, this compares it with AnTT's own evaluation, as nothing proves that translation either.
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const S = require("./extracted.js");
const Sys = require("../site/system.js");
const { randomSystems } = require("./systems.js");
const root = path.join(__dirname, "..");

// The values and operations of a domain, in the form that the extracted code uses.
function domainOf(system) {
  const { force } = S, bool = (b) => b ? S.yes : S.no, call = (f, a, b) => force(force(force(f)(a))(b));
  let bounded, ops, encode, decode;
  if (system.domain === "interval") {
    const [domain, hull, common, plus] = [0, 1, 2, 3].map((k) => S.intervals["f" + k]);
    bounded = domain;
    ops = { "|": hull, "&": common, "+": plus };
    encode = (v) => v === null ? S.none : S.some({ f0: v[0], f1: v[1] === Infinity ? S.none : S.some(v[1]) });
    decode = (x) => {
      const v = force(x);
      if (v.t === 0) return null;
      const pair = force(v.a[0]), high = force(pair.f1);
      return [force(pair.f0), high.t === 0 ? Infinity : force(high.a[0])];
    };
  } else {
    // A set over n elements is n - 1 nested pairs.
    const one = S.facts[system.domain === "may" ? "f0" : "f1"], n = system.elements.length;
    const nested = (leaf, join) => { let x = leaf; for (let k = 1; k < n; k++) x = join(leaf, x); return x; };
    bounded = nested(one, (a, b) => force(force(force(force(S.both_domains)(null))(null))(a))(b));
    const each = (f) => nested(f, (a, b) => force(force(force(force(S.both_operations)(null))(null))(a))(b));
    ops = { "|": each(S.facts.f2), "&": each(S.facts.f3), "-": each(S.facts.f4) };
    encode = (v) => v.slice(0, -1).reduceRight((rest, b) => ({ f0: bool(b), f1: rest }), bool(v[n - 1]));
    decode = (x) => {
      const out = [];
      for (let k = 1; k < n; k++) { const pair = force(x); out.push(force(pair.f0).t === 1); x = pair.f1; }
      out.push(force(x).t === 1);
      return out;
    };
  }
  const dom = force(force(bounded).fdom);
  return { bounded, ops, encode, decode, bot: dom.fbot, call, leq: (a, b) => call(dom.fleq, a, b).t === 1 };
}

// Its fuel. This solver is proved to terminate on every system that the page accepts, so this only has to be large.
const FUEL = 1000000;

// Whether each unknown is solved, and its value.
function solve(system) {
  const D = domainOf(system), index = new Map(system.unknowns.map((u, i) => [u.name, i]));
  const list = (items) => items.reduceRight((rest, x) => S.cons(x, rest), S.nil);
  const expr = (e) => e === null ? S.lit(D.bot) : "lit" in e ? S.lit(D.encode(e.lit))
    : "var" in e ? S.var(index.get(e.var)) : S.app(D.ops[e.op], expr(e.left), expr(e.right));
  const equations = list(system.unknowns.map((u) => ({
    frhs: expr(u.rhs), fsides: list(u.sides.map((s) => ({ f0: index.get(s.to), f1: expr(s.value) }))),
  })));
  let result = S.answers;
  for (const argument of [null, D.bounded, equations, system.unknowns.length, FUEL, index.get(system.goal)]) {
    result = S.force(S.force(result)(argument));
  }
  if (result.t === 0) throw new Error("The solver ran out of fuel.");
  const rows = [];
  for (let l = S.force(result.a[0]); l.t === 1; l = S.force(l.a[1])) {
    const row = S.force(l.a[0]);
    rows.push({ solved: S.force(row.f0).t === 1, value: D.decode(row.f1) });
  }
  return rows;
}

module.exports = { solve };
if (require.main !== module) return;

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

const rounds = 150, systems = randomSystems(rounds);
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
    return `some${solve(system).map((r) => `${r.solved},${calls[i].value(r.value)}∷`).join("")}[]∷`;
  }).join("") + "[]";
  assert.equal(plain(printed(false)), plain(antt("intervals")));
  assert.equal(plain(printed(true)), plain(antt("sets")));
} finally {
  fs.rmSync(scratch, { recursive: true });
}
console.log(`ok    ${rounds} random systems: AnTT and the extracted solver agree on every value`);

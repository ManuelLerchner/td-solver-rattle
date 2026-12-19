// Reads a system of equations, and solves it with the extracted solver in solver.js.
"use strict";
const TdSystem = (() => {
const S = typeof module !== "undefined" ? require("./solver.js") : TdSolver;

const LIMITS = { unknowns: 60, elements: 8, number: 1000000, text: 10000 };
const KEYWORDS = new Set(["domain", "solve", "interval", "may", "must", "empty", "all", "inf"]);
const TOKEN = /[ \t\r]+|#[^\n]*|(\n)|(\d+)|([A-Za-z_][A-Za-z0-9_']*)|(\+=|[=|&+\-()[\]{},])/y;

// Something wrong with the text, which the page shows at that line.
class Mistake extends Error {
  constructor(message, line) { super(message); this.line = line; }
}

function tokenize(text) {
  if (text.length > LIMITS.text) throw new Mistake(`The system is longer than ${LIMITS.text} characters.`, 1);
  const out = [];
  let line = 1;
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex, m = TOKEN.exec(text);
    if (!m) throw new Mistake(`Unexpected character "${String.fromCodePoint(text.codePointAt(at))}".`, line);
    if (m[1]) { out.push({ kind: "end", text: "end of line", line }); line++; }
    else if (m[2]) out.push({ kind: "number", text: m[2], line });
    else if (m[3]) out.push({ kind: KEYWORDS.has(m[3]) ? "keyword" : "name", text: m[3], line });
    else if (m[4]) out.push({ kind: "mark", text: m[4], line });
  }
  out.push({ kind: "end", text: "end of line", line }, { kind: "stop", text: "end of text", line });
  return out;
}

// Gives { domain, elements, unknowns: [{ name, line, rhs, sides: [{ to, value }] }], goal }. An expression is
// { lit }, { var } or { op, left, right }, and null is the least value. An unknown without an equation is
// allowed if something contributes to it.
function parse(text) {
  const tokens = tokenize(text);
  let i = 0, depth = 0;
  const peek = () => tokens[i];
  const is = (t) => peek().text === t && peek().kind !== "end" && peek().kind !== "stop";
  const fail = (message) => { throw new Mistake(message, peek().line); };
  const next = () => tokens[i++];
  const expect = (t) => is(t) ? next() : fail(`Expected "${t}", found ${shown()}.`);
  const shown = () => ["end", "stop"].includes(peek().kind) ? `the ${peek().text}` : `"${peek().text}"`;
  const name = (what) => peek().kind === "name" ? next().text
    : fail(peek().kind === "keyword" ? `"${peek().text}" is a reserved word.` : `Expected ${what}, found ${shown()}.`);
  const endLine = () => peek().kind === "end" ? next() : fail(`Unexpected ${shown()}.`);
  const blank = () => { while (peek().kind === "end") next(); };

  blank();
  if (!is("domain")) fail('Start with a domain: "domain interval", "domain may {a, b}" or "domain must {a, b}".');
  next();
  const kind = peek().text;
  if (!["interval", "may", "must"].includes(kind)) fail('A domain is "interval", "may {..}" or "must {..}".');
  next();
  const elements = [];
  if (kind !== "interval") {
    for (const e of names("an element")) {
      if (elements.includes(e)) fail(`"${e}" is listed twice.`);
      elements.push(e);
    }
    if (!elements.length) fail("A set domain needs at least one element.");
    if (elements.length > LIMITS.elements) fail(`A set domain can have up to ${LIMITS.elements} elements.`);
  }
  endLine();

  function names(what) {
    const out = [];
    expect("{");
    while (!is("}")) { out.push(name(what)); if (!is("}")) expect(","); }
    next();
    return out;
  }
  function number() {
    if (peek().kind !== "number") fail(`Expected a number, found ${shown()}.`);
    const n = Number(peek().text);
    if (n > LIMITS.number) fail(`Numbers can be at most ${LIMITS.number}.`);
    next();
    return n;
  }
  const known = new Map();
  const unknown = (n, line) => { if (!known.has(n)) known.set(n, line); return { var: n }; };

  function atom() {
    if (is("(")) {
      if (++depth > 100) fail("The parentheses are nested too deeply.");
      next();
      const e = union();
      expect(")");
      depth--;
      return e;
    }
    if (peek().kind === "name") { const t = next(); return unknown(t.text, t.line); }
    if (is("empty")) { next(); return { lit: kind === "interval" ? null : elements.map(() => false) }; }
    if (kind === "interval") {
      if (peek().kind === "number") { const n = number(); return { lit: [n, n] }; }
      if (is("[")) {
        next();
        const low = number();
        expect(",");
        const high = is("inf") ? (next(), Infinity) : number();
        expect("]");
        if (low > high) fail('The lower bound is above the upper one. Write "empty" for the empty interval.');
        return { lit: [low, high] };
      }
      fail(`Expected an interval or an unknown, found ${shown()}.`);
    }
    if (is("all")) { next(); return { lit: elements.map(() => true) }; }
    if (is("{")) {
      const line = peek().line, set = names("an element");
      for (const e of set) if (!elements.includes(e)) throw new Mistake(`"${e}" is not an element of the domain.`, line);
      return { lit: elements.map((e) => set.includes(e)) };
    }
    return fail(`Expected a set or an unknown, found ${shown()}.`);
  }
  const chain = (inner, ops) => () => {
    let left = inner();
    while (ops.some(is)) left = { op: next().text, left, right: inner() };
    return left;
  };
  const tight = chain(atom, kind === "interval" ? ["+"] : ["-"]);
  const union = chain(chain(tight, ["&"]), ["|"]);

  const equations = new Map();
  let goal = null, last = null;
  for (blank(); peek().kind !== "stop"; blank()) {
    const line = peek().line;
    if (is("solve")) {
      next();
      if (goal) fail('There is more than one "solve" line.');
      goal = { name: name("an unknown"), line };
    } else {
      const to = name("an unknown");
      if (is("+=")) {
        next();
        if (!last) throw new Mistake(`A side effect belongs to the equation above it, and there is none above "${to}".`, line);
        unknown(to, line);
        last.sides.push({ to, value: union(), line });
      } else {
        expect("=");
        if (equations.has(to)) throw new Mistake(`"${to}" has two equations. Combine them with "|" or "&".`, line);
        unknown(to, line);
        last = { name: to, line, rhs: union(), sides: [] };
        equations.set(to, last);
      }
    }
    endLine();
  }
  if (!equations.size) fail("There are no equations yet.");
  const targets = new Set([...equations.values()].flatMap((q) => q.sides.map((s) => s.to)));
  const unknowns = [...equations.values()];
  for (const [n, line] of known) {
    if (equations.has(n)) continue;
    if (!targets.has(n)) throw new Mistake(`"${n}" has no equation, and nothing contributes to it.`, line);
    unknowns.push({ name: n, line, rhs: null, sides: [] });
  }
  if (unknowns.length > LIMITS.unknowns) throw new Mistake(`There can be up to ${LIMITS.unknowns} unknowns.`, 1);
  if (goal && !known.has(goal.name)) throw new Mistake(`"${goal.name}" isn't an unknown of this system.`, goal.line);
  return { domain: kind, elements, unknowns, goal: goal ? goal.name : unknowns[equations.size - 1].name };
}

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

// Its fuel. The solver terminates on every system that this file accepts, so this only has to be large.
const FUEL = 1000000;

// Hands the system to the extracted solver, and reads its answer. The rows are in the order of the unknowns. For each, `raw`
// is the value as the extracted code has it, and `value` the same for people.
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
    rows.push({ name: system.unknowns[rows.length].name, solved: S.force(row.f0).t === 1, raw: row.f1, value: D.decode(row.f1) });
  }
  // An unknown that nothing read can still hold what solved equations contributed to it.
  system.unknowns.forEach((u, i) => { if (rows[i].solved) for (const s of u.sides) rows[index.get(s.to)].received = true; });
  return { rows, checked: check(system, D, rows, index) };
}

// Evaluates every solved equation again, as nothing proves the translation to JavaScript.
function check(system, D, rows, index) {
  let count = 0;
  const value = (e) => e === null ? D.bot : "lit" in e ? D.encode(e.lit)
    : "var" in e ? read(index.get(e.var)) : D.call(D.ops[e.op], value(e.left), value(e.right));
  const read = (i) => { if (!rows[i].solved) throw new Error(`${rows[i].name} was read and not solved.`); return rows[i].raw; };
  const below = (e, i) => {
    if (!D.leq(value(e), rows[i].raw)) throw new Error(`The result for ${rows[i].name} is too small.`);
    count++;
  };
  if (!rows[index.get(system.goal)].solved) throw new Error(`${system.goal} was not solved.`);
  system.unknowns.forEach((u, i) => {
    if (!rows[i].solved) return;
    if (u.rhs) below(u.rhs, i);
    for (const s of u.sides) below(s.value, index.get(s.to));
  });
  return count;
}

function show(system, v) {
  if (system.domain === "interval") return v === null ? "empty" : `[${v[0]}, ${v[1] === Infinity ? "∞" : v[1]}]`;
  return `{${system.elements.filter((_, i) => v[i]).join(", ")}}`;
}

// The call of `answers` in src/Playground.antt that `solve` makes, as AnTT would read it. For sets, `mays`, `union` and
// so on stand for the domain and its operations on tuples with one fact for each element.
function input(system, fuel = FUEL) {
  const D = domainOf(system), index = new Map(system.unknowns.map((u, i) => [u.name, i])), sets = system.domain !== "interval";
  const names = sets ? { "|": "union", "&": "meet", "-": "minus" } : { "|": "hull", "&": "common", "+": "plus" };
  const lit = (v) => { const text = inAntt(system, v); return `(lit ${text.startsWith("some") ? `(${text})` : text})`; };
  const expr = (e) => e === null ? lit(D.decode(D.bot)) : "lit" in e ? lit(e.lit)
    : "var" in e ? `(var ${index.get(e.var)})` : `(app ${names[e.op]} ${expr(e.left)} ${expr(e.right)})`;
  const equations = system.unknowns.map((u, i) => `    -- ${i}: ${u.name}
    record {
      rhs = ${expr(u.rhs).slice(1, -1)};
      sides = ${u.sides.map((s) => `(${index.get(s.to)}, ${expr(s.value).slice(1, -1)}) ∷ `).join("")}[] } ∷
`).join("");
  return `answers ${sets ? `${system.domain}s` : "interval"}
  (
${equations}    [])
  ${system.unknowns.length} -- unknowns
  ${fuel} -- fuel
  ${index.get(system.goal)} -- goal: ${system.goal}`;
}

// The answer of that call: for each unknown whether it is solved, and its value.
function output(system, { rows }) {
  return `some (
${rows.map((r) => `  (${r.solved}, ${inAntt(system, r.value)}) ∷ -- ${r.name}\n`).join("")}  [])`;
}

function inAntt(system, v) {
  if (system.domain !== "interval") return v.length === 1 ? String(v[0]) : v.map(String).reduceRight((rest, b) => `(${b}, ${rest})`);
  return v === null ? "none" : `some (${v[0]}, ${v[1] === Infinity ? "none" : `some ${v[1]}`})`;
}

return { parse, solve, show, input, output, Mistake, LIMITS };
})();
if (typeof module !== "undefined") module.exports = TdSystem;

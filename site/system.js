// Reads a system of equations, and has the solver in solver.wasm solve it.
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

// Numbers the unknowns, as the solver knows them by their position.
const numbers = (system) => new Map(system.unknowns.map((u, i) => [u.name, i]));
// A set has a bit for each element, and the first element has the lowest one.
const bits = (v) => v.reduce((sum, b, i) => sum + (b ? 2 ** i : 0), 0);

// The system as web/playground.rs reads it.
function prefix(system) {
  const index = numbers(system);
  const value = (v) => system.domain !== "interval" ? bits(v) : v === null ? "empty" : `${v[0]} ${v[1] === Infinity ? "inf" : v[1]}`;
  const expr = (e) => e === null ? "bot" : "lit" in e ? `lit ${value(e.lit)}` : "var" in e ? `var ${index.get(e.var)}`
    : `${e.op} ${expr(e.left)} ${expr(e.right)}`;
  return [system.domain, index.get(system.goal), system.unknowns.length,
    ...system.unknowns.map((u) => `${u.sides.length} ${u.sides.map((s) => `${index.get(s.to)} ${expr(s.value)} `).join("")}${expr(u.rhs)}`),
  ].join(" ");
}

// Has the solver solve the system. The rows are in the order of the unknowns. For each, `raw` is the value as the solver
// gives it, and `value` the same for people.
function solve(system) {
  const answer = S.answer(prefix(system));
  // It has fuel for billions of steps, so this doesn't happen to a system of this size.
  if (answer === "None") throw new Error("The solver ran out of fuel.");
  const rows = answer.split("\n").map((line, i) => {
    const at = line.indexOf(" "), raw = line.slice(at + 1);
    return { name: system.unknowns[i].name, solved: line.slice(0, at) === "true", raw, value: valueOf(system, raw) };
  });
  // An unknown that nothing read can still hold what solved equations contributed to it.
  const index = numbers(system);
  system.unknowns.forEach((u, i) => { if (rows[i].solved) for (const s of u.sides) rows[index.get(s.to)].received = true; });
  return { rows };
}

// Numbers can be larger than JavaScript's own.
function valueOf(system, raw) {
  if (system.domain !== "interval") {
    const set = raw.endsWith("(u64::MAX)") ? null : BigInt(raw.slice(raw.indexOf("(") + 1, -1));
    return system.elements.map((_, i) => set === null || (set >> BigInt(i) & 1n) === 1n);
  }
  const range = /^Range\((\d+), (?:None|Some\((\d+)\))\)$/.exec(raw);
  return range ? [BigInt(range[1]), range[2] ? BigInt(range[2]) : Infinity] : null;
}

function show(system, v) {
  if (system.domain === "interval") return v === null ? "empty" : `[${v[0]}, ${v[1] === Infinity ? "∞" : v[1]}]`;
  return `{${system.elements.filter((_, i) => v[i]).join(", ")}}`;
}

// The call that web/playground.rs makes, in Rust.
function input(system) {
  const index = numbers(system), name = { may: "May", must: "Must" }[system.domain];
  const ops = { "|": name ? "Union" : "Hull", "&": name ? "Intersection" : "Common", "+": "Plus", "-": "Difference" };
  const value = (v) => name ? `${name}(0b${bits(v).toString(2)})` : v === null ? "Empty" : `Range(${v[0]}, ${v[1] === Infinity ? "None" : `Some(${v[1]})`})`;
  const least = { interval: "Empty", may: "May(0)", must: "Must(u64::MAX)" }[system.domain];
  const expr = (e) => e === null ? `Lit(${least})` : "lit" in e ? `Lit(${value(e.lit)})` : "var" in e ? `Var(${index.get(e.var)})`
    : `App(${ops[e.op]}, Box::new(${expr(e.left)}), Box::new(${expr(e.right)}))`;
  const equations = system.unknowns.map((u, i) => `    // ${i}: ${u.name}
    Equation {
      effects: vec![${u.sides.map((s) => `Effect { to: ${index.get(s.to)}, value: ${expr(s.value)} }`).join(", ")}],
      rhs: ${expr(u.rhs)},
    },
`).join("");
  return `solve(
  &[
${equations}  ],
  ${index.get(system.goal)}, // goal: ${system.goal}
  u32::MAX, // fuel
)`;
}

// What that call returns.
function output({ rows }) {
  const list = (key) => rows.map((r) => `    ${r[key]}, // ${r.name}\n`).join("");
  return `Some(Solution {
  solved: vec![
${list("solved")}  ],
  values: vec![
${list("raw")}  ],
})`;
}

return { parse, prefix, solve, show, input, output, Mistake, LIMITS };
})();
if (typeof module !== "undefined") module.exports = TdSystem;

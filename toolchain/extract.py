#!/usr/bin/env python3
"""Turns checked AnTT definitions into JavaScript: tests/extracted.js, which the tests compare the Rattle solver with.

`antt print --standalone` gives every definition that the solver needs as core text. This translates the
terms one by one and leaves out types and proofs. Arguments are lazy, as a strict translation would run
both branches of every choice. Nothing proves this translation, so the tests compare its results with AnTT's.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODULE = "src/Playground.antt"
EXPORTS = ["answers", "intervals", "facts", "both_domains", "both_operations"]
CONSTRUCTORS = {
    "nil": "std.List.Defs.[]", "cons": "std.List.Defs.◌∷◌", "some": "std.Option.some", "none": "std.Option.none",
    "yes": "std.Bool.true", "no": "std.Bool.false",
    "lit": "td.System.lit", "var": "td.System.var", "app": "td.System.app",
}

NAT = "std.Nat.ℕ"
# Replaced by hand, as these would otherwise use stack for each step of a number, or for each earlier update.
NATIVE = {
    "std.Nat.◌+◌": "(a) => (b) => add(F(a), F(b))",
    "td.Domains.at_most": "(a) => (b) => F(a) <= F(b) ? TRUE : FALSE",
    "std.Nat.ℕ_discrete": "(a) => (b) => ({ t: F(a) === F(b) ? 0 : 1, a: [E] })",
    "td.Side.upd": "(K) => (A) => (eq) => (f) => (k) => (a) => update(f, k, a)",
    "td.Side.set": "(K) => (D) => (eq) => (f) => (k) => (a) => update(f, k, a)",
    # A value moves along a path between types. Playground.antt gives all unknowns one type, so it stays as it is.
    "std.Path.subst": "(A) => (P) => (x) => (y) => (p) => (u) => F(u)",
}
# The code of a type or of a proof about equality: never looked at by what is left.
OPAQUE = {"Path", "Type", "hcom", "coe", "Sub", "com"}

# The result of what makes a type, or a proof.
ERASED = re.compile(r'Type \S+$|"(std\.Path\.◌≡◌|std\.Nat\.◌[≤<]◌|Prim\.⊥)"')

TOKEN = re.compile(r'\s+|("(?:[^"]*)")|([()\[\]{};,=:.]|⟨|⟩|λ|→|×|↦|∧|∨|@)|([^\s()\[\]{};,=:.⟨⟩λ→×↦∧∨@"]+)')


class Refused(Exception):
    pass


def tokens(text):
    out, at = [], 0
    while at < len(text):
        m = TOKEN.match(text, at)
        if not m:
            raise Refused(f"unknown text: {text[at:at + 40]!r}")
        at = m.end()
        if m.group(1):
            out.append(("name", m.group(1)[1:-1]))
        elif m.group(2):
            out.append(("mark", m.group(2)))
        elif m.group(3):
            out.append(("word", m.group(3)))
    return out


class Parser:
    """Terms are tuples: var, global, lam, app, let, elim, record, get, and erased for types and proofs."""

    def __init__(self, text, types):
        self.t, self.i, self.types = tokens(text), 0, types
        self.scope = []

    def peek(self, k=0):
        return self.t[self.i + k] if self.i + k < len(self.t) else ("end", "")

    def at(self, value):
        return self.peek() in (("mark", value), ("word", value))

    def take(self, value=None):
        token = self.peek()
        if value is not None and token[1] != value:
            raise Refused(f"expected {value!r}, found {token[1]!r} after {self.t[max(0, self.i - 8):self.i]}")
        self.i += 1
        return token[1]

    def skip_group(self):
        depth = 0
        while True:
            token = self.take()
            if self.peek()[0] == "end" and depth == 0 and token == "":
                raise Refused("unbalanced text")
            depth += (token in "([{⟨" and token != "") - (token in ")]}⟩" and token != "")
            if depth == 0:
                return

    def whole(self):
        term = self.term()
        if self.peek()[0] != "end":
            raise Refused(f"text is left over: {self.t[self.i:self.i + 8]}")
        return term

    def term(self):
        if self.at("λ"):
            self.take()
            names = []
            while not self.at("."):
                if self.at("["):
                    self.skip_group()
                else:
                    names.append(self.take())
            self.take(".")
            return self.under(names, lambda: ("lam", names, self.term()))
        if self.at("let"):
            self.take()
            name = self.take()
            self.take(":")
            self.term()
            self.take("=")
            value = self.term()
            self.take("in")
            return self.under([name], lambda: ("let", name, value, self.term()))
        if self.at("⟨"):
            self.take()
            names = []
            while not self.at("⟩"):
                names.append(self.take())
            self.take("⟩")
            self.under(names, self.term)
            return ("erased",)
        return self.arrows()

    def under(self, names, body):
        self.scope.append(names)
        try:
            return body()
        finally:
            self.scope.pop()

    def arrows(self):
        # `(x : A) → B`
        if self.at("(") and self.peek(1)[0] in ("word", "name") and self.peek(2) == ("mark", ":"):
            self.take()
            name = self.take()
            self.take(":")
            self.term()
            self.take(")")
            self.take()
            self.under([name], self.term)
            return ("erased",)
        left = self.application()
        if self.at("→") or self.at("×"):
            self.take()
            self.term()
            return ("erased",)
        return left

    def starts_atom(self):
        kind, value = self.peek()
        if kind == "mark":
            return value in "({[λ⟨"
        return kind in ("name", "word") and value not in ("in",)

    def application(self):
        if self.at("elim"):
            return self.elim()
        if self.peek()[1] in OPAQUE and self.peek()[0] == "word":
            self.take()
            while self.starts_atom() or self.at("@") or self.at("."):
                if self.peek()[0] == "mark" and self.peek()[1] in "([{⟨":
                    self.skip_group()
                else:
                    self.take()
            return ("erased",)
        head, args = self.atom(), []
        while True:
            if self.at("@"):
                self.take()
                self.atom()
                head, args = ("erased",), []
            elif self.starts_atom():
                args.append(self.atom())
            else:
                break
        return ("app", head, args) if args else head

    def elim(self):
        self.take("elim")
        data = self.take()
        if self.at("{"):
            self.skip_group()
        args = []
        while self.starts_atom():
            args.append(self.atom())
        if data not in self.types:
            raise Refused(f"elim of the unknown type {data}")
        params, constructors = self.types[data]
        args = args[params + 1:]  # the parameters and the motive
        methods, rest = args[:len(constructors)], args[len(constructors):]
        if len(methods) != len(constructors):
            raise Refused(f"elim of {data} without all of its cases")
        return ("elim", data, methods, rest)

    def atom(self):
        kind, value = self.peek()
        if kind == "mark" and value == "(":
            self.take()
            inner = self.term()
            parts = [inner]
            while self.at(","):
                self.take()
                parts.append(self.term())
            self.take(")")
            if len(parts) > 1:
                raise Refused("a tuple in core text")
            return self.projections(inner)
        if kind == "word" and value == "record":
            self.take()
            self.take("{")
            fields = []
            while not self.at("}"):
                name = self.take()
                self.take("=")
                fields.append((name, self.term()))
                if self.at(";"):
                    self.take()
            self.take("}")
            return self.projections(("record", fields))
        if kind == "word" and value == "Type":
            self.take()
            self.take()
            return ("erased",)
        if kind in ("name", "word"):
            self.take()
            if any(value in names for names in self.scope):
                found = ("var", value)
            elif kind == "name":
                found = ("global", value)
                if self.at("{"):
                    self.skip_group()
            else:
                raise Refused(f"{value!r} is not in scope")
            return self.projections(found)
        raise Refused(f"unexpected {value!r}")

    def projections(self, term):
        while self.at(".") and self.peek(1)[0] == "word":
            self.take()
            term = ("get", term, self.take())
        return term


class Program:
    """What `antt print` gave: the data types, their constructors and the body of each definition."""

    def __init__(self):
        self.types = {}  # data type -> (number of parameters, [(constructor, [is each argument recursive])])
        self.constructors = {}  # constructor -> (its type, its position, its number of arguments)
        self.bodies, self.sealed, self.erased = {}, {}, set()

    def read(self, text):
        data = None
        for line in text.splitlines():
            if not line.strip():
                data = None
            elif line.startswith('data "'):
                data = line.split('"')[1]
                header = line[len(f'data "{data}"'):].rsplit(":", 1)[0]
                self.types[data] = (len(re.findall(r"\(\S+ : ", re.sub(r"^\s*\{[^}]*\}", "", header))), [])
                self.erased.add(data)
            elif line.startswith('record "'):
                self.erased.add(line.split('"')[1])
                data = None
            elif line.startswith('  "') and data:
                self.constructor(data, line.strip())
            elif line.startswith('sealed "'):
                name = line.split('"')[1]
                self.sealed[name] = re.search(r'↦ "([^"]*)"', line).group(1)
            elif line.startswith('"'):
                name, rest = line[1:].split('"', 1)
                rest = re.sub(r"^\s*\{[^}]*\}", "", rest).strip()
                if rest.startswith("= "):
                    self.bodies[name] = rest[2:]
                elif rest.startswith(": ") and ERASED.match(self.arguments(rest[2:])[-1]):
                    self.erased.add(name)

    def constructor(self, data, line):
        name, kind = re.match(r'"([^"]*)" : (.*)$', line).groups()
        if any(known == name for known, _ in self.types[data][1]):
            return
        recursive = [self.ends_in(part, data) for part in self.arguments(kind)[:-1]]
        self.types[data][1].append((name, recursive))
        self.constructors[name] = (data, len(self.types[data][1]) - 1, len(recursive))

    @staticmethod
    def arguments(kind):
        """What stands before each top-level arrow of a type, then the result."""
        parts, depth, start, i = [], 0, 0, 0
        while i < len(kind):
            if kind[i] == '"':
                i = kind.index('"', i + 1)
            elif kind[i] in "([{":
                depth += 1
            elif kind[i] in ")]}":
                depth -= 1
            elif kind[i] == "→" and depth == 0:
                parts.append(kind[start:i].strip())
                start = i + 1
            i += 1
        return parts + [kind[start:].strip()]

    @staticmethod
    def ends_in(part, data):
        """Is this argument the type itself, or a function to it?"""
        while part.startswith("(") and part.endswith(")"):
            part = re.sub(r"^\(\S+ : ", "(", part)[1:-1].strip()
        return part.split("→")[-1].strip().startswith(f'"{data}"')


class Emitter:
    """Writes the JavaScript of each definition that is wanted, starting from the exports.

    A record becomes an object with the fields f0, f1 and so on, or the field's own name after an f. Data becomes
    `{ t, a }`, the constructor's position and its arguments. A number stays a number, and a function takes one
    argument at a time. Any argument or field may be a delayed `T`, which `F` computes.
    """

    def __init__(self, program):
        self.p, self.wanted, self.done, self.out = program, [], set(), []

    def ident(self, name):
        plain = re.sub(r"[^A-Za-z0-9_]", lambda m: f"${ord(m.group()):x}$" if m.group() != "." else "$", name)
        return "v_" + plain

    def want(self, name):
        """The JavaScript name of a definition, which is then translated too."""
        if name not in self.done:
            self.done.add(name)
            self.wanted.append(name)
        return self.ident(name)

    def define(self, name):
        if name in NATIVE:
            body = NATIVE[name]
        elif name in self.p.sealed:
            body = self.strict(("global", self.p.sealed[name]))
        elif name in self.p.bodies:
            try:
                body = self.strict(Parser(self.p.bodies[name], self.p.types).whole())
            except Refused as error:
                raise Refused(f"{name}: {error}") from None
        else:
            raise Refused(f"{name} has no definition")
        self.out.append(f"const {self.ident(name)} = new T(() => {body});")

    def strict(self, term):
        """JavaScript for the value, with its outermost constructor computed."""
        kind = term[0]
        if kind == "erased":
            return "E"
        if kind == "var":
            return f"F({self.ident(term[1])})"
        if kind == "global":
            return self.constant(term[1], [])
        if kind == "lam":
            return "".join(f"({self.ident(n)}) => " for n in term[1]) + self.body(term[2])
        if kind == "let":
            name = self.ident(term[1])
            return f"(() => {{ const {name} = {self.lazy(term[2])}; return {self.strict(term[3])}; }})()"
        if kind == "record":
            return "({" + ", ".join(f"f{n}: {self.lazy(v)}" for n, v in term[1]) + "})"
        if kind == "get":
            return f"F({self.strict(term[1])}.f{term[2]})"
        if kind == "elim":
            return self.elim(term)
        if kind == "app":
            head, args = term[1], term[2]
            if head[0] == "global":
                return self.constant(head[1], args)
            return self.call(self.strict(head), args)
        raise Refused(f"no translation of {kind}")

    def body(self, term):
        js = self.strict(term)
        return f"({js})" if js.startswith("{") else js

    def call(self, function, args):
        if not args:
            return function
        if function.startswith("("):
            function = f"({function})"
        for a in args:
            function = f"F({function}({self.lazy(a)}))"
        return function

    def constant(self, name, args):
        """A definition or a constructor at its arguments. A constructor may have too few of them."""
        if name in self.p.erased:
            return "E"
        if name in self.p.constructors:
            data, tag, arity = self.p.constructors[name]
            if len(args) < arity:
                names = [f"c{i}" for i in range(arity)]
                return self.call("(" + "".join(f"({n}) => " for n in names) + self.build(data, tag, names) + ")", args)
            return self.build(data, tag, [self.lazy(a) for a in args])
        return self.call(f"F({self.want(name)})", args)

    def build(self, data, tag, fields):
        if data == NAT:
            return "0" if tag == 0 else f"add(F({fields[0]}), 1)"
        if data == "std.Bool.Bool":
            return ["FALSE", "TRUE"][tag]
        return f"({{ t: {tag}, a: [{', '.join(fields)}] }})"

    def elim(self, term):
        _, data, methods, rest = term
        if not rest:
            return f"(x) => {self.elim_at(data, methods, 'x')}"
        return self.call(self.elim_at(data, methods, self.lazy(rest[0])), rest[1:])

    def elim_at(self, data, methods, scrutinee):
        """A match with one case for each constructor. For a recursive argument, a case also gets the match's result there."""
        cases = []
        for method, (_, recursive) in zip(methods, self.p.types[data][1]):
            code = self.strict(method)
            for i, again in enumerate(recursive):
                field = "new T(() => s - 1)" if data == NAT else f"s.a[{i}]"
                code = f"F(({code})({field}))"
                if again and data == NAT:
                    code = f"F(({code})(new T(() => go(s - 1))))"
                elif again:
                    code = f"F(({code})(below(go, {field})))"
            cases.append(code)
        if data == NAT:
            choice = f"s === 0 ? {cases[0]} : {cases[1]}"
        else:
            choice = " : ".join([f"s.t === {i} ? {c}" for i, c in enumerate(cases[:-1])] + [cases[-1] if cases else "E"])
        return f"(() => {{ const go = (z) => {{ const s = F(z); return {choice}; }}; return go({scrutinee}); }})()"

    def lazy(self, term):
        """JavaScript for an argument, which is computed only if something looks at it."""
        kind = term[0]
        if kind == "erased" or (kind == "global" and term[1] in self.p.erased):
            return "E"
        if kind == "var":
            return self.ident(term[1])
        if kind == "global" and term[1] not in self.p.constructors:
            return self.want(term[1])
        if kind == "lam":
            return self.strict(term)
        return f"new T(() => {self.strict(term)})"


RUNTIME = """\
// Generated by toolchain/extract.py from the checked definitions in src/. Do not edit.
"use strict";
const TdSolver = (() => {
// A delayed value, computed at most once.
class T { constructor(f) { this.f = f; this.v = undefined; } }
const F = (x) => {
  if (!(x instanceof T)) return x;
  if (x.f !== null) { const f = x.f; x.v = F(f()); x.f = null; }
  return x.v;
};
// Stands for a type or a proof.
const E = Object.freeze({ erased: true });
const FALSE = Object.freeze({ t: 0, a: [] }), TRUE = Object.freeze({ t: 1, a: [] });
const add = (a, b) => {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new RangeError("a number is too large");
  return sum;
};
// A function from unknowns, which are numbers, that differs from `f` at `k`.
const update = (f, k, a) => {
  const old = F(f), table = new Map(old.table), base = old.table ? old.base : old;
  table.set(F(k), a);
  const changed = (j) => { const at = F(j); return F(table.has(at) ? table.get(at) : base(at)); };
  return Object.assign(changed, { table, base });
};
const below = (go, x) => new T(() => { const v = F(x); return typeof v === "function" ? (y) => go(v(y)) : go(v); });
"""


def core(name):
    """The core text of a checked definition, and of all that it needs."""
    run = subprocess.run([ROOT / ".toolchain/antt", "print", "--standalone", MODULE, name],
                         cwd=ROOT, capture_output=True, text=True, check=False)
    if run.returncode != 0:
        raise Refused(f"antt print {name}:\n{run.stdout[-2000:]}{run.stderr[-2000:]}")
    return run.stdout


def extract():
    program = Program()
    for name in EXPORTS:
        program.read(core(name))
    emitter = Emitter(program)
    roots = {name: emitter.want(f"td.Playground.{name}") for name in EXPORTS}
    while emitter.wanted:
        emitter.define(emitter.wanted.pop())
    built = []
    for short, name in CONSTRUCTORS.items():
        data, tag, arity = program.constructors[name]
        names = [f"c{i}" for i in range(arity)]
        built.append(f"{short}: " + (f"({', '.join(names)}) => " if arity else "") + emitter.build(data, tag, names))
    exports = [f"{name}: F({code})" for name, code in roots.items()]
    return (RUNTIME + "\n".join(sorted(emitter.out)) + "\nreturn { force: F, " + ", ".join(built + exports) + " };\n})();\n"
            + 'if (typeof module !== "undefined") module.exports = TdSolver;\n')


if __name__ == "__main__":
    target = ROOT / "tests/extracted.js"
    try:
        code = extract()
    except Refused as error:
        sys.exit(f"error: {error}")
    if sys.argv[1:] == ["--check"]:
        if target.read_text() != code:
            sys.exit("error: tests/extracted.js is out of date. Run `pixi run extract`.")
        print("tests/extracted.js is up to date")
    else:
        target.parent.mkdir(exist_ok=True)
        target.write_text(code)
        print(f"wrote {target.relative_to(ROOT)}, {len(code)} bytes")

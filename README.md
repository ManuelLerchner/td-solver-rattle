# td-solver-rattle

A verified top-down solver for abstract interpretation, with side effects. Given a system of inequalities `σ x ⊒ rhs x σ`, it solves only the unknowns that the one you ask for depends on.

The solver and its proofs are written in AnTT, the proof language of [Rattle](https://github.com/anthropics/rattle). They are the specification of the efficient implementation in [`src/solver.rt`](src/solver.rt), **whose contracts are proved as well**: every result that it returns is correct. The verified solver itself runs inside AnTT's evaluator, for small examples. The [playground](#playground) runs the Rattle code.

## Running it

You need [pixi](https://pixi.sh), which brings everything else. On macOS the C compiler also needs Apple's command line tools.

```sh
pixi run setup       # build the proof checker, about 10 minutes, once
pixi run test        # check the proofs and examples, a few seconds
pixi run run-calls   # solve an example
```

`run-calls` analyses a recursive function that is called with different locks held, and prints

```
some ((true, false), (true, false), (true, false), false)
```

for the unknowns `main`, `entry`, `exit` and `reached`. A pair says whether the locks `a` and `b` are surely held. The last `false` says that the call isn't ruled out. To try your own system, edit `calls` in [`src/SideExample.antt`](src/SideExample.antt).

## Playground

```sh
pixi run playground   # then open http://127.0.0.1:8000
```

Write a system of equations over intervals or sets, and the page solves it as you type. Everything runs in the browser: the solver is [`src/solver.rt`](src/solver.rt), compiled to WebAssembly.

`toolchain/wasm.js` removes the contracts, and has `rustc` compile what is left to `site/solver.wasm`. Rattle's own compiler makes programs for x86-64 Linux only. Nothing proves that `rustc` keeps the meaning of the code, so the tests compare this file with the model on 3,000 random systems. For that, `toolchain/extract.py` generates JavaScript from the checked definitions in `src/Playground.antt`, as `tests/extracted.js`. After a change to the model, run `pixi run extract`. That translation isn't verified either, and the tests compare it with AnTT's own evaluation.

`.github/workflows/pages.yml` publishes `site/` to GitHub Pages from `main`.

## What is proved

For the side-effecting solver, in [`src/Side.antt`](src/Side.antt):

- **`partial_solution`**: if the solver returns, its result is a partial post-solution. The unknown you asked for is solved. Every solved unknown reads only solved unknowns, is above its right-hand side, and has all its side effects accounted for.
- **`total_correctness`**: the solver returns, given a finite list of unknowns that is closed under reads and side effects, and a height for each domain that every strict widening step lowers.

[`src/System.antt`](src/System.antt) carries both over to equations as the playground reads them: `correct` and `terminates` are about the expressions that you write. [`src/Domains.antt`](src/Domains.antt) has the intervals and sets, with the heights that termination needs.

[`src/Solver.antt`](src/Solver.antt) has partial correctness for the plain solver, without side effects. [`src/Machine.antt`](src/Machine.antt) describes right-hand sides as state machines without closures, and proves that each step is one node of the trees that the solver uses. That is the form planned for Rattle.

There are no axioms or holes. The tests check this, and also that broken variants of the solver are rejected.

## Where it comes from

This follows the Isabelle theories `TD_plain.thy` and `TD_side.thy` in `stilscher/td-verification`. The side-effecting solver differs on purpose:

- **Values only grow.** An update widens the old value and never replaces it, so a contribution survives when its target is evaluated again.
- **Any unknown can receive side effects**, including local ones. A global is an unknown whose right-hand side answers `bot`.
- **Each unknown has its own value type.**

## Publications

- Baudouin Le Charlier, Pascal Van Hentenryck. [A Universal Top-Down Fixpoint Algorithm](https://cs.brown.edu/research/pubs/techreports/reports/CS-92-25.html). Technical report CS-92-25, Brown University, 1992. The original top-down solver.
- Kalmer Apinis, Helmut Seidl, Vesal Vojdani. [Side-Effecting Constraint Systems: A Swiss Army Knife for Program Analysis](https://doi.org/10.1007/978-3-642-35182-2_12). APLAS 2012. Introduces side effects.
- Helmut Seidl, Ralf Vogler. [Three improvements to the top-down solver](https://doi.org/10.1017/S0960129521000499). Mathematical Structures in Computer Science, 2021.
- Yannick Stade, Sarah Tilscher, Helmut Seidl. [The Top-Down Solver Verified: Building Confidence in Static Analyzers](https://doi.org/10.1007/978-3-031-65627-9_15). CAV 2024. With an [Isabelle formalization](https://isa-afp.org/entries/Top_Down_Solver.html).
- Sarah Tilscher, Alexandra Graß, Helmut Seidl. [Verifying a Solver for Mixed Flow-Sensitive Analyses](https://doi.org/10.1007/978-3-032-28079-4_3). NFM 2026.
- Sarah Tilscher, Alexandra Graß, Helmut Seidl, Yannick Stade. [Proving Total Correctness of Top-Down Solvers with Widening and Narrowing](https://doi.org/10.1007/s10817-026-09756-x). Journal of Automated Reasoning, 2026.

## The Rattle implementation

[`src/solver.rt`](src/solver.rt) searches for a solution as the model does, with tables in place of functions and one state that is changed in place. It then evaluates every solved equation again, and returns only a result that passes. [`src/Check.antt`](src/Check.antt) proves that whatever passes this check is correct, so the search needs no proof of correctness. [`src/domains.rt`](src/domains.rt) has the intervals and sets.

`solve` promises this: if it returns a solution, `Correct` from [`src/System.antt`](src/System.antt) holds of it. [`specs/`](specs) translates the Rattle types into the model's and has the laws of the domains, and [`proofs/`](proofs) has the loop invariants. Rattle requires those two folder names.

The contracts don't say that the search ends, or that it finds a result: `solve` may return `None`. Termination is proved for the model only.

Rattle's compiler proves the contracts. With this folder as `solver` in Rattle's own source tree, and `@rattle//` replaced by `//` in `BUILD.bazel`, run

```sh
bazelisk build //solver:solver     # proves everything, about 7 minutes with the libraries
bazelisk run //solver:solver.dev   # a quick trial while you work on a proof
```

CI doesn't do this, since it needs the compiler below. Using Rattle as a module from this folder, as `MODULE.bazel` is meant to allow, is untested. `tests/rattle.js` compiles the code with `rustc`, without the contracts.

## Limits

- There is no narrowing, so results can be less precise than those of a solver with a warrowing operator.
- The result is a post-solution. It isn't proved to be the least one.
- Termination needs finitely many reachable unknowns, so contexts drawn from an infinite domain may still diverge.

## The Rattle compiler

Rattle has no prebuilt compiler. On x86-64 Linux with AVX2 and 32 GiB of memory, this builds it in 4 to 6 hours on 12 cores, by Rattle's own estimate:

```sh
pixi run -e rattle bootstrap
```

It also worked in a container with 20 GiB of memory and 10 cores, in under 4 and a half hours.

## Layout

| Path | Contents |
|---|---|
| `src/Side.antt`, `src/SideExample.antt` | The side-effecting solver and its examples |
| `src/Solver.antt`, `src/Example.antt` | The plain solver and its example |
| `src/Machine.antt` | Right-hand sides without closures |
| `src/Domains.antt`, `src/System.antt`, `src/Playground.antt` | Domains, equations as data, and what the playground runs |
| `src/*.rt`, `specs/`, `proofs/` | The implementation in Rattle with its contracts and their proofs |
| `src/Check.antt` | The check of a result, and its proof |
| `site/`, `web/` | The playground, and the Rust code between the page and the solver |
| `tests/model.js`, `tests/extracted.js` | The model as generated JavaScript, to compare the Rattle solver with |
| `src/Count.antt` | Sums and fuel, for the termination proof |
| `tests/run.sh` | All tests, as CI runs them |
| `toolchain/` | Builds AnTT and Rattle at a pinned commit |

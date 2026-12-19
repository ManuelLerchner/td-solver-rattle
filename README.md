# td-solver-rattle

A verified top-down solver for abstract interpretation, with side effects. Given a system of inequalities `σ x ⊒ rhs x σ`, it solves only the unknowns that the one you ask for depends on.

The solver and its proofs are written in AnTT, the proof language of [Rattle](https://github.com/anthropics/rattle). They are meant to become the specification of an efficient implementation in Rattle, which doesn't exist yet. Today the solver runs inside AnTT's evaluator, which is fine for small examples and too slow for real analyses.

## Running it

You need [pixi](https://pixi.sh), git, a C compiler and [rustup](https://rustup.rs).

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

## What is proved

For the side-effecting solver, in [`src/Side.antt`](src/Side.antt):

- **`partial_solution`**: if the solver returns, its result is a partial post-solution. The unknown you asked for is solved. Every solved unknown reads only solved unknowns, is above its right-hand side, and has all its side effects accounted for.
- **`total_correctness`**: the solver returns, given a finite list of unknowns that is closed under reads and side effects, and a height for each domain that every strict widening step lowers.

[`src/Solver.antt`](src/Solver.antt) has partial correctness for the plain solver, without side effects. [`src/Machine.antt`](src/Machine.antt) describes right-hand sides as state machines without closures, and proves that each step is one node of the trees that the solver uses. That is the form planned for Rattle.

There are no axioms or holes. The tests check this, and also that broken variants of the solver are rejected.

## Where it comes from

This follows the Isabelle theories `TD_plain.thy` and `TD_side.thy` in `stilscher/td-verification`. The side-effecting solver differs on purpose:

- **Values only grow.** An update widens the old value and never replaces it, so a contribution survives when its target is evaluated again.
- **Any unknown can receive side effects**, including local ones. A global is an unknown whose right-hand side answers `bot`.
- **Each unknown has its own value type.**

## Limits

- There is no narrowing, so results can be less precise than those of a solver with a warrowing operator.
- The result is a post-solution. It isn't proved to be the least one.
- Termination needs finitely many reachable unknowns, so contexts drawn from an infinite domain may still diverge.

## The Rattle compiler

Rattle has no prebuilt compiler. On x86-64 Linux with AVX2 and 32 GiB of memory, this builds it in 4 to 6 hours on 12 cores, by Rattle's own estimate:

```sh
pixi run -e rattle bootstrap
```

The full bootstrap hasn't been run from this repository yet. Only the download and its first stage, which builds AnTT, have been tested.

## Layout

| Path | Contents |
|---|---|
| `src/Side.antt`, `src/SideExample.antt` | The side-effecting solver and its examples |
| `src/Solver.antt`, `src/Example.antt` | The plain solver and its example |
| `src/Machine.antt` | Right-hand sides without closures |
| `src/Count.antt` | Sums and fuel, for the termination proof |
| `tests/run.sh` | All tests, as CI runs them |
| `toolchain/` | Builds AnTT and Rattle at a pinned commit |

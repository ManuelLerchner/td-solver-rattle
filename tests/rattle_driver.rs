//! Reads systems in prefix form, one on each line, and prints what the Rattle solver gives. See tests/rattle.js.

use solver::domains::{Interval, IntervalOp, May, Must, SetOp};
use solver::solver::{solve, Domain, Effect, Equation, Expr};
use std::io::{self, BufRead, Write};
use std::str::SplitWhitespace;

trait Text: Domain {
    fn read(words: &mut SplitWhitespace) -> Self;
    fn op(word: &str) -> Self::Op;
    fn show(self, size: u32) -> String;
}

impl Text for Interval {
    fn read(words: &mut SplitWhitespace) -> Self {
        match words.next().unwrap() {
            "empty" => Interval::Empty,
            low => Interval::Range(low.parse().unwrap(), words.next().unwrap().parse().ok()),
        }
    }
    fn op(word: &str) -> IntervalOp {
        match word { "|" => IntervalOp::Hull, "&" => IntervalOp::Common, "+" => IntervalOp::Plus, _ => panic!("{word}") }
    }
    fn show(self, _: u32) -> String {
        match self {
            Interval::Empty => "empty".into(),
            Interval::Range(low, None) => format!("{low}..inf"),
            Interval::Range(low, Some(high)) => format!("{low}..{high}"),
        }
    }
}

fn set_op(word: &str) -> SetOp {
    match word { "|" => SetOp::Union, "&" => SetOp::Intersection, "-" => SetOp::Difference, _ => panic!("{word}") }
}

macro_rules! sets {
    ($($name:ident)*) => {$(
        impl Text for $name {
            fn read(words: &mut SplitWhitespace) -> Self { $name(words.next().unwrap().parse().unwrap()) }
            fn op(word: &str) -> SetOp { set_op(word) }
            fn show(self, size: u32) -> String { (self.0 & ((1 << size) - 1)).to_string() }
        }
    )*};
}
sets!(May Must);

fn expr<D: Text>(words: &mut SplitWhitespace) -> Expr<D, D::Op> {
    match words.next().unwrap() {
        "lit" => Expr::Lit(D::read(words)),
        "bot" => Expr::Lit(D::bot()),
        "var" => Expr::Var(words.next().unwrap().parse().unwrap()),
        op => {
            let left = Box::new(expr(words));
            Expr::App(D::op(op), left, Box::new(expr(words)))
        }
    }
}

fn run<D: Text>(size: u32, words: &mut SplitWhitespace) -> String {
    let number = |words: &mut SplitWhitespace| words.next().unwrap().parse::<u32>().unwrap();
    let (goal, count) = (number(words), number(words));
    let equations: Vec<Equation<D, D::Op>> = (0..count).map(|_| {
        let effects = (0..number(words)).map(|_| Effect { to: number(words), value: expr(words) }).collect();
        Equation { effects, rhs: expr(words) }
    }).collect();
    let start = std::time::Instant::now();
    let Some(solution) = solve(&equations, goal, u32::MAX) else { return "none".into() };
    eprintln!("{count} unknowns: {:?}", start.elapsed());
    solution.solved.iter().zip(&solution.values).map(|(solved, value)| format!("{solved}:{}", value.show(size))).collect::<Vec<_>>().join(" ")
}

fn main() {
    // The solver is recursive, and a thread can have a larger stack than the program itself.
    std::thread::Builder::new().stack_size(1 << 30).spawn(|| {
        for line in io::stdin().lock().lines() {
            let line = line.unwrap();
            let words = &mut line.split_whitespace();
            let kind = words.next().unwrap();
            let size = words.next().unwrap().parse().unwrap();
            let result = match kind {
                "interval" => run::<Interval>(size, words),
                "may" => run::<May>(size, words),
                "must" => run::<Must>(size, words),
                _ => panic!("{kind}"),
            };
            writeln!(io::stdout(), "{result}").unwrap();
        }
    }).unwrap().join().unwrap();
}

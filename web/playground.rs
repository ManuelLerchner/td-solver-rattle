//! What the playground calls: it reads a system in the prefix form that `prefix` in site/system.js writes, has the solver
//! in src/solver.rt solve it, and writes down the result as it is.

use solver::domains::{Interval, IntervalOp, May, Must, SetOp};
use solver::solver::{solve, Domain, Effect, Equation, Expr};
use std::str::SplitWhitespace;

trait Text: Domain {
    fn read(words: &mut SplitWhitespace) -> Self;
    fn op(word: &str) -> Self::Op;
    fn show(self) -> String;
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
    fn show(self) -> String {
        match self {
            Interval::Empty => "Empty".into(),
            Interval::Range(low, high) => format!("Range({low}, {high:?})"),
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
            fn show(self) -> String {
                if self.0 == u64::MAX { concat!(stringify!($name), "(u64::MAX)").into() } else { format!("{}({:#b})", stringify!($name), self.0) }
            }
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

fn run<D: Text>(words: &mut SplitWhitespace) -> String {
    let number = |words: &mut SplitWhitespace| words.next().unwrap().parse::<u32>().unwrap();
    let (goal, count) = (number(words), number(words));
    let equations: Vec<Equation<D, D::Op>> = (0..count).map(|_| {
        let effects = (0..number(words)).map(|_| Effect { to: number(words), value: expr(words) }).collect();
        Equation { effects, rhs: expr(words) }
    }).collect();
    let Some(solution) = solve(&equations, goal, u32::MAX) else { return "None".into() };
    solution.solved.iter().zip(&solution.values).map(|(solved, value)| format!("{solved} {}", value.show())).collect::<Vec<_>>().join("\n")
}

/// A line for each unknown: whether it is solved, and its value. `None` if the solver gives up.
pub fn answer(system: &str) -> String {
    let words = &mut system.split_whitespace();
    match words.next().unwrap() {
        "interval" => run::<Interval>(words),
        "may" => run::<May>(words),
        "must" => run::<Must>(words),
        kind => panic!("{kind}"),
    }
}

/// Memory for a text of this size.
#[unsafe(no_mangle)]
pub extern "C" fn space(size: usize) -> *mut u8 {
    Box::leak(vec![0; size].into_boxed_slice()).as_mut_ptr()
}

/// The address and the length of the answer, as the halves of one number. Nothing is freed: each answer has an instance
/// of its own.
///
/// # Safety
/// `text` has to come from `space(size)`, and to hold UTF-8 by now.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn answer_at(text: *const u8, size: usize) -> u64 {
    let text = unsafe { std::str::from_utf8(std::slice::from_raw_parts(text, size)) }.unwrap();
    let found: &'static str = answer(text).leak();
    (found.as_ptr() as u64) << 32 | found.len() as u64
}

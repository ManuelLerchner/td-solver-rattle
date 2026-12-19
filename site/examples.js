// The examples. In a graph, `nodes` gives the place of each unknown, and `starts` the nodes where a function begins. An
// edge is [from, to, statement, bend, kind]: for each unknown that an equation reads there is an edge to it, of the kind
// "reads" if that isn't control flow. Side effects are drawn from the equations, and `sides` has their labels and bends.
"use strict";
const EXAMPLES = [
  {
    name: "Counting loop",
    note: "The values of i in: for (i = 0; i < 10; i++). Widening makes the loop terminate, and loses the upper bound.",
    text: `domain interval

# i = 0; while (i < 10) i++;
head = 0 | body + 1
body = head & [0, 9]
exit = head & [10, inf]

solve exit
`,
    program: `i = 0;
while (i < 10)
  i++;
// exit`,
    graph: {
      height: 270,
      nodes: { head: [320, 90], body: [170, 230], exit: [470, 230] },
      starts: [["head", "i = 0"]],
      edges: [["head", "body", "i < 10", 34], ["body", "head", "i++", 34], ["head", "exit", "i ≥ 10"]],
    },
  },
  {
    name: "Lock sets",
    note: "Two threads access g. Each access contributes the locks it holds to lock_g. Both hold a, so there is no race.",
    text: `# Which locks are surely held? A path without a lock removes it.
domain must {a, b}

# Thread 1
u2 = empty
u3 = u2 & (u7 - {a})
u4 = u3
u5 = u4 & (u16 | all)
u6 = u5 | {a}
u7 = u6
  lock_g += u6
u8 = u7 - {a}

# Thread 2
u11 = empty
u12 = u11 | {a}
u13 = u12 | {b}
u14 = u13
  lock_g += u13
u15 = u14 - {a}
u16 = u15 - {b}

solve u8
`,
    program: `int g;

main() {
  while (1) {
    create(f);
    lock(a);
    g++;
    unlock(a);
  }
}

f() {
  lock(a);
  lock(b);
  g--;
  unlock(a);
  unlock(b);
}`,
    graph: {
      height: 660,
      nodes: {
        u2: [150, 90], u3: [150, 165], u4: [150, 240], u5: [150, 315], u6: [150, 390], u7: [150, 465], u8: [150, 540],
        u11: [530, 240], u12: [530, 315], u13: [530, 390], u14: [530, 465], u15: [530, 540], u16: [530, 615], lock_g: [340, 570],
      },
      starts: [["u2", "main()"], ["u11", "f()"]],
      edges: [
        ["u2", "u3"], ["u7", "u3", "unlock(a)", 100], ["u3", "u4"], ["u4", "u5", "create(f)"], ["u16", "u5", "end of f", 0, "reads"],
        ["u5", "u6", "lock(a)"], ["u6", "u7", "g++"], ["u7", "u8", "unlock(a)"],
        ["u11", "u12", "lock(a)"], ["u12", "u13", "lock(b)"], ["u13", "u14", "g--"], ["u14", "u15", "unlock(a)"], ["u15", "u16", "unlock(b)"],
      ],
    },
  },
  {
    name: "Recursive calls",
    note: "Every call contributes to entry, which is an ordinary local unknown. main calls f twice, with different locks held.",
    text: `# void f() { if (*) { unlock(b); f(); } }
domain must {a, b}

main = exit
  entry += {a, b}
  entry += {a}

exit = entry
  entry += entry - {b}

solve main
`,
    program: `main() {
  lock(a);
  lock(b);
  f();
  unlock(b);
  f();
}

f() {
  if (*) {
    unlock(b);
    f();
  }
}`,
    graph: {
      height: 270,
      nodes: { main: [150, 90], entry: [460, 90], exit: [460, 230] },
      starts: [],
      edges: [["entry", "exit", "skip"], ["exit", "main", "return"]],
      sides: { "main entry": ["f(), twice", 0], "exit entry": ["unlock(b); f()", -115] },
    },
  },
  {
    name: "Reaching definitions",
    note: "Which assignments may reach a point? The unknown dead isn't needed for the answer, so it is never solved.",
    text: `domain may {d1, d2, d3}

first = {d1}
loop  = first | left | right
left  = (loop - {d1, d3}) | {d2}
right = (loop - {d1, d2}) | {d3}
end   = loop
dead  = {d1}

solve end
`,
    program: `x = 1;      // d1
while (*)
  if (*)
    x = 2;  // d2
  else
    x = 3;  // d3
// end`,
    graph: {
      height: 350,
      nodes: { first: [320, 90], loop: [320, 190], left: [110, 190], right: [530, 190], end: [320, 300], dead: [530, 300] },
      starts: [["first", "x = 1"]],
      edges: [["first", "loop"], ["left", "loop", "", 24], ["right", "loop", "", 24], ["loop", "left", "x = 2", 24], ["loop", "right", "x = 3", 24], ["loop", "end"]],
    },
  },
];
if (typeof module !== "undefined") module.exports = EXAMPLES;

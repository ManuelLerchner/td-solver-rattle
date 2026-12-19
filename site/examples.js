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
  },
];
if (typeof module !== "undefined") module.exports = EXAMPLES;

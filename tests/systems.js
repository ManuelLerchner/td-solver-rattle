// Systems of equations to test with, as the playground writes them.
"use strict";

// A fixed seed, so that a failure can be repeated.
let seed = 20261219;
const random = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const pick = (xs) => xs[random(xs.length)];

function randomSystem(kind) {
  const n = 2 + random(6), name = () => `x${random(n)}`;
  const literal = kind === "interval"
    ? () => { const a = random(12); return pick(["empty", `${a}`, `[${a},${a + random(8)}]`, `[${a},inf]`]); }
    : () => pick(["empty", "all", "{p}", "{q}", "{p,r}", "{q,r}"]);
  const ops = kind === "interval" ? ["|", "|", "&", "+"] : ["|", "&", "-"];
  const expr = (d) => d === 0 || random(4) === 0 ? pick([literal, name, name])() : `(${expr(d - 1)} ${pick(ops)} ${expr(d - 1)})`;
  const lines = [kind === "interval" ? "domain interval" : `domain ${kind} {p, q, r}`];
  for (let i = 0; i < n; i++) {
    lines.push(`x${i} = ${expr(2)}`);
    for (let k = random(3); k > 0; k--) lines.push(`  ${name()} += ${expr(1)}`);
  }
  return lines.concat(`solve ${name()}`).join("\n");
}

// The domains take turns: interval, may, must.
function randomSystems(count) {
  return Array.from({ length: count }, (_, i) => randomSystem(["interval", "may", "must"][i % 3]));
}

function largeSystems(n) {
  const range = [...Array(n).keys()];
  return {
    chain: ["domain interval", "x0 = 0", ...range.slice(1).map((i) => `x${i} = x${i - 1} + 1`)].join("\n"),
    ring: ["domain interval", ...range.map((i) => `x${i} = 0 | x${(i + 1) % n} + 1`)].join("\n"),
    dense: ["domain may {a,b,c,d,e,f,g,h}", ...range.map((i) =>
      `x${i} = {${"abcdefgh"[i % 8]}} | ${range.filter((j) => j % 6 === i % 6 || j === (i + 1) % n).map((j) => `x${j}`).join(" | ")}`)].join("\n"),
  };
}

module.exports = { randomSystems, largeSystems };

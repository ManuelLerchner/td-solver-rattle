// The page: it solves the system in the text box after each edit, and shows the result or the first mistake.
"use strict";
const element = (id) => document.getElementById(id);
const box = element("system"), lines = element("lines"), status = element("status"), rows = element("result").tBodies[0];
let timer = 0;

function cell(text, name) {
  const td = document.createElement("td");
  td.textContent = text;
  if (name) td.className = name;
  return td;
}

function tell(text, isMistake) {
  status.textContent = text;
  status.className = isMistake ? "mistake" : "";
}

// Numbers the lines beside the text box, and marks those with a side effect and the one with the mistake.
function number(mistake) {
  lines.replaceChildren(...box.value.split("\n").map((text, i) => {
    const line = document.createElement("span");
    line.textContent = `${i + 1}\n`;
    if (/^[^#]*\+=/.test(text)) line.className = "side";
    if (i + 1 === mistake) line.className = "mistake";
    return line;
  }));
  lines.scrollTop = box.scrollTop;
}

// Shows a text in AnTT's notation, with its comments and side effects set apart.
function code(id, text) {
  element(id).replaceChildren(...text.split(/(--.*|sides = \(.*(?=\[\]))/).map((part, i) => {
    if (i % 2 === 0) return part;
    const name = document.createElement("span");
    name.className = part.startsWith("--") ? "name" : "side";
    name.textContent = part;
    return name;
  }));
}

// The solved equations that contribute to the unknown.
function contributors(system, result, name) {
  return system.unknowns.filter((u, i) => result.rows[i].solved && u.sides.some((s) => s.to === name)).map((u) => u.name);
}

function legend(system) {
  if (system.domain === "interval") return "An interval is some (lower, upper), where none as the upper bound means ∞. The empty interval is none.";
  return `A set says for each of ${system.elements.join(", ")} whether it is in the set, in this order.`;
}

// What is known about an unknown, for the table and the graph.
function kindOf(system, row) {
  return row.name === system.goal ? "goal" : row.solved ? "solved" : row.received ? "received" : "unsolved";
}
const KINDS = { goal: "asked for", solved: "solved", received: "side effects only", unsolved: "not needed" };
const valueOf = (system, row) => row.solved || row.received ? TdSystem.show(system, row.value) : "–";

// The graph belongs to the example. Its values are shown only as long as the equations are the example's too.
function drawProgram() {
  const example = EXAMPLES[menu.value], system = TdSystem.parse(example.text), edited = box.value !== example.text;
  const found = edited ? [] : TdSystem.solve(system).rows, row = (name) => found.find((r) => r.name === name);
  element("source").textContent = example.program;
  element("edited").hidden = !edited;
  TdGraph.draw(element("graph"), example, system, (name) => edited ? { value: "", kind: "solved" }
    : { value: valueOf(system, row(name)), kind: kindOf(system, row(name)) });
}

function explain(error) {
  // Browsers word an exhausted stack differently, so only the kind of error is looked at.
  if (error instanceof RangeError || error.name === "InternalError") {
    return error.message === "a number is too large" ? "A number became too large for this page."
      : "This system needs more stack than the browser gives. Try a smaller one.";
  }
  return `This is a bug in the page, not in your system: ${error.message}`;
}

function run() {
  drawProgram();
  try {
    const system = TdSystem.parse(box.value), result = TdSystem.solve(system);
    rows.replaceChildren(...result.rows.map((r) => {
      const tr = document.createElement("tr");
      tr.className = kindOf(system, r);
      const name = document.createElement("th");
      name.scope = "row";
      name.textContent = r.name;
      tr.append(name, cell(valueOf(system, r), "value"), cell(KINDS[kindOf(system, r)]),
        cell(contributors(system, result, r.name).join(", "), "side"));
      return tr;
    }));
    code("input", TdSystem.input(system));
    code("output", TdSystem.output(system, result));
    element("legend").textContent = legend(system);
    number(0);
    const solved = result.rows.filter((r) => r.solved).length;
    tell(`Solved ${solved} of ${result.rows.length} unknowns. Checked again: ${result.checked === 1 ? "1 inequality holds" : `all ${result.checked} inequalities hold`}.`, false);
  } catch (error) {
    rows.replaceChildren();
    for (const id of ["input", "output"]) code(id, "-- Nothing to show until the system is solved.");
    element("legend").textContent = "";
    const mistake = error instanceof TdSystem.Mistake;
    number(mistake ? error.line : 0);
    tell(mistake ? `Line ${error.line}: ${error.message}` : explain(error), true);
  }
}

box.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 200); });
box.addEventListener("scroll", () => { lines.scrollTop = box.scrollTop; });

const menu = element("example");
for (const [label, wanted] of [["With side effects", true], ["Without side effects", false]]) {
  const group = document.createElement("optgroup");
  group.label = label;
  EXAMPLES.forEach(({ name, text }, i) => { if (text.includes("+=") === wanted) group.append(new Option(name, i)); });
  menu.append(group);
}
function load() {
  const example = EXAMPLES[menu.value];
  box.value = example.text;
  element("note").textContent = example.note;
  run();
}
menu.addEventListener("change", load);
menu.selectedIndex = 0;
load();

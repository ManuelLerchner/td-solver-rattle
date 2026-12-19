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

// Numbers the lines beside the text box, and marks the one with the mistake.
function number(mistake) {
  lines.replaceChildren(...box.value.split("\n").map((_, i) => {
    const line = document.createElement("span");
    line.textContent = `${i + 1}\n`;
    if (i + 1 === mistake) line.className = "mistake";
    return line;
  }));
  lines.scrollTop = box.scrollTop;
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
  try {
    const system = TdSystem.parse(box.value), result = TdSystem.solve(system);
    rows.replaceChildren(...result.rows.map((r) => {
      const tr = document.createElement("tr");
      if (!r.solved && !r.received) tr.className = "unsolved";
      const name = document.createElement("th");
      name.scope = "row";
      name.textContent = r.name;
      tr.append(name, cell(r.solved || r.received ? TdSystem.show(system, r.value) : "–", "value"),
        cell(r.name === system.goal ? "asked for" : r.solved ? "solved" : r.received ? "side effects only" : "not needed"));
      return tr;
    }));
    number(0);
    const solved = result.rows.filter((r) => r.solved).length;
    tell(`Solved ${solved} of ${result.rows.length} unknowns. Checked again: ${result.checked === 1 ? "1 inequality holds" : `all ${result.checked} inequalities hold`}.`, false);
  } catch (error) {
    rows.replaceChildren();
    const mistake = error instanceof TdSystem.Mistake;
    number(mistake ? error.line : 0);
    tell(mistake ? `Line ${error.line}: ${error.message}` : explain(error), true);
  }
}

box.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 200); });
box.addEventListener("scroll", () => { lines.scrollTop = box.scrollTop; });

const menu = element("example");
for (const { name } of EXAMPLES) menu.add(new Option(name));
function load() {
  const example = EXAMPLES[menu.selectedIndex];
  box.value = example.text;
  element("note").textContent = example.note;
  run();
}
menu.addEventListener("change", load);
menu.selectedIndex = 0;
load();

// Draws the control-flow graph of an example, with the solver's value at each point of the program.
"use strict";
const TdGraph = (() => {
const WIDTH = 640, NODE = { width: 112, height: 46 };

function shape(name, attributes, text) {
  const it = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) it.setAttribute(key, value);
  if (text !== undefined) it.textContent = text;
  return it;
}

// Where the line from the middle of a node to `to` leaves the node.
function border([x, y], to) {
  const dx = to[0] - x, dy = to[1] - y;
  const scale = Math.min(NODE.width / 2 / Math.abs(dx || 1e-9), NODE.height / 2 / Math.abs(dy || 1e-9));
  return [x + dx * scale, y + dy * scale];
}

// An arrow whose middle is `bend` to the left of the straight line. The label goes there, or beside a vertical arrow.
function arrow(from, to, label, bend, kind) {
  const dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy);
  const middle = [(from[0] + to[0]) / 2 + dy / length * bend, (from[1] + to[1]) / 2 - dx / length * bend];
  const control = [2 * middle[0] - (from[0] + to[0]) / 2, 2 * middle[1] - (from[1] + to[1]) / 2];
  const a = border(from, control), b = border(to, control);
  const parts = [shape("path", { d: `M${a}Q${control} ${b}`, class: kind, "marker-end": `url(#tip-${kind})` })];
  const beside = dx === 0 && bend === 0;
  if (label) parts.push(shape("text", { x: middle[0] + (beside ? 8 : 0), y: middle[1] + 4, class: `label ${kind}${beside ? " beside" : ""}` }, label));
  return parts;
}

function tip(kind) {
  const marker = shape("marker", { id: `tip-${kind}`, viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: "auto" });
  marker.append(shape("path", { d: "M0 0 8 4 0 8z", class: `tip ${kind}` }));
  return marker;
}

// The contributions of a system, each pair of unknowns once.
function effects(system) {
  return system.unknowns.flatMap((u) => [...new Set(u.sides.map((s) => s.to))].map((to) => [u.name, to]));
}

// `info(name)` gives a node's value, as text, and its kind.
function draw(svg, { graph, name }, system, info) {
  const { nodes, starts, edges, sides = {}, height } = graph, lines = [], labels = [];
  const add = ([line, label]) => { lines.push(line); if (label) labels.push(label); };
  for (const [from, to, label, bend = 0, kind = "flow"] of edges) add(arrow(nodes[from], nodes[to], label, bend, kind));
  for (const [from, to] of effects(system)) add(arrow(nodes[from], nodes[to], ...(sides[`${from} ${to}`] ?? ["", 0]), "side"));
  for (const [to, label] of starts) {
    const [x, y] = nodes[to], top = y - NODE.height / 2;
    lines.push(shape("path", { d: `M${x} ${top - 30}V${top}`, class: "flow", "marker-end": "url(#tip-flow)" }));
    labels.push(shape("text", { x, y: top - 36, class: "label flow" }, label));
  }
  const boxes = Object.entries(nodes).map(([node, [x, y]]) => {
    const { value, kind } = info(node), group = shape("g", { class: `node ${kind}` });
    group.append(shape("rect", { x: x - NODE.width / 2, y: y - NODE.height / 2, width: NODE.width, height: NODE.height, rx: 6 }),
      shape("text", { x, y: y - 4 }, node), shape("text", { x, y: y + 14, class: "value" }, value));
    return group;
  });
  const tips = shape("defs", {});
  tips.append(...["flow", "side", "reads"].map(tip));
  svg.setAttribute("viewBox", `0 0 ${WIDTH} ${height}`);
  svg.setAttribute("aria-label", `Control-flow graph of the example "${name}"`);
  svg.replaceChildren(tips, ...lines, ...boxes, ...labels);
}

return { draw, effects };
})();
if (typeof module !== "undefined") module.exports = TdGraph;

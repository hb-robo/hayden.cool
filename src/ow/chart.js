import { escapeHtml } from "../shared/html.js";

// A small percent chart in the page's ink: 0–100% up the side, points evenly
// spaced across. Series are a "line" or "dots" (so two series differ by
// shape, not colour); `goal` draws a dashed guide. Each point has a hover
// title. `label` names the chart for screen readers.
export function percentChart({ label, series, goal = null, width = 560, height = 120 }) {
  const pad = { top: 8, right: 8, bottom: 8, left: 36 };
  const n = Math.max(...series.map((s) => s.points.length), 1);
  const x = (i) => pad.left + (n === 1 ? (width - pad.left - pad.right) / 2 : (i * (width - pad.left - pad.right)) / (n - 1));
  const y = (v) => pad.top + (1 - v) * (height - pad.top - pad.bottom);
  const r = (v) => Math.round(v * 10) / 10;

  const grid = [0, 0.5, 1].map((v) => `
    <line x1="${pad.left}" x2="${width - pad.right}" y1="${r(y(v))}" y2="${r(y(v))}" class="grid"/>
    <text x="${pad.left - 6}" y="${r(y(v)) + 4}" class="tick">${v * 100}%</text>`).join("");

  const guide = goal === null ? "" : `
    <line x1="${pad.left}" x2="${width - pad.right}" y1="${r(y(goal))}" y2="${r(y(goal))}" class="goal"><title>goal ${Math.round(goal * 100)}%</title></line>`;

  const marks = series.map((s) => {
    // A null value is a gap: the point keeps its place but isn't drawn.
    const pts = s.points.map((p, i) => ({ ...p, cx: r(x(i)), cy: p.value === null ? null : r(y(p.value)) })).filter((p) => p.cy !== null);
    const dots = pts.map((p) => `<circle cx="${p.cx}" cy="${p.cy}" r="${s.kind === "dots" ? 4 : 2.5}" class="dot"><title>${escapeHtml(p.title)}</title></circle>`).join("");
    const line = s.kind === "line" && pts.length > 1
      ? `<polyline points="${pts.map((p) => `${p.cx},${p.cy}`).join(" ")}" class="line"/>`
      : "";
    return line + dots;
  }).join("");

  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(label)}">${grid}${guide}${marks}</svg>`;
}

// A small range bar for a difference from an average: the centre tick is
// the average, the dot the estimate, the line its range. Values are
// fractions (0.05 = 5 points), drawn on ±20 points and clamped there.
export function rangeBar({ delta, lo, hi }, title) {
  const w = 120, h = 14, mid = w / 2;
  const x = (v) => Math.round(Math.max(4, Math.min(w - 4, mid + (v / 0.2) * (mid - 4))) * 10) / 10;
  return `<svg class="range" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(title)}"><title>${escapeHtml(title)}</title>
    <line x1="${mid}" x2="${mid}" y1="1" y2="${h - 1}" class="avg"/>
    <line x1="${x(lo)}" x2="${x(hi)}" y1="${h / 2}" y2="${h / 2}" class="line"/>
    <circle cx="${x(delta)}" cy="${h / 2}" r="4" class="dot"/>
  </svg>`;
}

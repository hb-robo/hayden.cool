import { escapeHtml, layout } from "../shared/html.js";

const SECTION = { name: "ow", href: "/ow" };

export function page(title, body, status = 200) {
  return new Response(layout({ title: `${title} — hayden.cool`, section: SECTION, body }), {
    status,
    headers: { "Content-Type": "text/html; charset=UTF-8" },
  });
}

export const notFound = () => page("not found", `<p>Not found.</p>`, 404);

export const list = (lines) =>
  `<ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`;

export const QUEUES = { comp_5v5: "5v5", comp_6v6: "6v6", qp: "qp" };

// What an incomplete match is missing, mirroring is_complete in 0004.
export function missing(match) {
  const needs = [];
  if (!match.note?.trim()) needs.push("note");
  if (match.focus_item_id && match.focus_total === null) needs.push("counts");
  return needs;
}

export function flag(match) {
  if (match.is_complete) return "";
  return `<span class="flag">needs ${missing(match).join(" + ")}</span>`;
}

export function ratio(match) {
  return match.focus_total === null || match.focus_total === undefined
    ? ""
    : `${match.focus_correct}/${match.focus_total}`;
}

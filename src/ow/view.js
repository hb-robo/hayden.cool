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

// What an incomplete match is missing, mirroring is_complete in matches_v
// (migration 0009). Needs the row's has_lesson.
export function missing(match) {
  const needs = [];
  if (!match.has_lesson) needs.push("map/matchup lesson");
  if (match.focus_item_id && match.focus_total === null) needs.push("counts");
  if (!match.result) needs.push("result");
  return needs;
}

// "result", "counts and result", "lesson, counts and result".
export const andList = (words) =>
  words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

// One character so it fits the list column; the hover text and the game
// page say exactly what's missing.
export function flag(match) {
  if (match.is_complete) return "";
  const text = `needs ${missing(match).join(" + ")}`;
  return `<span class="flag" role="img" aria-label="${text}" title="${text}">○</span>`;
}

export const FLAG_LEGEND = `<p class="muted legend"><span class="flag">○</span> incomplete: needs a map/matchup lesson, focus counts or a result</p>`;

export function ratio(match) {
  return match.focus_total === null || match.focus_total === undefined
    ? ""
    : `${match.focus_correct}/${match.focus_total}`;
}

// The focus column in lists: short name, percent, and a check when the
// game met the item's goal. The check compares the exact ratio in integers
// (correct * 100 >= goal * total) so 79.5% never rounds up to a pass at 80%.
export function focusLabel(match) {
  if (!match.focus_item_id) return "";

  const title = match.focus_title;
  const name = escapeHtml(match.focus_short ?? (title.length > 14 ? `${title.slice(0, 13)}…` : title));

  if (match.focus_total === null) return name;
  if (match.focus_total === 0) return `${name} –`;

  const pct = Math.round((100 * match.focus_correct) / match.focus_total);
  const met = match.focus_correct * 100 >= match.focus_goal * match.focus_total;

  return `${name} ${pct}%${met ? " ✓" : ""}`;
}

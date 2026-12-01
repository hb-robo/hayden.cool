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

// Game formats, and whether a game was competitive or quick play.
export const FORMATS = { "5v5_role": "5v5 role", "6v6_open": "6v6 open", "6v6_role": "6v6 role" };
const SHORT = { "5v5_role": "5v5 rq", "6v6_open": "6v6 oq", "6v6_role": "6v6 rq" };
export const MODES = { comp: "comp", qp: "quick play" };
export const modeOf = (m) => (m.competitive ? "comp" : "qp");
// "5v5 rq", or "qp 5v5 rq" for quick play: for lists.
// Leaves empty fields out of a GET form's URL.
export const DROP_EMPTY = `onsubmit="event.preventDefault(); const p = new URLSearchParams(new FormData(this)); for (const [k, v] of [...p]) if (!v) p.delete(k); location.href = this.action + (p.size ? '?' + p : '')"`;
export const formatShort = (m) => `${m.competitive ? "" : "qp "}${SHORT[m.format]}`;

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

// A header (or any label) with an explanation that opens on hover, focus or
// tap. Needs TIP_SCRIPT once on the page.
export const tip = (label, text) =>
  `<span class="tip" tabindex="0" data-tip="${escapeHtml(text)}">${escapeHtml(label)}</span>`;

// One shared box for every tip on the page. It's attached to the page, not
// the table, so a table's scroll box can't clip it; it stays on screen.
export const TIP_SCRIPT = `<script>
  (() => {
    const box = Object.assign(document.createElement("div"), { className: "tipbox", hidden: true });
    document.body.append(box);
    const show = (e) => {
      const r = e.target.getBoundingClientRect();
      box.textContent = e.target.dataset.tip;
      box.hidden = false;
      const left = Math.min(r.left, document.documentElement.clientWidth - box.offsetWidth - 8);
      box.style.left = (window.scrollX + Math.max(left, 8)) + "px";
      box.style.top = (window.scrollY + r.bottom + 6) + "px";
    };
    const hide = () => { box.hidden = true; };
    for (const t of document.querySelectorAll(".tip")) {
      t.addEventListener("mouseenter", show);
      t.addEventListener("focus", show);
      t.addEventListener("mouseleave", hide);
      t.addEventListener("blur", hide);
    }
  })();
</script>`;

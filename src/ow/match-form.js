import { escapeHtml } from "../shared/html.js";
import { QUEUES } from "./view.js";

const key = (value) => String(value ?? "").trim().toLowerCase();

// Dates are logged in local time, so a late game isn't filed under tomorrow.
export const TIME_ZONE = "America/New_York";

export function today() {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(new Date());
}

function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

// Validates a submitted match form against the same rules as the schema.
// Returns { values, errors, row }: values echo the input for re-rendering,
// errors are keyed by field, and row is ready to write when errors is empty.
export function parseMatchForm(form, { heroes, maps, items }) {
  const field = (name) => String(form.get(name) ?? "").trim();
  const values = {
    played_on: field("played_on"),
    map: field("map"),
    hero: field("hero"),
    queue: field("queue"),
    stack_size: field("stack_size"),
    result: field("result"),
    note: String(form.get("note") ?? ""),
    focus_item_id: field("focus_item_id"),
    focus_correct: field("focus_correct"),
    focus_total: field("focus_total"),
    focus_note: String(form.get("focus_note") ?? ""),
  };
  const errors = {};

  if (!isIsoDate(values.played_on)) errors.played_on = "pick a date";

  const map = maps.find((m) => key(m.name) === key(values.map));
  if (!map) errors.map = values.map ? `no map called "${values.map}"` : "pick a map";

  const hero = heroes.find((h) => key(h.name) === key(values.hero));
  if (!hero) errors.hero = values.hero ? `no hero called "${values.hero}"` : "pick a hero";

  if (!(values.queue in QUEUES)) errors.queue = "pick a queue";

  const stack = Number(values.stack_size);
  if (!Number.isInteger(stack) || stack < 1 || stack > 6) errors.stack_size = "1 to 6";

  if (!["", "W", "L", "D"].includes(values.result)) errors.result = "win, loss, draw or blank";

  const item = values.focus_item_id
    ? items.find((i) => String(i.id) === values.focus_item_id)
    : null;
  if (values.focus_item_id && !item) errors.focus_item_id = "unknown item";

  const counted = Boolean(values.focus_correct || values.focus_total);
  const whole = (v) => (/^\d+$/.test(v) ? Number(v) : null);
  const correct = whole(values.focus_correct);
  const total = whole(values.focus_total);

  if (counted && !values.focus_item_id) {
    errors.focus_item_id = "pick an item for these counts";
  } else if (counted && (correct === null || total === null)) {
    errors.focus_total = "fill in both counts as whole numbers, or neither";
  } else if (counted && correct > total) {
    errors.focus_total = "correct can't be more than total";
  }

  if (values.focus_note.trim() && !values.focus_item_id) {
    errors.focus_item_id = "pick an item for this focus note";
  }

  const row = {
    played_on: values.played_on,
    map_id: map?.id,
    main_hero_id: hero?.id,
    queue: values.queue,
    stack_size: stack,
    result: values.result || null,
    note: values.note.trim() ? values.note : null,
    focus_item_id: item?.id ?? null,
    focus_correct: item && counted ? correct : null,
    focus_total: item && counted ? total : null,
    focus_note: item && values.focus_note.trim() ? values.focus_note : null,
  };

  return { values, errors, row };
}

// The focus item a hero's game most likely uses: one for that hero, then one
// for its role, then one for all heroes. In-progress items only.
export function defaultItemFor(heroName, { heroes, items }) {
  const hero = heroes.find((h) => key(h.name) === key(heroName));
  if (!hero) return null;

  const active = items.filter((i) => i.status === "in_progress");
  return (
    active.find((i) => i.hero_id === hero.id) ??
    active.find((i) => i.role === hero.role) ??
    active.find((i) => !i.hero_id && !i.role) ??
    null
  );
}

// Values for a match row (from the database) in form shape.
export function matchToValues(m, { heroes, maps }) {
  const s = (v) => (v === null || v === undefined ? "" : String(v));
  return {
    played_on: m.played_on,
    map: maps.find((x) => x.id === m.map_id)?.name ?? "",
    hero: heroes.find((x) => x.id === m.main_hero_id)?.name ?? "",
    queue: m.queue,
    stack_size: s(m.stack_size),
    result: s(m.result),
    note: s(m.note),
    focus_item_id: s(m.focus_item_id),
    focus_correct: s(m.focus_correct),
    focus_total: s(m.focus_total),
    focus_note: s(m.focus_note),
  };
}

const err = (errors, name) =>
  errors[name] ? ` <span class="error">${escapeHtml(errors[name])}</span>` : "";

// Keyboard order follows the fields; Enter saves from any single-line field,
// Ctrl/Cmd+Enter from a text area. `autoItem` lets the hero preselect the
// focus item until the item is changed by hand (on for new games only).
export function renderMatchForm({ values, errors = {}, heroes, maps, items, action, submit, autoItem }) {
  const v = (name) => escapeHtml(values[name] ?? "");
  const option = (value, label, selected) =>
    `<option value="${escapeHtml(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;

  const byHero = Object.fromEntries(
    heroes.map((h) => [h.name, defaultItemFor(h.name, { heroes, items })?.id ?? ""]),
  );
  // Safe inside <script>: no "<" survives, so no "</script>" can appear.
  const byHeroJson = JSON.stringify(byHero).replaceAll("<", "\\u003c");

  const itemOptions = items.filter(
    (i) => i.status === "in_progress" || String(i.id) === values.focus_item_id,
  );

  return `
    <form method="post" action="${escapeHtml(action)}" class="ow-form match-form">
      <div class="row">
        <label>date <input type="date" name="played_on" value="${v("played_on")}" required></label>${err(errors, "played_on")}
        <label>map <input type="text" name="map" list="ow-maps" value="${v("map")}" autocomplete="off" required${values.map ? "" : " autofocus"}></label>${err(errors, "map")}
      </div>
      <div class="row">
        <label>hero <input type="text" name="hero" list="ow-heroes" value="${v("hero")}" autocomplete="off" required></label>${err(errors, "hero")}
        <label>queue <select name="queue">${Object.entries(QUEUES)
          .map(([value, label]) => option(value, label, value === values.queue)).join("")}</select></label>${err(errors, "queue")}
        <label>stack <input type="number" name="stack_size" min="1" max="6" value="${v("stack_size")}" class="narrow"></label>${err(errors, "stack_size")}
        <label>result <select name="result">${option("", "—", !values.result)}${option("W", "win", values.result === "W")}${option("L", "loss", values.result === "L")}${option("D", "draw", values.result === "D")}</select></label>${err(errors, "result")}
      </div>

      <label for="mf-note">play differently</label>
      <textarea id="mf-note" name="note" rows="3">${v("note")}</textarea>

      <div class="row">
        <label>focus <select name="focus_item_id">${option("", "no focus", !values.focus_item_id)}${itemOptions
          .map((i) => option(i.id, i.short_name ?? i.title, String(i.id) === values.focus_item_id)).join("")}</select></label>${err(errors, "focus_item_id")}
        <label>correct <input type="number" name="focus_correct" min="0" value="${v("focus_correct")}" class="narrow"></label>
        <label>total <input type="number" name="focus_total" min="0" value="${v("focus_total")}" class="narrow"></label>${err(errors, "focus_total")}
      </div>
      <label for="mf-focus-note">focus note</label>
      <textarea id="mf-focus-note" name="focus_note" rows="2">${v("focus_note")}</textarea>

      <p><button type="submit">${escapeHtml(submit)}</button> <span class="muted">enter or ctrl+enter</span></p>
    </form>
    <datalist id="ow-maps">${maps.map((m) => `<option value="${escapeHtml(m.name)}">`).join("")}</datalist>
    <datalist id="ow-heroes">${heroes.map((h) => `<option value="${escapeHtml(h.name)}">`).join("")}</datalist>
    <script>
      (() => {
        const form = document.querySelector(".match-form");
        const byHero = ${byHeroJson};
        let picked = ${autoItem ? "false" : "true"};
        form.focus_item_id.addEventListener("change", () => { picked = true; });
        form.hero.addEventListener("change", () => {
          if (!picked && form.hero.value in byHero) form.focus_item_id.value = String(byHero[form.hero.value]);
        });
        form.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) form.requestSubmit();
        });
      })();
    </script>`;
}

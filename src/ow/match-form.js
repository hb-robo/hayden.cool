import { escapeHtml } from "../shared/html.js";
import { GRADE_OPTIONS, cardLabel, cardsForGame, gradeOptionsFor } from "./cards.js";
import { FORMATS } from "./view.js";

const key = (value) => String(value ?? "").trim().toLowerCase();

export { TIME_ZONE, today } from "./dates.js";

function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

// Validates a submitted match form against the same rules as the schema.
// Returns { values, errors, row }: values echo the input for re-rendering,
// errors are keyed by field, and row is ready to write when errors is empty.
export const MAX_OPPONENTS = 6;

// Enemy heroes from the "vs" field: comma-separated names.
export const splitNames = (text) =>
  String(text ?? "").split(",").map((n) => n.trim()).filter(Boolean);

const all = (form, name) => (form.getAll ? form.getAll(name) : [].concat(form.get(name) ?? []));

const GRADES = new Set(GRADE_OPTIONS.map(([value]) => value));

export function parseMatchForm(form, { heroes, maps, items, cards = [] }) {
  const field = (name) => String(form.get(name) ?? "").trim();
  const targets = all(form, "lesson_target").map(String);
  const values = {
    played_on: field("played_on"),
    map: field("map"),
    hero: field("hero"),
    vs: field("vs"),
    format: field("format"),
    qp: field("qp"),
    stack_size: field("stack_size"),
    result: field("result"),
    // Only the edit form has the old note box (when a game has one); null
    // means "leave the stored note alone".
    note: form.has("note") ? String(form.get("note")) : null,
    focus_item_id: field("focus_item_id"),
    focus_correct: field("focus_correct"),
    focus_total: field("focus_total"),
    focus_note: String(form.get("focus_note") ?? ""),
    lessons: all(form, "lesson_body")
      .map((body, i) => ({ target: targets[i] ?? "map", body: String(body) }))
      .filter((l) => l.body.trim()),
  };
  const errors = {};

  if (!isIsoDate(values.played_on)) errors.played_on = "pick a date";

  const map = maps.find((m) => key(m.name) === key(values.map));
  if (!map) errors.map = values.map ? `no map called "${values.map}"` : "pick a map";

  const hero = heroes.find((h) => key(h.name) === key(values.hero));
  if (!hero) errors.hero = values.hero ? `no hero called "${values.hero}"` : "pick a hero";

  if (!(values.format in FORMATS)) errors.format = "pick a format";

  const stack = Number(values.stack_size);
  if (!Number.isInteger(stack) || stack < 1 || stack > 6) errors.stack_size = "1 to 6";

  if (!["", "W", "L", "D"].includes(values.result)) errors.result = "win, loss, draw or blank";

  const item = values.focus_item_id
    ? items.find((i) => String(i.id) === values.focus_item_id)
    : null;
  if (values.focus_item_id && !item) errors.focus_item_id = "unknown item";
  else if (item && hero && !appliesTo(item, hero)) errors.focus_item_id = `doesn't apply to ${hero.name}`;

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

  // Opponents: known heroes, each once.
  const opponents = [];
  const unknown = [];
  for (const name of splitNames(values.vs)) {
    const h = heroes.find((x) => key(x.name) === key(name));
    if (!h) unknown.push(name);
    else if (!opponents.includes(h)) opponents.push(h);
  }
  if (unknown.length) errors.vs = `unknown ${unknown.length === 1 ? "hero" : "heroes"}: ${unknown.join(", ")}`;
  else if (opponents.length > MAX_OPPONENTS) errors.vs = `at most ${MAX_OPPONENTS}`;

  // Card grades: one select per card the panel showed, named card_grade_<id>.
  // "—" (blank) means no grade for this game.
  const grades = {};
  for (const [name, value] of form.entries ? form.entries() : form) {
    const m = /^card_grade_(\d+)$/.exec(name);
    if (m) grades[m[1]] = String(value);
  }
  values.grades = grades;
  for (const [id, grade] of Object.entries(grades)) {
    const card = cards.find((c) => String(c.id) === id);
    if (!GRADES.has(grade)) errors[`card_${id}`] = "unknown grade";
    else if (!card) errors[`card_${id}`] = "unknown card";
    else if (grade && hero && card.hero_id !== hero.id) errors[`card_${id}`] = `this card is for another hero`;
  }

  // Lessons: each about the game's map, one of the listed opponents, or general.
  const lessons = values.lessons.map((l, i) => {
    if (l.target === "map") {
      if (!map) errors[`lesson_${i}`] = "pick the game's map first";
      return { kind: "map", map_id: map?.id ?? null, vs_hero_id: null, body: l.body.trim() };
    }
    if (l.target === "general") {
      return { kind: "general", map_id: null, vs_hero_id: null, body: l.body.trim() };
    }
    const vs = opponents.find((h) => `vs:${key(h.name)}` === key(l.target));
    if (!vs) errors[`lesson_${i}`] = "that hero isn't in the vs list";
    return { kind: "matchup", map_id: null, vs_hero_id: vs?.id ?? null, body: l.body.trim() };
  });

  const row = {
    played_on: values.played_on,
    map_id: map?.id,
    main_hero_id: hero?.id,
    format: values.format,
    competitive: values.qp ? 0 : 1,
    stack_size: stack,
    result: values.result || null,
    note: values.note === null ? undefined : values.note.trim() ? values.note : null,
    focus_item_id: item?.id ?? null,
    focus_correct: item && counted ? correct : null,
    focus_total: item && counted ? total : null,
    focus_note: item && values.focus_note.trim() ? values.focus_note : null,
    opponents: opponents.map((h) => h.id),
    lessons,
    // Every card the form showed (to clear grades set back to "—"), and the grades given.
    shownCards: Object.keys(grades).map(Number),
    grades: Object.entries(grades).filter(([, g]) => g).map(([id, grade]) => ({ card_id: Number(id), grade })),
  };

  return { values, errors, row };
}

// An item applies to a hero if it's for that hero, that hero's role, or all heroes.
export function appliesTo(item, hero) {
  return item.hero_id === hero.id || item.role === hero.role || (!item.hero_id && !item.role);
}

// The focus item a hero's game most likely uses: the first one that applies
// to the hero in practice order (due, most overdue first, then learning).
export function defaultItemFor(heroName, { heroes, practice }) {
  const hero = heroes.find((h) => key(h.name) === key(heroName));
  if (!hero) return null;
  return practice.find((i) => appliesTo(i, hero)) ?? null;
}

// Values for a match row (from the database) in form shape.
export function matchToValues(m, { heroes, maps }, opponentIds = []) {
  const s = (v) => (v === null || v === undefined ? "" : String(v));
  return {
    played_on: m.played_on,
    map: maps.find((x) => x.id === m.map_id)?.name ?? "",
    hero: heroes.find((x) => x.id === m.main_hero_id)?.name ?? "",
    vs: opponentIds.map((id) => heroes.find((h) => h.id === id)?.name).filter(Boolean).join(", "),
    lessons: [],
    format: m.format,
    qp: m.competitive ? "" : "1",
    stack_size: s(m.stack_size),
    result: s(m.result),
    note: m.note?.trim() ? m.note : null,
    focus_item_id: s(m.focus_item_id),
    focus_correct: s(m.focus_correct),
    focus_total: s(m.focus_total),
    focus_note: s(m.focus_note),
  };
}

// Options for a lesson's target: the game's map, each listed opponent, or general.
function targetOptions(values) {
  return [
    ["map", values.map || "map"],
    ...splitNames(values.vs).map((n) => [`vs:${n.toLowerCase()}`, `vs ${n}`]),
    ["general", "general"],
  ];
}

const err = (errors, name) =>
  errors[name] ? ` <span class="error">${escapeHtml(errors[name])}</span>` : "";

// Keyboard order follows the fields; Enter saves from any single-line field,
// Ctrl/Cmd+Enter from a text area. `autoItem` lets the hero preselect the
// focus item until the item is changed by hand (on for new games only).
// `practice` is the items to practice now, in order (see practiceOrder);
// `schedules` maps item id to its schedule state.
export function renderMatchForm({ values, errors = {}, heroes, maps, items, practice, schedules, action, submit, autoItem, existingLessons = [], cards = [], matchId = null }) {
  const v = (name) => escapeHtml(values[name] ?? "");
  const option = (value, label, selected) =>
    `<option value="${escapeHtml(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const itemLabel = (i) =>
    `${i.short_name ?? i.title}${schedules.get(i.id)?.status === "due" ? " (due)" : ""}`;

  // Offer the items to practice now (plus the game's own item when editing),
  // only those that apply to the chosen hero. An unknown hero shows them all.
  const own = items.find((i) => String(i.id) === values.focus_item_id);
  const offered = own && !practice.includes(own) ? [...practice, own] : practice;
  const hero = heroes.find((h) => key(h.name) === key(values.hero));
  const itemOptions = offered.filter(
    (i) => !hero || appliesTo(i, hero) || String(i.id) === values.focus_item_id,
  );

  // Past cards for the game as filled in so far (the script redraws this
  // as hero, map and vs change).
  const heroRow = heroes.find((h) => key(h.name) === key(values.hero));
  const mapRow = maps.find((m) => key(m.name) === key(values.map));
  const opponentIds = splitNames(values.vs)
    .map((n) => heroes.find((h) => key(h.name) === key(n))?.id).filter(Boolean);
  const shown = heroRow
    ? cardsForGame(cards, { heroId: heroRow.id, mapId: mapRow?.id, opponentIds, excludeMatchId: matchId })
    : [];
  const grades = values.grades ?? {};
  // Errors for cards that aren't in the panel (another hero's, or gone) have
  // no row to sit next to, so they go at the top of the panel.
  const strayCardErrors = Object.entries(errors)
    .filter(([k]) => k.startsWith("card_") && !shown.some((c) => `card_${c.id}` === k))
    .map(([k, e]) => `card ${k.slice(5)}: ${e}`);
  const cardStatus = (c) => c.state.status === "due"
    ? (c.state.overdue ? `due, ${c.state.overdue}d over` : "due")
    : c.state.status === "learning" ? "learning" : `next ${c.state.due}`;
  const cardRow = (c) => `
          <div class="card-row">
            <select name="card_grade_${c.id}" aria-label="grade">${gradeOptionsFor(c, grades[c.id] ?? "")
              .map(([value, label]) => option(value, label, value === (grades[c.id] ?? ""))).join("")}</select>
            <span><span class="muted">${escapeHtml(cardLabel(c))} · ${escapeHtml(cardStatus(c))}</span> ${escapeHtml(c.body)}</span>${err(errors, `card_${c.id}`)}
          </div>`;

  // What the script needs to rebuild the list when the hero changes.
  // Safe inside <script>: no "<" survives, so no "</script>" can appear.
  const data = JSON.stringify({
    heroes: Object.fromEntries(heroes.map((h) => [h.name.toLowerCase(), { id: h.id, role: h.role }])),
    items: offered.map((i) => ({ id: String(i.id), label: itemLabel(i), hero_id: i.hero_id, role: i.role })),
    defaults: Object.fromEntries(
      heroes.map((h) => [h.name.toLowerCase(), String(defaultItemFor(h.name, { heroes, practice })?.id ?? "")]),
    ),
    maps: Object.fromEntries(maps.map((m) => [m.name.toLowerCase(), m.id])),
    matchId,
    cards: cards.map((c) => ({
      id: c.id, kind: c.kind, hero_id: c.hero_id, map_id: c.map_id, vs_hero_id: c.vs_hero_id,
      source_match_id: c.source_match_id, body: c.body, label: cardLabel(c), status: c.state.status,
      overdue: c.state.overdue, status_label: cardStatus(c),
    })),
    gradeOptions: GRADE_OPTIONS,
    grades,
  }).replaceAll("<", "\\u003c");

  return `
    <form method="post" action="${escapeHtml(action)}" class="ow-form match-form">
      <div class="row">
        <label>date <input type="date" name="played_on" value="${v("played_on")}" required></label>${err(errors, "played_on")}
        <label>map <input type="text" name="map" list="ow-maps" value="${v("map")}" autocomplete="off" required${values.map ? "" : " autofocus"}></label>${err(errors, "map")}
      </div>
      <div class="row">
        <label>hero <input type="text" name="hero" list="ow-heroes" value="${v("hero")}" autocomplete="off" required></label>${err(errors, "hero")}
        <label>vs <input type="text" name="vs" list="ow-vs" value="${v("vs")}" autocomplete="off" placeholder="Orisa, Ana" class="wide"></label>${err(errors, "vs")}
      </div>
      <div class="row">
        <label>format <select name="format">${Object.entries(FORMATS)
          .map(([value, label]) => option(value, label, value === values.format)).join("")}</select></label>${err(errors, "format")}
        <label>quick play <input type="checkbox" name="qp" value="1"${values.qp ? " checked" : ""}></label>
        <label>stack <input type="number" name="stack_size" min="1" max="6" value="${v("stack_size")}" class="narrow"></label>${err(errors, "stack_size")}
        <label>result <select name="result">${option("", "—", !values.result)}${option("W", "win", values.result === "W")}${option("L", "loss", values.result === "L")}${option("D", "draw", values.result === "D")}</select></label>${err(errors, "result")}
      </div>

      <fieldset class="past-cards"${shown.length || strayCardErrors.length ? "" : " hidden"}>
        <legend>your cards <span class="muted">grade the ones this game tested · again = you'd have written it as new</span></legend>
        ${strayCardErrors.map((e) => `<p class="error">${escapeHtml(e)}</p>`).join("")}
        <div class="card-list">${shown.map(cardRow).join("")}
        </div>
      </fieldset>

      <fieldset class="lessons">
        <legend>lessons <span class="muted">one per line: the map, an enemy from vs, or general</span></legend>
        ${existingLessons.length ? `<ul class="existing">${existingLessons
          .map((l) => `<li><span class="muted">${escapeHtml(l.label)}</span> ${escapeHtml(l.body)}</li>`).join("")}</ul>` : ""}
        ${[...(values.lessons ?? []), { target: "map", body: "" }, ...(values.lessons?.length ? [] : [{ target: "map", body: "" }])]
          .map((l, i) => `
        <div class="lesson">
          <select name="lesson_target" aria-label="lesson about">${targetOptions(values)
            .map(([value, label]) => option(value, label, value === l.target)).join("")}</select>
          <input type="text" name="lesson_body" value="${escapeHtml(l.body)}" aria-label="lesson">${err(errors, `lesson_${i}`)}
        </div>`).join("")}
        <button type="button" class="add-lesson">+ add a lesson</button>
      </fieldset>
      ${values.note !== null && values.note !== undefined ? `
      <label for="mf-note">old note <span class="muted">(from before lessons; kept as written)</span></label>
      <textarea id="mf-note" name="note" rows="3">${v("note")}</textarea>` : ""}

      <div class="row">
        <label>focus <select name="focus_item_id">${option("", "no focus", !values.focus_item_id)}${itemOptions
          .map((i) => option(i.id, itemLabel(i), String(i.id) === values.focus_item_id)).join("")}</select></label>${err(errors, "focus_item_id")}
        <label>correct <input type="number" name="focus_correct" min="0" value="${v("focus_correct")}" class="narrow"></label>
        <label>total <input type="number" name="focus_total" min="0" value="${v("focus_total")}" class="narrow"></label>${err(errors, "focus_total")}
      </div>
      <label for="mf-focus-note">focus note</label>
      <textarea id="mf-focus-note" name="focus_note" rows="2">${v("focus_note")}</textarea>

      <p><button type="submit">${escapeHtml(submit)}</button> <span class="muted">enter or ctrl+enter</span></p>
    </form>
    <datalist id="ow-maps">${maps.map((m) => `<option value="${escapeHtml(m.name)}">`).join("")}</datalist>
    <datalist id="ow-heroes">${heroes.map((h) => `<option value="${escapeHtml(h.name)}">`).join("")}</datalist>
    <datalist id="ow-vs"></datalist>
    <script>
      (() => {
        const form = document.querySelector(".match-form");
        const data = ${data};
        const select = form.focus_item_id;
        let picked = ${autoItem ? "false" : "true"};
        select.addEventListener("change", () => { picked = true; });

        // Rebuild the focus list for the hero; keep the choice if it still
        // applies, otherwise fall back to the hero's usual item.
        const refresh = () => {
          const hero = data.heroes[form.hero.value.trim().toLowerCase()];
          if (!hero) return;
          const applies = (i) => i.hero_id === hero.id || i.role === hero.role || (!i.hero_id && !i.role);
          const keep = select.value;
          select.replaceChildren(new Option("no focus", ""), ...data.items.filter(applies).map((i) => new Option(i.label, i.id)));
          const fallback = data.defaults[form.hero.value.trim().toLowerCase()] ?? "";
          select.value = !picked ? fallback : [...select.options].some((o) => o.value === keep) ? keep : fallback;
        };
        form.hero.addEventListener("change", refresh);
        form.hero.addEventListener("input", refresh);

        // vs: suggest hero names for the name being typed after the last comma.
        const vsList = document.getElementById("ow-vs");
        const heroNames = Object.keys(data.heroes);
        const display = Object.fromEntries([...document.querySelectorAll("#ow-heroes option")].map((o) => [o.value.toLowerCase(), o.value]));
        const suggest = () => {
          const text = form.vs.value;
          const cut = text.lastIndexOf(",");
          const before = cut === -1 ? "" : text.slice(0, cut + 1) + " ";
          vsList.replaceChildren(...heroNames.map((n) => new Option(before + display[n])));
        };
        form.vs.addEventListener("input", suggest);
        suggest();

        // Lesson targets follow the map and vs fields; a choice that's still
        // offered is kept.
        const targets = () => {
          const names = form.vs.value.split(",").map((n) => n.trim()).filter(Boolean);
          return [["map", form.map.value.trim() || "map"], ...names.map((n) => ["vs:" + n.toLowerCase(), "vs " + n]), ["general", "general"]];
        };
        const fillTargets = (sel) => {
          const keep = sel.value;
          sel.replaceChildren(...targets().map(([value, label]) => new Option(label, value)));
          sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "map";
        };
        const refreshTargets = () => form.querySelectorAll("[name=lesson_target]").forEach(fillTargets);
        form.map.addEventListener("input", refreshTargets);
        form.vs.addEventListener("input", refreshTargets);

        // Past cards: the hero's cards for this map, against the listed
        // enemies, and general ones; due first. Grades already chosen are
        // kept while the list is redrawn.
        const panel = form.querySelector(".past-cards");
        const list = panel.querySelector(".card-list");
        const chosen = { ...data.grades };
        list.addEventListener("change", (e) => {
          const m = /^card_grade_(\\d+)$/.exec(e.target.name || "");
          if (m) chosen[m[1]] = e.target.value;
        });
        const rank = { due: 0, learning: 1, scheduled: 2 };
        const drawCards = () => {
          const hero = data.heroes[form.hero.value.trim().toLowerCase()];
          const mapId = data.maps[form.map.value.trim().toLowerCase()];
          const vs = form.vs.value.split(",").map((n) => data.heroes[n.trim().toLowerCase()]?.id).filter(Boolean);
          const cards = !hero ? [] : data.cards
            .filter((c) => c.hero_id === hero.id && (data.matchId === null || c.source_match_id !== data.matchId))
            .filter((c) => (c.kind === "map" && c.map_id === mapId) || (c.kind === "matchup" && vs.includes(c.vs_hero_id)) || c.kind === "general")
            .sort((a, b) => rank[a.status] - rank[b.status] || b.overdue - a.overdue || a.id - b.id);
          list.replaceChildren(...cards.map((c) => {
            const row = document.createElement("div");
            row.className = "card-row";
            const sel = document.createElement("select");
            sel.name = "card_grade_" + c.id;
            sel.setAttribute("aria-label", "grade");
            const current = chosen[c.id] ?? "";
            for (const [value, label] of data.gradeOptions) {
              if (c.status === "scheduled" && value !== "" && value !== "again" && value !== current) continue;
              sel.add(new Option(label, value, false, value === current));
            }
            const text = document.createElement("span");
            const meta = document.createElement("span");
            meta.className = "muted";
            meta.textContent = c.label + " · " + c.status_label;
            text.append(meta, " " + c.body);
            row.append(sel, text);
            return row;
          }));
          panel.hidden = cards.length === 0;
        };
        for (const f of [form.hero, form.map, form.vs]) f.addEventListener("input", drawCards);
        form.hero.addEventListener("change", drawCards);

        form.querySelector(".add-lesson").addEventListener("click", (e) => {
          const last = form.querySelectorAll(".lesson");
          const row = last[last.length - 1].cloneNode(true);
          row.querySelector("input").value = "";
          row.querySelector(".error")?.remove();
          e.target.before(row);
          fillTargets(row.querySelector("select"));
          row.querySelector("select").focus();
        });
        form.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) form.requestSubmit();
        });
      })();
    </script>`;
}

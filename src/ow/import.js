import { parseCsv } from "./csv.js";

const ROLES = ["Tank", "Damage", "Support"];

const key = (value) => String(value ?? "").trim().toLowerCase();

// Sheet exports start with title rows; the header is the first row that
// contains every required column. Returns { index, col } or null.
function findHeader(rows, required) {
  for (let index = 0; index < rows.length; index++) {
    const cells = rows[index].map((cell) => cell.trim());
    if (required.every((name) => cells.includes(name))) {
      const col = (name) => cells.indexOf(name);
      return { index, col, cells };
    }
  }
  return null;
}

function parseBool(value) {
  const v = key(value);
  if (v === "true") return true;
  if (v === "false" || v === "") return false;
  return null;
}

// "11/10/2026" (the sheet's format) or "2026-11-10" → "2026-11-10".
function parseDate(value) {
  const v = String(value ?? "").trim();
  let y, m, d;

  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(v)) {
    [m, d, y] = v.split("/").map(Number);
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    [y, m, d] = v.split("-").map(Number);
  } else {
    return null;
  }

  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const check = new Date(`${iso}T00:00:00Z`);
  return check.toISOString().slice(0, 10) === iso ? iso : null;
}

function parseCount(value) {
  const v = String(value ?? "").trim();
  return /^\d+$/.test(v) ? Number(v) : null;
}

function parseItems(text, heroesByName, errors) {
  const rows = parseCsv(text);
  const header = findHeader(rows, [
    "Practice Item", "Applies To", "Goal Direction", "Goal Success Rate (%)", "Status",
  ]);

  if (!header) {
    errors.push("practice items: no header row with Practice Item, Applies To, Goal Direction, Goal Success Rate (%), Status");
    return [];
  }

  const { col } = header;
  const success = header.cells.findIndex((c) => c.startsWith("What counts as a success"));
  const failure = header.cells.findIndex((c) => c.startsWith("What counts as a failure"));
  const items = [];
  const seen = new Set();

  for (let i = header.index + 1; i < rows.length; i++) {
    const r = rows[i];
    const at = `practice items row ${i + 1}`;
    const title = (r[col("Practice Item")] ?? "").trim();
    if (!title) continue;

    if (seen.has(key(title))) {
      errors.push(`${at}: duplicate item "${title}"`);
      continue;
    }
    seen.add(key(title));

    // "1. All Heroes", "2. Tank", or a hero name.
    const scope = (r[col("Applies To")] ?? "").trim().replace(/^\d+\.\s*/, "");
    let heroId = null;
    let role = null;

    if (key(scope) === "all heroes" || scope === "") {
      // all heroes
    } else if (ROLES.some((x) => key(x) === key(scope))) {
      role = ROLES.find((x) => key(x) === key(scope));
    } else if (heroesByName.has(key(scope))) {
      heroId = heroesByName.get(key(scope)).id;
    } else {
      errors.push(`${at}: unknown hero or role "${scope}"`);
    }

    const dir = key(r[col("Goal Direction")]);
    const direction = dir.startsWith("decreas") ? "decrease" : dir.startsWith("increas") ? "increase" : null;
    if (!direction) errors.push(`${at}: unknown goal direction "${r[col("Goal Direction")]}"`);

    const goal = Number(String(r[col("Goal Success Rate (%)")] ?? "").trim().replace(/%$/, ""));
    if (!Number.isInteger(goal) || goal < 1 || goal > 100) {
      errors.push(`${at}: goal must be 1–100%, got "${r[col("Goal Success Rate (%)")]}"`);
    }

    const statusText = key(r[col("Status")]);
    const status = statusText === "complete" ? "complete"
      : statusText === "in progress" || statusText === "" ? "in_progress" : null;
    if (!status) errors.push(`${at}: unknown status "${r[col("Status")]}"`);

    items.push({
      title,
      heroId,
      role,
      successDef: success === -1 ? null : (r[success] ?? "").trim() || null,
      failureDef: failure === -1 ? null : (r[failure] ?? "").trim() || null,
      direction,
      goal,
      status,
    });
  }

  return items;
}

function parseGames(text, heroesByName, mapsByName, itemTitles, errors, warnings) {
  const rows = parseCsv(text);
  const header = findHeader(rows, [
    "6v6?", "QP?", "Stack?", "Date", "Map", "Main Hero", "Item", "Correct", "Total", "Notes",
  ]);

  if (!header) {
    errors.push("game data: no header row with 6v6?, QP?, Stack?, Date, Map, Main Hero, Item, Correct, Total, Notes");
    return [];
  }

  const { col } = header;
  const noteCol = header.cells.findIndex((c) => c.startsWith("How could I play"));
  const matches = [];

  for (let i = header.index + 1; i < rows.length; i++) {
    const r = rows[i];
    const cell = (name) => (r[col(name)] ?? "").trim();

    // The template pre-fills thousands of empty rows with FALSE checkboxes.
    if (!cell("Date") && !cell("Map") && !cell("Main Hero")) continue;

    const at = `game data row ${i + 1} (${[cell("Date"), cell("Map"), cell("Main Hero")].join(", ")})`;

    const playedOn = parseDate(cell("Date"));
    if (!playedOn) errors.push(`${at}: bad date "${cell("Date")}"`);

    const map = mapsByName.get(key(cell("Map")));
    if (!map) errors.push(`${at}: unknown map "${cell("Map")}"`);

    const hero = heroesByName.get(key(cell("Main Hero")));
    if (!hero) errors.push(`${at}: unknown hero "${cell("Main Hero")}"`);

    const is6v6 = parseBool(cell("6v6?"));
    const isQp = parseBool(cell("QP?"));
    const stacked = parseBool(cell("Stack?"));
    if (is6v6 === null || isQp === null || stacked === null) {
      errors.push(`${at}: 6v6?, QP? and Stack? must be TRUE or FALSE`);
    }
    if (is6v6 && isQp) errors.push(`${at}: both 6v6? and QP? are TRUE`);
    const queue = isQp ? "qp" : is6v6 ? "comp_6v6" : "comp_5v5";

    // The sheet only records stacked or not; a stack of 2 is the smallest.
    if (stacked) warnings.push(`${at}: Stack? is TRUE, imported as a stack of 2`);

    const itemTitle = cell("Item");
    const correctText = cell("Correct");
    const totalText = cell("Total");
    const focusNote = cell("Notes");
    let focus = null;

    if (itemTitle) {
      let correct = parseCount(correctText);
      let total = parseCount(totalText);

      // An item picked but never counted: keep it as the focus with 0/0,
      // which adds nothing to any ratio.
      if (!correctText && !totalText) {
        correct = 0;
        total = 0;
        warnings.push(`${at}: "${itemTitle}" has no Correct/Total, imported as 0/0; edit it on the site`);
      }

      if (!itemTitles.has(key(itemTitle))) {
        errors.push(`${at}: item "${itemTitle}" is not in the practice items file`);
      }
      if (correct === null || total === null) {
        errors.push(`${at}: Correct and Total must be whole numbers`);
      } else if (correct > total) {
        errors.push(`${at}: Correct (${correct}) is more than Total (${total})`);
      }

      focus = { itemTitle: itemTitles.get(key(itemTitle)), correct, total, note: focusNote || null };
    } else if (correctText || totalText || focusNote) {
      errors.push(`${at}: Correct, Total or Notes filled in without an Item`);
    }

    const note = noteCol === -1 ? "" : (r[noteCol] ?? "").trim();
    if (!note && !itemTitle) {
      warnings.push(`${at}: no note and no focus item, edit it on the site`);
    }

    matches.push({
      row: i + 1,
      playedOn,
      mapId: map?.id,
      heroId: hero?.id,
      queue,
      stackSize: stacked ? 2 : 1,
      note: note || null,
      focus,
    });
  }

  return matches;
}

// Turns the two sheet exports into rows to insert. Nothing should be
// written unless `errors` is empty.
export function planImport({ itemsCsv, gamesCsv, heroes, maps }) {
  const errors = [];
  const warnings = [];
  const heroesByName = new Map(heroes.map((h) => [key(h.name), h]));
  const mapsByName = new Map(maps.map((m) => [key(m.name), m]));

  const items = parseItems(itemsCsv, heroesByName, errors);
  const itemTitles = new Map(items.map((item) => [key(item.title), item.title]));
  const matches = parseGames(gamesCsv, heroesByName, mapsByName, itemTitles, errors, warnings);

  if (!matches.length && !errors.length) errors.push("game data: no games found");

  return { errors, warnings, items, matches };
}

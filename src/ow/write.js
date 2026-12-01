import { requireAdmin } from "../shared/auth.js";
import { redirect } from "../shared/http.js";
import {
  defaultItemFor,
  matchToValues,
  parseMatchForm,
  renderMatchForm,
  today,
} from "./match-form.js";
import { NEW_ITEM, itemToValues, parseItemForm, renderItemForm } from "./item-form.js";
import { cardLabel, loadCards } from "./cards.js";
import { loadSchedules, practiceOrder } from "./schedules.js";
import { notFound, page } from "./view.js";

const COLUMNS = `played_on, map_id, format, competitive, stack_size, main_hero_id, result, note,
  focus_item_id, focus_correct, focus_total, focus_note`;

async function lookups(db) {
  const [heroes, maps, items] = await Promise.all([
    db.prepare("SELECT id, name, role FROM heroes ORDER BY name").all(),
    db.prepare("SELECT id, name FROM maps ORDER BY name").all(),
    db.prepare(
      "SELECT id, title, short_name, hero_id, role, goal_pct FROM practice_items ORDER BY id",
    ).all(),
  ]);
  const [schedules, cards] = await Promise.all([loadSchedules(db, items.results), loadCards(db)]);
  return {
    cards,
    heroes: heroes.results,
    maps: maps.results,
    items: items.results,
    schedules,
    practice: practiceOrder(items.results, schedules),
  };
}

const bindRow = (row) => [
  row.played_on, row.map_id, row.format, row.competitive, row.stack_size, row.main_hero_id, row.result,
  row.note ?? null, row.focus_item_id, row.focus_correct, row.focus_total, row.focus_note,
];

// Opponents and lesson cards for a game. `matchId` is a number, or SQL that
// finds the game inserted earlier in the same batch.
function childStatements(db, row, matchId) {
  const id = typeof matchId === "number" ? "?" : matchId;
  const idBind = typeof matchId === "number" ? [matchId] : [];
  return [
    ...row.opponents.map((heroId) =>
      db.prepare(`INSERT INTO match_opponents (match_id, hero_id) VALUES (${id}, ?)`)
        .bind(...idBind, heroId)),
    ...row.lessons.map((l) =>
      db.prepare(
        `INSERT INTO cards (kind, hero_id, map_id, vs_hero_id, body, source_match_id)
         VALUES (?, ?, ?, ?, ?, ${id})`,
      ).bind(l.kind, row.main_hero_id, l.map_id, l.vs_hero_id, l.body, ...idBind)),
    ...row.grades.map((g) =>
      db.prepare(
        `INSERT INTO card_reviews (card_id, match_id, grade) VALUES (?, ${id}, ?)
         ON CONFLICT (card_id, match_id) DO UPDATE SET grade = excluded.grade`,
      ).bind(g.card_id, ...idBind, g.grade)),
  ];
}

// The log form for a new game: date is today, and format, quick play, stack and hero
// carry over from the last game logged, with that hero's usual focus item.
export async function newMatchForm(env, values = null, errors = {}) {
  const ctx = await lookups(env.OW_DB);

  if (!values) {
    const last = await env.OW_DB.prepare(
      `SELECT m.format, m.competitive, m.stack_size, h.name AS hero FROM matches m
       JOIN heroes h ON h.id = m.main_hero_id ORDER BY m.id DESC LIMIT 1`,
    ).first();
    const hero = last?.hero ?? "";

    values = {
      played_on: today(),
      map: "",
      hero,
      format: last?.format ?? "5v5_role",
      qp: last && !last.competitive ? "1" : "",
      stack_size: String(last?.stack_size ?? 1),
      result: "",
      vs: "",
      lessons: [],
      note: null,
      focus_item_id: String(defaultItemFor(hero, ctx)?.id ?? ""),
      focus_correct: "",
      focus_total: "",
      focus_note: "",
    };
  }

  return renderMatchForm({ ...ctx, values, errors, action: "/ow", submit: "log game", autoItem: true });
}

export async function createMatch(request, env) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  const ctx = await lookups(env.OW_DB);
  const { values, errors, row } = parseMatchForm(await request.formData(), ctx);

  if (Object.keys(errors).length) {
    return page("log a game", `<h2>log a game</h2>${await newMatchForm(env, values, errors)}`, 422);
  }

  // One batch, so the game, its opponents and its lessons land together or
  // not at all. Within the batch the new game is the newest row.
  const db = env.OW_DB;
  const [inserted] = await db.batch([
    db.prepare(
      `INSERT INTO matches (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    ).bind(...bindRow(row)),
    ...childStatements(db, row, "(SELECT max(id) FROM matches)"),
  ]);

  return redirect(`/ow?saved=${inserted.results[0].id}`);
}

export async function editMatch(request, env, id) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  const db = env.OW_DB;
  const match = await db.prepare(`SELECT id, ${COLUMNS} FROM matches WHERE id = ?`).bind(id).first();
  if (!match) return notFound();

  const ctx = await lookups(db);
  const [opponents, written, reviews] = await Promise.all([
    db.prepare("SELECT hero_id FROM match_opponents WHERE match_id = ?").bind(id).all(),
    db.prepare(
      `SELECT c.kind, c.body, mp.name AS map, h.name AS vs FROM cards c
       LEFT JOIN maps mp ON mp.id = c.map_id LEFT JOIN heroes h ON h.id = c.vs_hero_id
       WHERE c.source_match_id = ? ORDER BY c.id`,
    ).bind(id).all(),
    db.prepare("SELECT card_id, grade FROM card_reviews WHERE match_id = ?").bind(id).all(),
  ]);
  const existingLessons = written.results.map((c) => ({ label: cardLabel(c), body: c.body }));
  const action = `/ow/matches/${id}/edit`;
  const form = (values, errors) => `
    <h2>edit game</h2>
    ${renderMatchForm({ ...ctx, values, errors, action, submit: "save", autoItem: false, existingLessons, matchId: id })}
    <form method="post" action="/ow/matches/${id}/delete" onsubmit="return confirm('Delete this game?')">
      <button type="submit" class="danger">delete game</button> <a href="/ow/matches/${id}">cancel</a>
    </form>`;

  if (request.method === "GET") {
    const values = matchToValues(match, ctx, opponents.results.map((o) => o.hero_id));
    values.grades = Object.fromEntries(reviews.results.map((r) => [String(r.card_id), r.grade]));
    return page("edit game", form(values, {}));
  }

  const { values, errors, row } = parseMatchForm(await request.formData(), ctx);

  if (Object.keys(errors).length) {
    return page("edit game", form(values, errors), 422);
  }

  // The old note is only in the form when the game has one; otherwise it's
  // left as stored. Lessons written earlier are never touched here: new
  // lesson rows add cards, and the vs list is replaced.
  const update = row.note === undefined
    ? db.prepare(
      `UPDATE matches SET played_on = ?, map_id = ?, format = ?, competitive = ?, stack_size = ?,
         main_hero_id = ?, result = ?, focus_item_id = ?, focus_correct = ?,
         focus_total = ?, focus_note = ? WHERE id = ?`,
    ).bind(
      row.played_on, row.map_id, row.format, row.competitive, row.stack_size, row.main_hero_id, row.result,
      row.focus_item_id, row.focus_correct, row.focus_total, row.focus_note, id,
    )
    : db.prepare(
      `UPDATE matches SET played_on = ?, map_id = ?, format = ?, competitive = ?, stack_size = ?,
         main_hero_id = ?, result = ?, note = ?, focus_item_id = ?, focus_correct = ?,
         focus_total = ?, focus_note = ? WHERE id = ?`,
    ).bind(...bindRow(row), id);

  // Grades: only cards the form showed are changed; one set back to "—" is
  // cleared. A grade on a card the form didn't show is left as it was.
  const cleared = row.shownCards.filter((cid) => !row.grades.some((g) => g.card_id === cid));

  await db.batch([
    update,
    db.prepare("DELETE FROM match_opponents WHERE match_id = ?").bind(id),
    ...cleared.map((cid) =>
      db.prepare("DELETE FROM card_reviews WHERE match_id = ? AND card_id = ?").bind(id, cid)),
    ...childStatements(db, row, id),
  ]);

  return redirect(`/ow/matches/${id}`);
}

export async function deleteMatch(request, env, id) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  await env.OW_DB.prepare("DELETE FROM matches WHERE id = ?").bind(id).run();
  return redirect("/ow/matches");
}

const ITEM_COLUMNS = `title, short_name, hero_id, role, success_def, failure_def,
  direction, goal_pct`;

const bindItem = (row) => [
  row.title, row.short_name, row.hero_id, row.role, row.success_def, row.failure_def,
  row.direction, row.goal_pct,
];

// GET shows the form; POST validates and saves. `id` is null for a new item.
export async function saveItem(request, env, id = null) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  const db = env.OW_DB;
  const { heroes, items } = await lookups(db);
  const existing = id === null ? null : await db.prepare(
    `SELECT id, ${ITEM_COLUMNS} FROM practice_items WHERE id = ?`,
  ).bind(id).first();

  if (id !== null && !existing) return notFound();

  const title = existing ? "edit practice item" : "new practice item";
  const action = existing ? `/ow/items/${id}/edit` : "/ow/items/new";
  const form = (values, errors) => `
    <h2>${title}</h2>
    ${renderItemForm({ values, errors, heroes, action, submit: existing ? "save" : "add item" })}
    <p><a href="/ow/items">cancel</a></p>`;

  if (request.method === "GET") {
    return page(title, form(existing ? itemToValues(existing) : NEW_ITEM, {}));
  }

  const { values, errors, row } = parseItemForm(await request.formData(), { heroes, items, id });

  if (Object.keys(errors).length) {
    return page(title, form(values, errors), 422);
  }

  if (existing) {
    await db.prepare(
      `UPDATE practice_items SET title = ?, short_name = ?, hero_id = ?, role = ?,
         success_def = ?, failure_def = ?, direction = ?, goal_pct = ? WHERE id = ?`,
    ).bind(...bindItem(row), id).run();
  } else {
    await db.prepare(
      `INSERT INTO practice_items (${ITEM_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(...bindItem(row)).run();
  }

  return redirect("/ow/items");
}

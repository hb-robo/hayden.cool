import { requireAdmin } from "../shared/auth.js";
import { redirect } from "../shared/http.js";
import {
  defaultItemFor,
  matchToValues,
  parseMatchForm,
  renderMatchForm,
  today,
} from "./match-form.js";
import { notFound, page } from "./view.js";

const COLUMNS = `played_on, map_id, queue, stack_size, main_hero_id, result, note,
  focus_item_id, focus_correct, focus_total, focus_note`;

async function lookups(db) {
  const [heroes, maps, items] = await Promise.all([
    db.prepare("SELECT id, name, role FROM heroes ORDER BY name").all(),
    db.prepare("SELECT id, name FROM maps ORDER BY name").all(),
    db.prepare(
      "SELECT id, title, short_name, hero_id, role, status FROM practice_items ORDER BY id",
    ).all(),
  ]);
  return { heroes: heroes.results, maps: maps.results, items: items.results };
}

const bindRow = (row) => [
  row.played_on, row.map_id, row.queue, row.stack_size, row.main_hero_id, row.result,
  row.note, row.focus_item_id, row.focus_correct, row.focus_total, row.focus_note,
];

// The log form for a new game: date is today, and queue, stack and hero
// carry over from the last game logged, with that hero's usual focus item.
export async function newMatchForm(env, values = null, errors = {}) {
  const ctx = await lookups(env.OW_DB);

  if (!values) {
    const last = await env.OW_DB.prepare(
      `SELECT m.queue, m.stack_size, h.name AS hero FROM matches m
       JOIN heroes h ON h.id = m.main_hero_id ORDER BY m.id DESC LIMIT 1`,
    ).first();
    const hero = last?.hero ?? "";

    values = {
      played_on: today(),
      map: "",
      hero,
      queue: last?.queue ?? "comp_5v5",
      stack_size: String(last?.stack_size ?? 1),
      result: "",
      note: "",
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

  const id = await env.OW_DB.prepare(
    `INSERT INTO matches (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  )
    .bind(...bindRow(row))
    .first("id");

  return redirect(`/ow?saved=${id}`);
}

export async function editMatch(request, env, id) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  const db = env.OW_DB;
  const match = await db.prepare(`SELECT id, ${COLUMNS} FROM matches WHERE id = ?`).bind(id).first();
  if (!match) return notFound();

  const ctx = await lookups(db);
  const action = `/ow/matches/${id}/edit`;
  const form = (values, errors) => `
    <h2>edit game</h2>
    ${renderMatchForm({ ...ctx, values, errors, action, submit: "save", autoItem: false })}
    <form method="post" action="/ow/matches/${id}/delete" onsubmit="return confirm('Delete this game?')">
      <button type="submit" class="danger">delete game</button> <a href="/ow/matches/${id}">cancel</a>
    </form>`;

  if (request.method === "GET") {
    return page("edit game", form(matchToValues(match, ctx), {}));
  }

  const { values, errors, row } = parseMatchForm(await request.formData(), ctx);

  if (Object.keys(errors).length) {
    return page("edit game", form(values, errors), 422);
  }

  await db.prepare(
    `UPDATE matches SET played_on = ?, map_id = ?, queue = ?, stack_size = ?,
       main_hero_id = ?, result = ?, note = ?, focus_item_id = ?, focus_correct = ?,
       focus_total = ?, focus_note = ? WHERE id = ?`,
  )
    .bind(...bindRow(row), id)
    .run();

  return redirect(`/ow/matches/${id}`);
}

export async function deleteMatch(request, env, id) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  await env.OW_DB.prepare("DELETE FROM matches WHERE id = ?").bind(id).run();
  return redirect("/ow/matches");
}

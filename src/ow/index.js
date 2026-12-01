import { requireAdmin } from "../shared/auth.js";
import { planImport } from "./import.js";
import { renderHome, renderItem, renderItems, renderMatch, renderMatches } from "./pages.js";
import { createMatch, deleteMatch, editMatch, saveItem } from "./write.js";
import { list, notFound, page } from "./view.js";
import { reviewNotes, saveNote } from "./notes.js";
import { renderStats } from "./stats-page.js";
import { renderMap } from "./map-page.js";
import { deleteCard, editCard, renderCard, renderCards } from "./card-pages.js";

const importForm = `
    <h2>import from the sheet</h2>
    <p class="muted">Download the Practice Items and Game Data tabs as CSV (File → Download → CSV, one tab at a time). Nothing is written unless both files import cleanly.</p>
    <form method="post" action="/ow/import" enctype="multipart/form-data">
      <label for="items">practice items csv</label>
      <p><input id="items" name="items" type="file" accept=".csv,text/csv" required></p>
      <label for="games">game data csv</label>
      <p><input id="games" name="games" type="file" accept=".csv,text/csv" required></p>
      <p><button type="submit">import</button></p>
    </form>`;

// One-time move from the sheet. Only runs into an empty tracker, so it can't
// duplicate games, and writes everything in one batch (a single transaction).
async function handleImport(request, env) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  const existing = await env.OW_DB.prepare(
    "SELECT (SELECT count(*) FROM matches) + (SELECT count(*) FROM practice_items) AS n",
  ).first("n");

  if (existing > 0) {
    return page("import", `<p>The tracker already has data, so the import is closed.</p>`, 409);
  }

  if (request.method === "GET") {
    return page("import", importForm);
  }

  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const form = await request.formData();
  const itemsFile = form.get("items");
  const gamesFile = form.get("games");

  if (typeof itemsFile?.text !== "function" || typeof gamesFile?.text !== "function") {
    return page("import", `<p>Choose both CSV files.</p>${importForm}`, 400);
  }

  const [heroes, maps] = await Promise.all([
    env.OW_DB.prepare("SELECT id, name FROM heroes").all(),
    env.OW_DB.prepare("SELECT id, name FROM maps").all(),
  ]);

  const plan = planImport({
    itemsCsv: await itemsFile.text(),
    gamesCsv: await gamesFile.text(),
    heroes: heroes.results,
    maps: maps.results,
  });

  if (plan.errors.length) {
    return page(
      "import",
      `<p>Nothing was imported. Fix these in the sheet and try again:</p>${list(plan.errors)}${importForm}`,
      422,
    );
  }

  const db = env.OW_DB;
  const statements = [
    ...plan.items.map((item) =>
      db.prepare(
        `INSERT INTO practice_items
           (title, hero_id, role, success_def, failure_def, direction, goal_pct)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        item.title, item.heroId, item.role, item.successDef, item.failureDef,
        item.direction, item.goal,
      ),
    ),
    ...plan.matches.map((m) =>
      db.prepare(
        `INSERT INTO matches
           (played_on, map_id, format, competitive, stack_size, main_hero_id, note,
            focus_item_id, focus_correct, focus_total, focus_note)
         VALUES (?, ?, ?, ?, ?, ?, ?,
           (SELECT id FROM practice_items WHERE title = ?), ?, ?, ?)`,
      ).bind(
        m.playedOn, m.mapId, m.format, m.competitive, m.stackSize, m.heroId, m.note,
        m.focus?.itemTitle ?? null, m.focus?.correct ?? null,
        m.focus?.total ?? null, m.focus?.note ?? null,
      ),
    ),
  ];

  await db.batch(statements);

  const days = new Set(plan.matches.map((m) => m.playedOn)).size;
  const incomplete = await db.prepare(
    `SELECT m.played_on, mp.name AS map, h.name AS hero
     FROM matches_v m JOIN maps mp ON mp.id = m.map_id JOIN heroes h ON h.id = m.main_hero_id
     WHERE NOT m.is_complete ORDER BY m.played_on, m.id`,
  ).all();

  return page(
    "import",
    `<p>Imported ${plan.items.length} practice items and ${plan.matches.length} games across ${days} days.</p>
    ${incomplete.results.length
      ? `<p>${incomplete.results.length} games are incomplete (missing a map or matchup lesson, focus counts or a result). They're left out of game stats until then; any focus counts they have already count toward their practice item:</p>
    ${list(incomplete.results.map((m) => `${m.played_on}, ${m.map}, ${m.hero}`))}`
      : ""}
    ${plan.warnings.length ? `<p class="muted">Notes:</p>${list(plan.warnings)}` : ""}
    <p><a href="/ow">back to ow</a></p>`,
  );
}

export async function handleOw(request, env, url) {
  const path = url.pathname;

  if (path === "/ow/import") {
    return handleImport(request, env);
  }

  const [, id, action] = path.match(/^\/ow\/matches\/(\d+)(?:\/(edit|delete))?$/) ?? [];
  const itemId = path.match(/^\/ow\/items\/(\d+)\/edit$/)?.[1];
  const [, cardId, cardAction] = path.match(/^\/ow\/cards\/(\d+)(?:\/(edit|delete))?$/) ?? [];

  if (path === "/ow/items/new") return saveItem(request, env);
  if (itemId) return saveItem(request, env, Number(itemId));
  if (cardAction === "edit") return editCard(request, env, Number(cardId));
  if (path === "/ow/notes" && request.method === "GET") return reviewNotes(request, env, url);
  const noteId = path.match(/^\/ow\/notes\/(\d+)$/)?.[1];
  if (noteId && request.method === "POST") return saveNote(request, env, Number(noteId));

  if (request.method === "POST") {
    if (path === "/ow") return createMatch(request, env);
    if (id && action === "edit") return editMatch(request, env, Number(id));
    if (id && action === "delete") return deleteMatch(request, env, Number(id));
    if (cardAction === "delete") return deleteCard(request, env, Number(cardId));
    return new Response("Method Not Allowed", { status: 405 });
  }

  if (request.method !== "GET") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  if (path === "/ow") return renderHome(request, env, url);
  if (path === "/ow/matches") return renderMatches(env, url);
  if (path === "/ow/items") return renderItems(request, env);
  if (path === "/ow/cards") return renderCards(env);
  if (path === "/ow/stats") return renderStats(env, url);
  const mapPage = path.match(/^\/ow\/maps\/(\d+)$/)?.[1];
  if (mapPage) return renderMap(env, Number(mapPage));
  if (cardId && !cardAction) return renderCard(request, env, Number(cardId));
  if (id && !action) return renderMatch(request, env, Number(id));
  if (id && action === "edit") return editMatch(request, env, Number(id));

  const itemPage = path.match(/^\/ow\/items\/(\d+)$/)?.[1];
  if (itemPage) return renderItem(request, env, Number(itemPage));

  return notFound();
}

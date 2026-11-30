import { requireAdmin } from "../shared/auth.js";
import { escapeHtml, renderBody } from "../shared/html.js";
import { redirect } from "../shared/http.js";
import { cardLabel, parseAbout } from "./cards.js";
import { notFound, page } from "./view.js";

const key = (v) => String(v ?? "").trim().toLowerCase();

// A first guess at a note's lessons: one per line. Old notes mostly read
// "Orisa: …" or "Numbani: …", so a prefix naming heroes or a map becomes
// the target (one lesson per hero for "Reaper/Winston: …"); anything else
// is general, with the line kept whole.
export function guessLessons(note, { heroes, maps }) {
  const find = (list, part) =>
    list.find((x) => key(x.name) === part)
    ?? (part.length >= 3 ? list.find((x) => key(x.name).startsWith(part)) : undefined);

  return String(note ?? "").split("\n").map((l) => l.trim()).filter(Boolean).flatMap((line) => {
    const [, prefix, rest] = line.match(/^([^:]{1,40}?):\s*(.+)$/) ?? [];
    const parts = prefix ? prefix.split(/[/,]/).map((p) => key(p).replace(/^vs\.?\s+/, "")) : [];
    const targets = parts.map((p) => {
      const map = heroes.some((h) => key(h.name) === p) ? null : find(maps, p);
      if (map) return map.name;
      const hero = find(heroes, p);
      return hero ? `vs ${hero.name}` : null;
    });
    if (!targets.length || targets.includes(null)) return [{ about: "general", body: line }];
    return targets.map((about) => ({ about, body: rest }));
  });
}

const NEXT = `
  SELECT m.id, m.played_on, m.note, m.main_hero_id, mp.name AS map, h.name AS hero
  FROM matches m JOIN maps mp ON mp.id = m.map_id JOIN heroes h ON h.id = m.main_hero_id
  WHERE trim(coalesce(m.note, '')) != '' AND m.note_reviewed_at IS NULL`;

const references = (db) => Promise.all([
  db.prepare("SELECT id, name FROM heroes ORDER BY name").all().then((r) => r.results),
  db.prepare("SELECT id, name FROM maps ORDER BY name").all().then((r) => r.results),
]);

// GET /ow/notes shows the first old note not yet reviewed, or the first
// after `from` (the one just saved or skipped).
export async function reviewNotes(request, env, url) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  const db = env.OW_DB;
  const from = Number(url.searchParams.get("from")) || null;
  const after = from === null ? null : await db.prepare("SELECT played_on, id FROM matches WHERE id = ?").bind(from).first();
  const [game, left] = await Promise.all([
    after
      ? db.prepare(`${NEXT} AND (m.played_on, m.id) > (?, ?) ORDER BY m.played_on, m.id LIMIT 1`).bind(after.played_on, after.id).first()
      : db.prepare(`${NEXT} ORDER BY m.played_on, m.id LIMIT 1`).first(),
    db.prepare(`SELECT count(*) AS n FROM (${NEXT})`).first("n"),
  ]);

  if (!game) {
    return page("old notes", left
      ? `<p>No more notes after that one. ${left} skipped: <a href="/ow/notes">go through them</a>.</p>`
      : `<p>Every old note has been reviewed.</p><p><a href="/ow">back to ow</a></p>`);
  }

  const [heroes, maps] = await references(db);
  return noteForm(db, game, left, { lessons: [...guessLessons(game.note, { heroes, maps }), { about: game.map, body: "" }] }, {}, maps, heroes);
}

async function noteForm(db, game, left, values, errors, maps, heroes, status = 200) {
  const written = (await db.prepare(
    `SELECT c.kind, c.body, mp.name AS map, h.name AS vs FROM cards c
     LEFT JOIN maps mp ON mp.id = c.map_id LEFT JOIN heroes h ON h.id = c.vs_hero_id
     WHERE c.source_match_id = ? ORDER BY c.id`,
  ).bind(game.id).all()).results;
  const err = (name) => (errors[name] ? ` <span class="error">${escapeHtml(errors[name])}</span>` : "");
  const rows = values.lessons;

  return page("old notes", `
    <p class="muted">${left} old ${left === 1 ? "note" : "notes"} to review</p>
    <h2><a href="/ow/matches/${game.id}">${game.played_on} · ${escapeHtml(game.map)}</a> <span class="muted">· ${escapeHtml(game.hero)}</span></h2>
    <div class="body">${renderBody(game.note)}</div>

    <form method="post" action="/ow/notes/${game.id}" class="ow-form">
      <fieldset class="lessons">
        <legend>cards for ${escapeHtml(game.hero)} <span class="muted">about: a map, "vs" a hero, or "general" · clear a line to leave it out</span></legend>
        ${written.length ? `<ul class="existing">${written.map((c) => `<li><span class="muted">${escapeHtml(cardLabel(c))}</span> ${escapeHtml(c.body)}</li>`).join("")}</ul>` : ""}
        ${rows.map((l, i) => `
        <div class="lesson">
          <input type="text" name="about" list="ow-about" value="${escapeHtml(l.about)}" aria-label="about" class="about">
          <input type="text" name="body" value="${escapeHtml(l.body)}" aria-label="lesson"${i === 0 ? " autofocus" : ""}>${err(`about_${i}`)}
        </div>`).join("")}
        <button type="button" class="add-lesson">+ add a card</button>
      </fieldset>
      <p><button type="submit">save and next</button> <a href="/ow/notes?from=${game.id}">skip for now</a></p>
      <p class="muted">Saving marks the note reviewed, with or without cards. The note itself stays on the game.</p>
    </form>
    <datalist id="ow-about"><option value="general">${maps.map((m) => `<option value="${escapeHtml(m.name)}">`).join("")}${heroes.map((h) => `<option value="vs ${escapeHtml(h.name)}">`).join("")}</datalist>
    <script>
      (() => {
        const form = document.querySelector('form[action^="/ow/notes/"]');
        form.querySelector(".add-lesson").addEventListener("click", (e) => {
          const rows = form.querySelectorAll(".lesson");
          const row = rows[rows.length - 1].cloneNode(true);
          row.querySelector("[name=body]").value = "";
          row.querySelector(".error")?.remove();
          e.target.before(row);
          row.querySelector("[name=about]").focus();
        });
        form.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) form.requestSubmit();
        });
      })();
    </script>`, status);
}

// POST /ow/notes/:id saves the cards and marks the note reviewed, together.
export async function saveNote(request, env, id) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  const db = env.OW_DB;
  const game = await db.prepare(`${NEXT} AND m.id = ?`).bind(id).first();
  if (!game) return notFound();

  const [heroes, maps] = await references(db);
  const form = await request.formData();
  const abouts = form.getAll("about").map((a) => String(a).trim());
  const lessons = form.getAll("body")
    .map((b, i) => ({ about: abouts[i] ?? "", body: String(b).trim(), i }))
    .filter((l) => l.body);

  const errors = {};
  const cards = lessons.map((l) => {
    const { row, error } = parseAbout(l.about, { heroes, maps });
    if (error) errors[`about_${l.i}`] = error;
    return row && { ...row, body: l.body };
  });

  if (Object.keys(errors).length) {
    // Re-render every submitted line, so error indexes still line up.
    const values = { lessons: form.getAll("body").map((b, i) => ({ about: abouts[i] ?? "", body: String(b) })) };
    const left = await db.prepare(`SELECT count(*) AS n FROM (${NEXT})`).first("n");
    return noteForm(db, game, left, values, errors, maps, heroes, 422);
  }

  await db.batch([
    ...cards.map((c) => db.prepare(
      `INSERT INTO cards (kind, hero_id, map_id, vs_hero_id, body, source_match_id) VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(c.kind, game.main_hero_id, c.map_id, c.vs_hero_id, c.body, id)),
    db.prepare("UPDATE matches SET note_reviewed_at = unixepoch() WHERE id = ?").bind(id),
  ]);
  return redirect(`/ow/notes?from=${id}`);
}

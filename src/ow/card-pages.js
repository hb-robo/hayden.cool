import { isAuthenticated, requireAdmin } from "../shared/auth.js";
import { escapeHtml } from "../shared/html.js";
import { redirect } from "../shared/http.js";
import { GRADE_WORDS, cardLabel, loadCards, parseCardForm } from "./cards.js";
import { stateLabel } from "./schedules.js";
import { notFound, page } from "./view.js";

const rank = (c) => ({ due: 0, learning: 1, scheduled: 2 })[c.state.status];
const byUrgency = (a, b) => rank(a) - rank(b) || b.state.overdue - a.state.overdue || a.id - b.id;

// Every card, grouped by hero; due first within each.
export async function renderCards(env) {
  const cards = await loadCards(env.OW_DB);
  const heroes = new Map();
  for (const c of [...cards].sort((a, b) => a.hero.localeCompare(b.hero) || byUrgency(a, b))) {
    if (!heroes.has(c.hero)) heroes.set(c.hero, []);
    heroes.get(c.hero).push(c);
  }

  const row = (c) => `<li><span class="muted">${escapeHtml(cardLabel(c))} · ${escapeHtml(stateLabel(c.state))}</span> <a href="/ow/cards/${c.id}">${escapeHtml(c.body)}</a></li>`;

  return page(
    "cards",
    `${cards.length ? "" : `<p class="muted">no cards yet: lessons written in the log form become cards.</p>`}
    ${[...heroes].map(([hero, list]) => `<h2>${escapeHtml(hero)}</h2><ul>${list.map(row).join("")}</ul>`).join("")}
    <p><a href="/ow">back to ow</a></p>`,
  );
}

async function findCard(db, id) {
  return (await loadCards(db)).find((c) => c.id === id) ?? null;
}

const STATUS = {
  learning: () => "learning: needs applying on the next 2 play days it comes up",
  due: (s) => `review due${s.overdue ? ` (${s.overdue} ${s.overdue === 1 ? "day" : "days"} over)` : ""}: grade it in the next game it comes up`,
  scheduled: (s) => `next review ${s.due} (${s.interval}-day interval${s.mature ? ", mature" : ""})`,
};

export async function renderCard(request, env, id) {
  const db = env.OW_DB;
  const card = await findCard(db, id);
  if (!card) return notFound();

  const [source, reviews] = await Promise.all([
    card.source_match_id === null ? null : db.prepare(
      "SELECT m.id, m.played_on, mp.name AS map FROM matches m JOIN maps mp ON mp.id = m.map_id WHERE m.id = ?",
    ).bind(card.source_match_id).first(),
    db.prepare(
      `SELECT r.grade, m.id, m.played_on, mp.name AS map FROM card_reviews r
       JOIN matches m ON m.id = r.match_id JOIN maps mp ON mp.id = m.map_id
       WHERE r.card_id = ? ORDER BY m.played_on, m.id`,
    ).bind(id).all().then((r) => r.results),
  ]);

  // Put each schedule event on the review that caused it: the day's first
  // counted grade, or the grade it names (an early "again").
  const events = new Map();
  for (const h of card.state.history) {
    const r = reviews.find((x) => x.played_on === h.date && x.grade !== "na" && (!h.as || x.grade === h.as));
    if (r) events.set(r, h);
  }
  const rows = reviews.map((r) => {
    const h = events.get(r);
    return `
      <tr>
        <td>${r.played_on}</td>
        <td><a href="/ow/matches/${r.id}">${escapeHtml(r.map)}</a></td>
        <td>${GRADE_WORDS[r.grade]}</td>
        <td>${h ? `${h.event}${h.interval ? ` → ${h.interval}d` : ""}` : ""}</td>
      </tr>`;
  }).join("");

  const admin = await isAuthenticated(request, env);

  return page(
    "card",
    `<h2>${escapeHtml(card.body)}</h2>
    <p class="muted">${escapeHtml(card.hero)} · ${card.kind === "map" ? `<a href="/ow/maps/${card.map_id}">${escapeHtml(card.map)}</a>` : escapeHtml(cardLabel(card))}${source ? ` · from <a href="/ow/matches/${source.id}">${source.played_on}, ${escapeHtml(source.map)}</a>` : ""}</p>
    <p>${escapeHtml(STATUS[card.state.status](card.state))}</p>

    ${reviews.length
      ? `<div class="scroll"><table class="games">
      <tr class="head"><th>date</th><th>game</th><th>grade</th><th>schedule</th></tr>${rows}
    </table></div>`
      : `<p class="muted">not graded in any game yet.</p>`}

    <p>${admin ? `<a href="/ow/cards/${id}/edit">edit</a> · ` : ""}<a href="/ow/cards">all cards</a></p>`,
  );
}

// GET shows the form; POST saves. The hero stays fixed: the card's grades
// come from that hero's games.
export async function editCard(request, env, id) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  const db = env.OW_DB;
  const card = await findCard(db, id);
  if (!card) return notFound();

  const [heroes, maps] = await Promise.all([
    db.prepare("SELECT id, name FROM heroes ORDER BY name").all().then((r) => r.results),
    db.prepare("SELECT id, name FROM maps ORDER BY name").all().then((r) => r.results),
  ]);

  const form = (values, errors) => {
    const err = (name) => (errors[name] ? ` <span class="error">${escapeHtml(errors[name])}</span>` : "");
    return `
    <h2>edit card</h2>
    <p class="muted">${escapeHtml(card.hero)}</p>
    <form method="post" action="/ow/cards/${id}/edit" class="ow-form">
      <label for="cf-about">about <span class="muted">(a map, "vs" a hero, or "general")</span></label>
      <input id="cf-about" type="text" name="about" list="ow-about" value="${escapeHtml(values.about)}" required>${err("about")}
      <label for="cf-body">lesson</label>
      <input id="cf-body" type="text" name="body" value="${escapeHtml(values.body)}" required autofocus>${err("body")}
      <p><button type="submit">save</button> <a href="/ow/cards/${id}">cancel</a></p>
    </form>
    <datalist id="ow-about"><option value="general">${maps.map((m) => `<option value="${escapeHtml(m.name)}">`).join("")}${heroes.map((h) => `<option value="vs ${escapeHtml(h.name)}">`).join("")}</datalist>
    <form method="post" action="/ow/cards/${id}/delete" onsubmit="return confirm('Delete this card and its grades?')">
      <button type="submit" class="danger">delete card</button>
    </form>`;
  };

  if (request.method === "GET") {
    return page("edit card", form({ about: cardLabel(card), body: card.body }, {}));
  }

  const { values, errors, row } = parseCardForm(await request.formData(), { heroes, maps });
  if (Object.keys(errors).length) return page("edit card", form(values, errors), 422);

  await db.prepare("UPDATE cards SET kind = ?, map_id = ?, vs_hero_id = ?, body = ? WHERE id = ?")
    .bind(row.kind, row.map_id, row.vs_hero_id, row.body, id).run();
  return redirect(`/ow/cards/${id}`);
}

export async function deleteCard(request, env, id) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  await env.OW_DB.prepare("DELETE FROM cards WHERE id = ?").bind(id).run();
  return redirect("/ow/cards");
}

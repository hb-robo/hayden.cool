import { escapeHtml, renderBody } from "../shared/html.js";
import { loadCards } from "./cards.js";
import { stateLabel } from "./schedules.js";
import { breakdown } from "./stats.js";
import { notFound, page } from "./view.js";

const pct = (x) => (x === null ? "" : `${Math.round(100 * x)}%`);
const record = (r) => (r.W + r.L + r.D ? `${r.W}–${r.L}${r.D ? `–${r.D}` : ""}` : "");

// Everything about one map: your record there by hero (complete games),
// its cards, and the old notes from games on it.
export async function renderMap(env, id) {
  const db = env.OW_DB;
  const map = await db.prepare("SELECT id, name, mode_type FROM maps WHERE id = ?").bind(id).first();
  if (!map) return notFound();

  const [games, cards] = await Promise.all([
    db.prepare(
      `SELECT m.id, m.played_on, m.result, m.is_complete, m.note, h.name AS hero
       FROM matches_v m JOIN heroes h ON h.id = m.main_hero_id
       WHERE m.map_id = ? ORDER BY m.played_on DESC, m.id DESC`,
    ).bind(id).all().then((r) => r.results),
    loadCards(db).then((all) => all.filter((c) => c.kind === "map" && c.map_id === id)),
  ]);

  const counted = games.filter((g) => g.is_complete);
  const all = breakdown(counted, () => "all")[0];
  const byHero = breakdown(counted, (g) => g.hero);
  const notes = games.filter((g) => g.note?.trim());
  const rank = (c) => ({ due: 0, learning: 1, scheduled: 2 })[c.state.status];
  const heroes = [...new Set(cards.map((c) => c.hero))].sort();

  return page(
    map.name,
    `<h2>${escapeHtml(map.name)} <span class="muted">· ${escapeHtml(map.mode_type.toLowerCase())}</span></h2>
    <p>${games.length} ${games.length === 1 ? "game" : "games"}${games.length ? ` · <a href="/ow/matches?map=${id}">all of them</a>` : ""}</p>

    ${counted.length ? `<div class="scroll"><table class="games">
      <tr class="head"><th></th><th class="num">games</th><th class="num">w–l</th><th class="num">win %</th></tr>
      ${[{ ...all, key: "all heroes" }, ...(byHero.length > 1 ? byHero : [])].map((r) => `<tr><td>${escapeHtml(r.key)}</td><td class="num">${r.games}</td><td class="num">${record(r)}</td><td class="num">${pct(r.winRate)}</td></tr>`).join("")}
    </table></div>
    <p class="muted">complete games${games.length > counted.length ? `; ${games.length - counted.length} incomplete left out` : ""}. win % leaves out draws.</p>` : ""}

    <h2>cards</h2>
    ${heroes.length ? heroes.map((hero) => `
    <p>${escapeHtml(hero)}</p>
    <ul>${cards.filter((c) => c.hero === hero).sort((a, b) => rank(a) - rank(b) || a.id - b.id)
      .map((c) => `<li><span class="muted">${escapeHtml(stateLabel(c.state))}</span> <a href="/ow/cards/${c.id}">${escapeHtml(c.body)}</a></li>`).join("")}</ul>`).join("")
      : `<p class="muted">no cards for this map yet.</p>`}

    ${notes.length ? `<h2>old notes</h2>
    ${notes.map((g) => `<p class="muted"><a href="/ow/matches/${g.id}">${g.played_on}</a> · ${escapeHtml(g.hero)}</p><div class="body">${renderBody(g.note)}</div>`).join("")}` : ""}`,
  );
}

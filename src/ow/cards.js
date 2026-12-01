import { today } from "./dates.js";
import { scheduleCard } from "./schedule.js";

// Every card with its schedule as of today: two queries, however many cards.
export async function loadCards(db, date = today()) {
  const [cards, reviews] = await Promise.all([
    db.prepare(
      `SELECT c.id, c.kind, c.hero_id, c.map_id, c.vs_hero_id, c.body, c.source_match_id,
         mp.name AS map, h.name AS vs, hh.name AS hero
       FROM cards c
       JOIN heroes hh ON hh.id = c.hero_id
       LEFT JOIN maps mp ON mp.id = c.map_id
       LEFT JOIN heroes h ON h.id = c.vs_hero_id
       ORDER BY c.id`,
    ).all(),
    db.prepare(
      `SELECT r.card_id, m.played_on, r.grade FROM card_reviews r
       JOIN matches m ON m.id = r.match_id ORDER BY m.played_on, m.id`,
    ).all(),
  ]);

  const byCard = new Map();
  for (const r of reviews.results) {
    if (!byCard.has(r.card_id)) byCard.set(r.card_id, []);
    byCard.get(r.card_id).push(r);
  }

  // atGoal: whether the card's last grade (not counting "didn't come up") was applied.
  return cards.results.map((c) => {
    const reviews = byCard.get(c.id) ?? [];
    const last = reviews.filter((r) => r.grade !== "na").at(-1);
    return { ...c, state: { ...scheduleCard(reviews, date), atGoal: last?.grade === "applied" } };
  });
}

export const cardLabel = (c) => (c.kind === "map" ? c.map : c.kind === "matchup" ? `vs ${c.vs}` : "general");

const key = (v) => String(v ?? "").trim().toLowerCase();

// What a card is about, from text: a map name, "vs <hero>", or "general".
// Returns { row } or { error }.
export function parseAbout(about, { heroes, maps }) {
  const vs = about.match(/^vs\s+(.+)$/i)?.[1];
  const hero = vs && heroes.find((h) => key(h.name) === key(vs));
  const map = maps.find((m) => key(m.name) === key(about));

  if (key(about) === "general") return { row: { kind: "general", map_id: null, vs_hero_id: null } };
  if (map) return { row: { kind: "map", map_id: map.id, vs_hero_id: null } };
  if (hero) return { row: { kind: "matchup", map_id: null, vs_hero_id: hero.id } };
  return { error: vs ? `no hero called "${vs}"` : about ? `no map called "${about}"` : "pick a map, a matchup or general" };
}

// The card edit form.
export function parseCardForm(form, ctx) {
  const values = { about: String(form.get("about") ?? "").trim(), body: String(form.get("body") ?? "").trim() };
  const errors = {};
  const { row, error } = parseAbout(values.about, ctx);
  if (error) errors.about = error;
  if (!values.body) errors.body = "write the lesson";
  return { values, errors, row: row && { ...row, body: values.body } };
}

export const GRADE_WORDS = { applied: "applied", partly: "partly", missed: "missed", na: "didn't come up", again: "again" };

// Cards to show for a game: the hero's cards for this map, against the listed
// enemies, and general ones. Due first (most overdue first), then learning,
// then scheduled. Cards written from `excludeMatchId` (the game being edited)
// are left out: a lesson isn't graded in the game it came from.
export function cardsForGame(cards, { heroId, mapId, opponentIds = [], excludeMatchId = null }) {
  const rank = (c) => ({ due: 0, learning: 1, scheduled: 2 })[c.state.status];
  return cards
    .filter((c) => c.hero_id === heroId && (excludeMatchId === null || c.source_match_id !== excludeMatchId))
    .filter((c) =>
      (c.kind === "map" && c.map_id === mapId)
      || (c.kind === "matchup" && opponentIds.includes(c.vs_hero_id))
      || c.kind === "general")
    .sort((a, b) => rank(a) - rank(b) || b.state.overdue - a.state.overdue || a.id - b.id);
}

export const GRADE_OPTIONS = [
  ["", "—"],
  ["applied", "applied"],
  ["partly", "partly"],
  ["missed", "missed"],
  ["na", "didn't come up"],
  ["again", "again"],
];

// A scheduled card isn't up for review yet, so only "again" changes it;
// a grade it already has in this game stays selectable.
export function gradeOptionsFor(card, current = "") {
  if (card.state.status !== "scheduled") return GRADE_OPTIONS;
  return GRADE_OPTIONS.filter(([value]) => value === "" || value === "again" || value === current);
}

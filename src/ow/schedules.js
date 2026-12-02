import { today } from "./match-form.js";
import { scheduleItem } from "./schedule.js";

// Every item's schedule as of today, from one query over the counted games.
// Returns a Map of item id → scheduleItem() state.
export async function loadSchedules(db, items, date = today()) {
  const games = await db.prepare(
    `SELECT focus_item_id, played_on, focus_correct AS correct, focus_total AS total
     FROM matches WHERE focus_total IS NOT NULL ORDER BY played_on, id`,
  ).all();

  const byItem = new Map(items.map((i) => [i.id, []]));
  for (const g of games.results) byItem.get(g.focus_item_id)?.push(g);

  // atGoal: whether the item's last counted play day met its goal.
  return new Map(items.map((i) => {
    const games = byItem.get(i.id).filter((g) => g.total > 0);
    const last = games.filter((g) => g.played_on === games.at(-1)?.played_on);
    const correct = last.reduce((n, g) => n + g.correct, 0);
    const total = last.reduce((n, g) => n + g.total, 0);
    return [i.id, { ...scheduleItem(i, byItem.get(i.id), date), atGoal: total > 0 && correct * 100 >= i.goal_pct * total }];
  }));
}

// Items to practice now: due first (most overdue first), then learning.
// Within each, hero items before role items before all-heroes items.
export function practiceOrder(items, schedules) {
  const specificity = (i) => (i.hero_id ? 0 : i.role ? 1 : 2);
  const rank = (i) => {
    const s = schedules.get(i.id);
    return s.status === "due" ? [0, -s.overdue, specificity(i)] : [1, 0, specificity(i)];
  };
  const compare = (a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.id - b.id;
  };

  return items
    .filter((i) => ["due", "learning"].includes(schedules.get(i.id)?.status))
    .sort(compare);
}

// A schedule event for history tables: "good → 44d (21d late)",
// "learned → 7d (over 10 games)".
export const eventLabel = (h) =>
  `${h.event}${h.interval ? ` → ${h.interval}d` : ""}${h.late ? ` <span class="muted">(${h.late}d late)</span>` : ""}${h.via ? ` <span class="muted">(over ${h.via})</span>` : ""}`;

export function stateLabel(state) {
  if (state.status === "learning") return "learning";
  if (state.status === "due") return state.overdue ? `due, ${state.overdue}d over` : "due";
  return `next review ${state.due}${state.mature ? " · mature" : ""}`;
}

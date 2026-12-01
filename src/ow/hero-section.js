import { escapeHtml } from "../shared/html.js";
import { loadCards } from "./cards.js";
import { rangeBar } from "./chart.js";
import { loadSchedules } from "./schedules.js";
import { coverage, gap, habits, heroResults } from "./stats.js";
import { tip } from "./view.js";

const points = (x) => {
  const n = Math.round(x * 100);
  return `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n)}`;
};

const TIPS = {
  games: "Complete games on this hero, any date, within the filters above.",
  results: "Points above or below the role's average win %. Each hero starts as if it had 20 average games, so a few games stay near the middle. Dot: best guess. Line: 80% range (hover a bar for its numbers). With one hero in a role, its plain win %.",
  habits: "How much of this hero's practice items and cards are settled: mature counts fully, scheduled two-thirds, learning but at its goal last time a third. Items and cards weigh the same.",
  cards: "Maps and enemy heroes you've played on this hero (within the filters) that have a mature card.",
};

// The "heroes" section of /ow/stats: results against the role's average,
// and habits, side by side. `games` are the page's filtered games.
export async function heroSection(db, games) {
  const complete = games.filter((g) => g.is_complete);
  if (!complete.length) return "";

  const [items, cards, opponents] = await Promise.all([
    db.prepare("SELECT id, hero_id, goal_pct FROM practice_items WHERE hero_id IS NOT NULL").all().then((r) => r.results),
    loadCards(db),
    db.prepare("SELECT match_id, hero_id FROM match_opponents").all().then((r) => r.results),
  ]);
  const schedules = await loadSchedules(db, items);
  const opponentsOf = new Map();
  for (const o of opponents) opponentsOf.set(o.match_id, [...(opponentsOf.get(o.match_id) ?? []), o.hero_id]);

  const heroIds = new Map(games.map((g) => [g.hero, g.hero_id]));
  const notes = [];

  const rows = heroResults(complete).map((role) => `
      <tr class="day"><th colspan="5">${role.role.toLowerCase()}${role.avg === null ? "" : ` <span class="muted normal">· average ${Math.round(role.avg * 100)}%</span>`}</th></tr>
      ${role.heroes.map((h) => {
        const id = heroIds.get(h.key);
        const mine = cards.filter((c) => c.hero_id === id);
        const habit = habits(items.filter((i) => i.hero_id === id).map((i) => schedules.get(i.id)), mine.map((c) => c.state));
        const cov = coverage(games.filter((g) => g.hero_id === id), opponentsOf, mine);
        const note = gap(h.result, habit);
        if (note) notes.push(`<p><strong>${escapeHtml(h.key)}:</strong> ${note}</p>`);

        const r = h.result;
        const result = !r ? `<span class="muted">–</span>`
          : r.raw !== undefined ? `${Math.round(r.raw * 100)}% <span class="muted">win</span>`
          : `${rangeBar(r, `80% range: ${points(r.lo)} to ${points(r.hi)}`)} ${points(r.delta)}`;
        return `<tr><td>${escapeHtml(h.key)}</td><td class="num">${h.games}</td><td>${result}</td><td class="num">${habit === null ? "–" : `${Math.round(habit * 100)}%`}</td><td class="num">${cov.played ? `${cov.covered}/${cov.played}` : "–"}</td></tr>`;
      }).join("")}`).join("");

  return `
    <h2>heroes</h2>
    <div class="scroll"><table class="games heroes">
      <tr class="head"><th></th><th class="num">${tip("games", TIPS.games)}</th><th>${tip("results", TIPS.results)}</th><th class="num">${tip("habits", TIPS.habits)}</th><th class="num">${tip("cards", TIPS.cards)}</th></tr>
      ${rows}
    </table></div>
    ${notes.join("")}`;
}

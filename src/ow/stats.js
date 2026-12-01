// Stats for /ow/stats, as pure functions over plain rows so they can be
// checked against the sheet's Summary tab.
import { addDays, daysBetween } from "./dates.js";

export function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// The season containing `today`, else the last one to start before it.
export function currentSeason(seasons, today) {
  const started = seasons.filter((s) => s.starts_on <= today).sort((a, b) => a.starts_on.localeCompare(b.starts_on));
  return started.find((s) => s.ends_on >= today) ?? started.at(-1) ?? null;
}

// The Summary tab's rows: inclusive date ranges ending today (or at the
// season's end, for a past season).
export function windows(today, seasons, firstDate) {
  const last = (n, label) => ({ key: `${n}d`, label, from: addDays(today, 1 - n), to: today });
  const season = currentSeason(seasons, today);
  return [
    last(7, "last 7 days"),
    last(14, "last 14 days"),
    last(30, "last 30 days"),
    last(90, "last 90 days"),
    ...(season ? [{ key: `s${season.id}`, label: "this season", from: season.starts_on, to: season.ends_on < today ? season.ends_on : today }] : []),
    ...(firstDate ? [{ key: "all", label: "since start", from: firstDate, to: today }] : []),
  ];
}

// `dates`: one played_on per game.
export function activity(dates, { from, to }) {
  const perDay = new Map();
  for (const d of dates) if (d >= from && d <= to) perDay.set(d, (perDay.get(d) ?? 0) + 1);
  const days = daysBetween(from, to) + 1;
  const playDays = perDay.size;
  return {
    playDays,
    share: playDays / days,
    games: [...perDay.values()].reduce((a, b) => a + b, 0),
    median: median([...perDay.values()]),
    perWeek: playDays / (days / 7),
  };
}

// Game counts per day for the `weeks` weeks (Sunday first) ending this week,
// newest first. Days after today are null.
export function calendar(dates, today, weeks = 12) {
  const counts = new Map();
  for (const d of dates) counts.set(d, (counts.get(d) ?? 0) + 1);
  const sunday = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
  return Array.from({ length: weeks }, (_, w) => {
    const start = addDays(sunday, -7 * w);
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(start, i);
      return d > today ? null : counts.get(d) ?? 0;
    });
    return { start, end: addDays(start, 6), days, median: median(days.filter((n) => n)) };
  });
}

// Games per group, with results. `games` have a `result` (W, L, D or null).
// Sorted by games, most first.
export function breakdown(games, keyOf) {
  const groups = new Map();
  for (const g of games) {
    const k = keyOf(g);
    if (!groups.has(k)) groups.set(k, { key: k, games: 0, W: 0, L: 0, D: 0 });
    const row = groups.get(k);
    row.games += 1;
    if (g.result) row[g.result] += 1;
  }
  return [...groups.values()]
    .map((r) => ({ ...r, share: r.games / games.length, winRate: r.W + r.L ? r.W / (r.W + r.L) : null }))
    .sort((a, b) => b.games - a.games || String(a.key).localeCompare(String(b.key)));
}

// Each hero's last 30 days against the 30 before (complete games).
export function heroDeltas(games, today, days = 30) {
  const split = addDays(today, 1 - days);
  const start = addDays(split, -days);
  const now = games.filter((g) => g.played_on >= split && g.played_on <= today);
  const before = games.filter((g) => g.played_on >= start && g.played_on < split);
  const rows = (list) => new Map(breakdown(list, (g) => g.hero).map((r) => [r.key, r]));
  const [a, b] = [rows(before), rows(now)];
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((hero) => ({ hero, before: a.get(hero) ?? null, now: b.get(hero) ?? null }))
    .sort((x, y) => (y.now?.games ?? 0) - (x.now?.games ?? 0) || (y.before?.games ?? 0) - (x.before?.games ?? 0) || x.hero.localeCompare(y.hero));
}

// Win rate over each run of `n` decided games (W or L), in order. Empty
// until there are n.
export function rolling(results, n = 20) {
  const decided = results.filter((r) => r === "W" || r === "L");
  return decided.slice(n - 1).map((_, i) => decided.slice(i, i + n).filter((r) => r === "W").length / n);
}

// ---------- hero skill ----------

const ROLE_ORDER = ["Tank", "Damage", "Support"];
const Z80 = 1.2816; // an 80% range

// Results per hero against their role's average win rate (draws left out).
// Each hero starts as if it had `prior` games at the role's average, so a
// few games stay near it. A role with one hero has nothing to compare
// against, so that hero gets its raw win rate. `games` have hero, role and
// result. Returns roles in order, each with its heroes, most games first.
export function heroResults(games, prior = 20) {
  return ROLE_ORDER.map((role) => {
    const mine = games.filter((g) => g.role === role);
    const heroes = breakdown(mine, (g) => g.hero);
    const decided = heroes.filter((h) => h.W + h.L);
    const W = decided.reduce((n, h) => n + h.W, 0);
    const L = decided.reduce((n, h) => n + h.L, 0);
    const avg = W + L ? W / (W + L) : null;
    return {
      role,
      avg: decided.length > 1 ? avg : null,
      heroes: heroes.map((h) => {
        const n = h.W + h.L;
        if (!n) return { ...h, result: null };
        if (decided.length === 1) return { ...h, result: { raw: h.W / n } };
        const p = (h.W + avg * prior) / (n + prior);
        const se = Math.sqrt((p * (1 - p)) / (n + prior));
        return { ...h, result: { delta: p - avg, lo: p - Z80 * se - avg, hi: p + Z80 * se - avg } };
      }),
    };
  }).filter((r) => r.heroes.length);
}

// How settled a schedule is: mature 1, scheduled (or due) 2/3, learning
// that was at its goal last time 1/3, otherwise 0.
export const settled = (s) => (s.status !== "learning" ? (s.mature ? 1 : 2 / 3) : s.atGoal ? 1 / 3 : 0);

// The habits score: items and cards each averaged, then the two averaged
// (either alone if the other has none). Null with neither.
export function habits(items, cards) {
  const mean = (xs) => (xs.length ? xs.reduce((n, s) => n + settled(s), 0) / xs.length : null);
  const parts = [mean(items), mean(cards)].filter((x) => x !== null);
  return parts.length ? parts.reduce((a, b) => a + b) / parts.length : null;
}

// Maps and matchups played (each game's map, each enemy in its vs) and how
// many have a mature card. `cards` are this hero's, with state.
export function coverage(games, opponentsOf, cards) {
  const played = new Set();
  for (const g of games) {
    played.add(`map:${g.map_id}`);
    for (const id of opponentsOf.get(g.id) ?? []) played.add(`vs:${id}`);
  }
  const mature = new Set(cards.filter((c) => c.state.mature)
    .map((c) => (c.kind === "map" ? `map:${c.map_id}` : `vs:${c.vs_hero_id}`)));
  return { covered: [...played].filter((t) => mature.has(t)).length, played: played.size };
}

// A line for heroes whose two scores disagree: strong habits without
// results above average yet, or clearly better results than habits.
export function gap(result, habit) {
  if (!result || result.delta === undefined || habit === null) return null;
  if (habit >= 0.6 && result.delta < 0.05) return "habits ahead of results";
  if (habit < 0.3 && result.lo > 0) return "results ahead of habits";
  return null;
}

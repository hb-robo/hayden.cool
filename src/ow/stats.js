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

import { test } from "node:test";
import assert from "node:assert/strict";
import { activity, breakdown, calendar, currentSeason, heroDeltas, median, rolling, windows } from "../../src/ow/stats.js";

// The sheet's 30 games by day ([Analysis] Dates), exported on 11/28.
const PER_DAY = { "2026-11-10": 5, "2026-11-15": 7, "2026-11-19": 1, "2026-11-20": 3, "2026-11-21": 2, "2026-11-27": 3, "2026-11-28": 9 };
const DATES = Object.entries(PER_DAY).flatMap(([d, n]) => Array(n).fill(d));
const SEASONS = [
  { id: 4, starts_on: "2026-08-11", ends_on: "2026-10-05" },
  { id: 5, starts_on: "2026-10-06", ends_on: "2026-12-05" },
];
const TODAY = "2026-11-28";

test("activity matches the sheet's Summary tab", () => {
  const rows = windows(TODAY, SEASONS, "2026-11-10").map((w) => {
    const a = activity(DATES, w);
    return [w.label, a.playDays, Math.round(a.share * 1000) / 10, a.games, a.median, Math.round(a.perWeek * 100) / 100];
  });
  assert.deepEqual(rows, [
    // label, days played, days played %, games, median per play day, days per week
    ["last 7 days", 2, 28.6, 12, 6, 2],
    ["last 14 days", 6, 42.9, 25, 3, 3],
    ["last 30 days", 7, 23.3, 30, 3, 1.63],
    ["last 90 days", 7, 7.8, 30, 3, 0.54],
    ["this season", 7, 13, 30, 3, 0.91],
    ["since start", 7, 36.8, 30, 3, 2.58],
  ]);
});

test("the current season, or the last one once it's over", () => {
  assert.equal(currentSeason(SEASONS, "2026-10-06").id, 5);
  assert.equal(currentSeason(SEASONS, "2026-10-05").id, 4);
  assert.equal(currentSeason(SEASONS, "2026-12-20").id, 5);
  assert.equal(currentSeason(SEASONS, "2026-01-01"), null);
  const after = windows("2026-12-20", SEASONS, "2026-11-10").find((w) => w.label === "this season");
  assert.deepEqual([after.from, after.to], ["2026-10-06", "2026-12-05"]);
  assert.deepEqual(windows(TODAY, [], null).map((w) => w.key), ["7d", "14d", "30d", "90d"]);
});

test("median", () => {
  assert.equal(median([]), null);
  assert.equal(median([9, 3]), 6);
  assert.equal(median([7, 1, 3, 2]), 2.5);
  assert.equal(median([3, 1, 2]), 2);
});

test("calendar: Sunday-first weeks, newest first, like the sheet's heatmap", () => {
  const weeks = calendar(DATES, TODAY, 3);
  assert.deepEqual(weeks.map((w) => [w.start, w.end, w.days, w.median]), [
    ["2026-11-22", "2026-11-28", [0, 0, 0, 0, 0, 3, 9], 6],
    ["2026-11-15", "2026-11-21", [7, 0, 0, 0, 1, 3, 2], 2.5],
    ["2026-11-08", "2026-11-14", [0, 0, 5, 0, 0, 0, 0], 5],
  ]);
  assert.deepEqual(calendar([], "2026-11-24", 1)[0].days, [0, 0, 0, null, null, null, null]);
  assert.equal(calendar([], TODAY, 1)[0].median, null);
});

test("breakdown: games, share and win rate without draws, most played first", () => {
  const games = [
    { hero: "Wuyang", result: "W" }, { hero: "Wuyang", result: "L" }, { hero: "Wuyang", result: "W" },
    { hero: "Wuyang", result: "D" }, { hero: "Hazard", result: null }, { hero: "Ana", result: "L" },
  ];
  assert.deepEqual(breakdown(games, (g) => g.hero), [
    { key: "Wuyang", games: 4, W: 2, L: 1, D: 1, share: 4 / 6, winRate: 2 / 3 },
    { key: "Ana", games: 1, W: 0, L: 1, D: 0, share: 1 / 6, winRate: 0 },
    { key: "Hazard", games: 1, W: 0, L: 0, D: 0, share: 1 / 6, winRate: null },
  ]);
});

test("hero deltas: last 30 days against the 30 before", () => {
  const g = (played_on, hero, result) => ({ played_on, hero, result });
  const rows = heroDeltas([
    g("2026-11-28", "Wuyang", "W"), g("2026-10-30", "Wuyang", "L"), g("2026-10-29", "Wuyang", "W"),
    g("2026-10-28", "Hazard", "W"), g("2026-09-29", "Hazard", "W"), g("2026-09-28", "Hazard", "L"),
  ], "2026-11-28");
  assert.deepEqual(rows.map((r) => [r.hero, r.before?.games ?? 0, r.now?.games ?? 0, r.now?.winRate ?? null]), [
    ["Wuyang", 1, 2, 0.5],
    ["Hazard", 1, 0, null], // 9/29 and 9/28 fall before the earlier window (9/30–10/29)
  ]);
});

test("rolling win rate over decided games only", () => {
  assert.deepEqual(rolling(["W", "L", "D", null, "W", "W"], 2), [0.5, 0.5, 1]);
  assert.deepEqual(rolling(["W", "L"], 3), []);
});

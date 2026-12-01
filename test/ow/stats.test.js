import { test } from "node:test";
import assert from "node:assert/strict";
import { activity, breakdown, calendar, coverage, currentSeason, gap, habits, heroDeltas, heroResults, median, rolling, settled, windows } from "../../src/ow/stats.js";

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

const results = (hero, role, w, l, d = 0) => [
  ...Array(w).fill({ hero, role, result: "W" }), ...Array(l).fill({ hero, role, result: "L" }), ...Array(d).fill({ hero, role, result: "D" }),
];
const round = (x) => Math.round(x * 1000) / 1000;

test("hero results: pulled toward the role's average, with an 80% range", () => {
  const roles = heroResults([...results("Wuyang", "Support", 8, 5), ...results("Ana", "Support", 2, 4)]);
  assert.equal(roles.length, 1);
  const [support] = roles;
  assert.equal(round(support.avg), round(10 / 19));
  const [wuyang, ana] = support.heroes;
  // (8 + 20 × 10/19) / (13 + 20) − 10/19
  assert.equal(round(wuyang.result.delta), round((8 + 20 * (10 / 19)) / 33 - 10 / 19));
  assert.ok(wuyang.result.lo < 0 && wuyang.result.hi > wuyang.result.delta);
  assert.ok(ana.result.delta < 0);
  // More games, narrower range.
  const many = heroResults([...results("Wuyang", "Support", 80, 50), ...results("Ana", "Support", 20, 40)])[0].heroes[0].result;
  assert.ok(many.hi - many.lo < wuyang.result.hi - wuyang.result.lo);
});

test("hero results: a lone hero in a role gets its raw win rate; no results gives null", () => {
  const roles = heroResults([...results("Hazard", "Tank", 3, 1), ...results("Shion", "Damage", 0, 0, 1)]);
  assert.deepEqual(roles.map((r) => r.role), ["Tank", "Damage"]);
  assert.equal(roles[0].avg, null);
  assert.deepEqual(roles[0].heroes[0].result, { raw: 0.75 });
  assert.equal(roles[1].heroes[0].result, null);
});

test("habits: mature 1, scheduled 2/3, learning at goal 1/3; items and cards weigh the same", () => {
  const s = (status, mature = false, atGoal = false) => ({ status, mature, atGoal });
  assert.deepEqual([s("scheduled", true), s("due", true), s("scheduled"), s("due"), s("learning", false, true), s("learning")].map(settled), [1, 1, 2 / 3, 2 / 3, 1 / 3, 0]);
  assert.equal(habits([], []), null);
  assert.equal(habits([s("scheduled", true)], []), 1);
  assert.equal(habits([s("scheduled", true)], [s("learning"), s("learning")]), 0.5); // (1 + 0) / 2, not 1/3
});

test("coverage: maps and enemies played, and how many have a mature card", () => {
  const games = [{ id: 1, map_id: 10 }, { id: 2, map_id: 10 }, { id: 3, map_id: 11 }];
  const vs = new Map([[1, [5]], [3, [5, 6]]]);
  const card = (kind, target, mature) => ({ kind, map_id: kind === "map" ? target : null, vs_hero_id: kind === "matchup" ? target : null, state: { mature } });
  assert.deepEqual(coverage(games, vs, [card("map", 10, true), card("map", 11, false), card("matchup", 6, true), card("map", 99, true)]), { covered: 2, played: 4 });
});

test("gap: a line only when habits and results clearly disagree", () => {
  assert.equal(gap({ delta: 0.03, lo: -0.08 }, 0.75), "habits ahead of results");
  assert.equal(gap({ delta: 0.08, lo: -0.02 }, 0.75), null);
  assert.equal(gap({ delta: 0.12, lo: 0.02 }, 0.2), "results ahead of habits");
  assert.equal(gap({ delta: 0.12, lo: -0.01 }, 0.2), null);
  assert.equal(gap({ raw: 0.75 }, 0.9), null);
  assert.equal(gap(null, 0.9), null);
  assert.equal(gap({ delta: 0, lo: -0.1 }, null), null);
});

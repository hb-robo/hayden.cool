import assert from "node:assert/strict";
import { test } from "node:test";
import { scheduleItem, spanOf } from "../../src/ow/schedule.js";

const g = (played_on, correct, total) => ({ played_on, correct, total });
const item = (goal_pct) => ({ goal_pct });
const events = (state) => state.history.map((h) => `${h.date} ${h.event}${h.interval ? ` ${h.interval}d` : ""}`);

// The wave item's games, from the sheet. Goal 80%.
const WAVE = [
  g("2026-11-10", 3, 5),
  g("2026-11-15", 18, 26), g("2026-11-15", 10, 17), g("2026-11-15", 6, 10), g("2026-11-15", 17, 27),
  g("2026-11-15", 8, 12), g("2026-11-15", 11, 19), g("2026-11-15", 26, 34),
  g("2026-11-19", 13, 19),
  g("2026-11-20", 25, 28), g("2026-11-20", 24, 31), g("2026-11-20", 16, 17),
];

// Five games at 90% split across two play days: the minimal learnable window.
const learnedOn = (d1, d2, goal = 80) => [
  g(d1, 9, 10), g(d1, 9, 10), g(d1, 9, 10),
  g(d2, 9, 10), g(d2, 9, 10),
];

test("wave item from the sheet is still learning: 11/19-11/20 is only 4 games", () => {
  const s = scheduleItem(item(80), WAVE, "2026-11-28");
  assert.equal(s.status, "learning");
  assert.deepEqual(s.history, []);
});

test("the same wave games plus one more on 11/20 would be learned (82% over 5 games)", () => {
  const s = scheduleItem(item(80), [...WAVE, g("2026-11-20", 8, 10)], "2026-11-21");
  assert.deepEqual(events(s), ["2026-11-20 learned 7d"]);
  assert.equal(s.status, "scheduled");
  assert.equal(s.due, "2026-11-27");
});

test("learning needs two separate play days: 10 good games on one day never pass", () => {
  const oneDay = Array.from({ length: 10 }, () => g("2026-11-28", 10, 10));
  assert.equal(scheduleItem(item(80), oneDay, "2026-11-28").status, "learning");
});

test("learning needs 5 games across the two days", () => {
  const four = [g("2026-11-01", 10, 10), g("2026-11-01", 10, 10), g("2026-11-02", 10, 10), g("2026-11-02", 10, 10)];
  assert.equal(scheduleItem(item(80), four, "2026-11-03").status, "learning");
  const five = [...four, g("2026-11-02", 10, 10)];
  assert.equal(scheduleItem(item(80), five, "2026-11-03").status, "scheduled");
});

test("a 4 + 1 split counts: each day just needs one game", () => {
  const s = scheduleItem(item(80), [
    g("2026-11-01", 9, 10), g("2026-11-01", 9, 10), g("2026-11-01", 9, 10), g("2026-11-01", 9, 10),
    g("2026-11-02", 9, 10),
  ], "2026-11-02");
  assert.deepEqual(events(s), ["2026-11-02 learned 7d"]);
});

test("0/0 games are no evidence: they don't count toward the 5 games or the days", () => {
  const s = scheduleItem(item(80), [
    g("2026-11-01", 9, 10), g("2026-11-01", 9, 10), g("2026-11-01", 0, 0),
    g("2026-11-02", 9, 10), g("2026-11-02", 9, 10), g("2026-11-02", 0, 0),
    g("2026-11-03", 0, 0),
  ], "2026-11-04");
  assert.equal(s.status, "learning");
});

test("goal compared exactly: 80.0% passes an 80% goal, 79.6% doesn't", () => {
  const exact = [g("2026-11-01", 8, 10), g("2026-11-01", 8, 10), g("2026-11-01", 8, 10), g("2026-11-02", 8, 10), g("2026-11-02", 8, 10)];
  assert.equal(scheduleItem(item(80), exact, "2026-11-02").status, "scheduled");
  // 199/250 = 79.6%, which rounds to 80% but isn't.
  const under = [g("2026-11-01", 40, 50), g("2026-11-01", 40, 50), g("2026-11-01", 40, 50), g("2026-11-02", 40, 50), g("2026-11-02", 39, 50)];
  assert.equal(scheduleItem(item(80), under, "2026-11-02").status, "learning");
});

test("the window slides: a bad first day doesn't block days 2 + 3", () => {
  const s = scheduleItem(item(80), [
    g("2026-11-01", 1, 10), g("2026-11-01", 1, 10), g("2026-11-01", 1, 10),
    g("2026-11-02", 9, 10), g("2026-11-02", 9, 10), g("2026-11-02", 9, 10),
    g("2026-11-03", 9, 10), g("2026-11-03", 9, 10),
  ], "2026-11-03");
  assert.deepEqual(events(s), ["2026-11-03 learned 7d"]);
});

test("games before the due date don't move the schedule", () => {
  const s = scheduleItem(item(80), [
    ...learnedOn("2026-11-01", "2026-11-02"),
    g("2026-11-05", 0, 10), // early and terrible: ignored
  ], "2026-11-06");
  assert.equal(s.status, "scheduled");
  assert.equal(s.due, "2026-11-09");
});

test("reviews are graded: easy x3.5, good x2.5, hard x1.2, lapse", () => {
  const review = (correct) =>
    scheduleItem(item(80), [...learnedOn("2026-11-01", "2026-11-02"), g("2026-11-09", correct, 100)], "2026-11-09");

  assert.deepEqual(events(review(95)).at(-1), "2026-11-09 easy 25d"); // 7 x 3.5 = 24.5
  assert.deepEqual(events(review(80)).at(-1), "2026-11-09 good 18d"); // 7 x 2.5 = 17.5
  assert.deepEqual(events(review(79)).at(-1), "2026-11-09 hard 8d"); //  7 x 1.2 = 8.4
  assert.deepEqual(events(review(70)).at(-1), "2026-11-09 hard 8d"); //  10 under: still hard
  assert.deepEqual(events(review(69)).at(-1), "2026-11-09 lapse");
  assert.equal(review(69).status, "learning");
});

test("only the first game on the due day is the review", () => {
  const s = scheduleItem(item(80), [
    ...learnedOn("2026-11-01", "2026-11-02"),
    g("2026-11-09", 8, 10),
    g("2026-11-09", 0, 10), // after the review: ignored
  ], "2026-11-09");
  assert.deepEqual(events(s).at(-1), "2026-11-09 good 18d");
});

test("a 0/0 game isn't a review: the next counted game is", () => {
  const s = scheduleItem(item(80), [
    ...learnedOn("2026-11-01", "2026-11-02"),
    g("2026-11-09", 0, 0),
    g("2026-11-12", 9, 10),
  ], "2026-11-12");
  assert.deepEqual(events(s).at(-1), "2026-11-12 good 21d"); // 3 days late: (7 + 3/2) × 2.5 = 21.25
});

test("after a lapse, learning starts over and the failed day is its first day", () => {
  const s = scheduleItem(item(80), [
    ...learnedOn("2026-11-01", "2026-11-02"),
    g("2026-11-09", 5, 10), g("2026-11-09", 9, 10), g("2026-11-09", 9, 10), // lapse; whole day counts as learning
    g("2026-11-10", 10, 10), g("2026-11-10", 10, 10),                      // 43/50 = 86% over 5 games
  ], "2026-11-10");
  assert.deepEqual(events(s), ["2026-11-02 learned 7d", "2026-11-09 lapse", "2026-11-10 learned 7d"]);
  assert.equal(s.due, "2026-11-17");
});

test("intervals grow 7, 18, 45, 113 on good reviews; mature from 21 days", () => {
  const s = scheduleItem(item(80), [
    ...learnedOn("2026-01-01", "2026-01-02"),
    g("2026-01-09", 8, 10), // good -> 18
    g("2026-01-27", 8, 10), // good -> 45
    g("2026-03-13", 8, 10), // good -> 113
  ], "2026-03-14");
  assert.deepEqual(events(s), ["2026-01-02 learned 7d", "2026-01-09 good 18d", "2026-01-27 good 45d", "2026-03-13 good 113d"]);
  assert.equal(s.mature, true);
  assert.equal(scheduleItem(item(80), learnedOn("2026-01-01", "2026-01-02"), "2026-01-03").mature, false);
});

test("status at a date: scheduled before due, due on and after, with days overdue", () => {
  const games = learnedOn("2026-11-01", "2026-11-02"); // due 11-09
  assert.equal(scheduleItem(item(80), games, "2026-11-08").status, "scheduled");
  assert.deepEqual(
    (({ status, overdue }) => ({ status, overdue }))(scheduleItem(item(80), games, "2026-11-09")),
    { status: "due", overdue: 0 },
  );
  assert.equal(scheduleItem(item(80), games, "2026-11-20").overdue, 11);
});

test("no games: learning, empty history", () => {
  assert.deepEqual(scheduleItem(item(75), [], "2026-11-28"), {
    status: "learning", mature: false, interval: null, due: null, overdue: 0, history: [],
  });
});

test("a late review is credited by grade: easy all the days late, good half, hard none", () => {
  // Learned 11/02, due 11/09; reviewed 11/30, 21 days late.
  const late = (correct) => scheduleItem(item(80), [...learnedOn("2026-11-01", "2026-11-02"), g("2026-11-30", correct, 10)], "2026-11-30");
  assert.equal(events(late(10)).at(-1), "2026-11-30 easy 98d"); // (7 + 21) × 3.5
  assert.equal(events(late(8)).at(-1), "2026-11-30 good 44d");  // (7 + 10.5) × 2.5 = 43.75
  assert.equal(events(late(7)).at(-1), "2026-11-30 hard 8d");   // 7 × 1.2 = 8.4
  assert.equal(late(8).history.at(-1).late, 21);

  const onTime = scheduleItem(item(80), [...learnedOn("2026-11-01", "2026-11-02"), g("2026-11-09", 8, 10)], "2026-11-09");
  assert.equal(events(onTime).at(-1), "2026-11-09 good 18d");
  assert.equal(onTime.history.at(-1).late, 0);
});

test("failing a late review still lapses to learning", () => {
  const s = scheduleItem(item(80), [...learnedOn("2026-11-01", "2026-11-02"), g("2026-11-30", 5, 10)], "2026-11-30");
  assert.equal(s.status, "learning");
  assert.deepEqual(events(s).at(-1), "2026-11-30 lapse");
  assert.equal(s.history.at(-1).late, 21);
});

// ---------- learning over a span of games ----------

const day = (n) => `2026-10-${String(n).padStart(2, "0")}`;
const games = (date, n, correct = 9, total = 10) => Array.from({ length: n }, () => g(date, correct, total));
const learnedVia = (gs, goal = 80) => scheduleItem(item(goal), gs, "2026-12-01").history.find((h) => h.event === "learned");

test("one game a day: learned on the 10th game, over 10 games", () => {
  const gs = Array.from({ length: 10 }, (_, i) => g(day(1 + 3 * i), 9, 10)); // every third day
  const learned = learnedVia(gs);
  assert.equal(learned.date, day(28));
  assert.equal(learned.via, "10 games");
  assert.equal(learned.games, 10);
  assert.equal(learnedVia(gs.slice(0, 9)), undefined);
});

test("a span is the last 10 games, with no more than 7 from one day", () => {
  const ids = (gs) => spanOf(gs)?.map((x) => x.played_on).join(" ") ?? null;
  assert.equal(ids([...games(day(1), 7), ...games(day(2), 3)]), `${Array(7).fill(day(1)).join(" ")} ${Array(3).fill(day(2)).join(" ")}`);
  assert.equal(ids([...games(day(1), 8), ...games(day(2), 2)]), null);
  assert.equal(ids(games(day(1), 10)), null);
  assert.equal(ids([...games(day(1), 9)]), null); // not 10 yet
  // A later game pushes the oldest out: 8 + 1 + 1 + 1 → the last 10 are 7 + 1 + 1 + 1.
  assert.equal(spanOf([...games(day(1), 8), g(day(2), 9, 10), g(day(3), 9, 10), g(day(4), 9, 10)]).length, 10);
});

// Note: a binge followed by any other day usually passes the 2-day rule
// first (it needs only one game on each day), so the span's cap rarely
// decides on its own.
test("a binge then one more day passes the 2-day rule before the span", () => {
  assert.deepEqual([learnedVia([...games(day(1), 7), g(day(2), 9, 10)]).via], ["2 days"]);
});

test("the span pools attempts and must reach the goal", () => {
  const low = Array.from({ length: 10 }, (_, i) => g(day(1 + i), 7, 10)); // 70% vs 80%
  assert.equal(learnedVia(low), undefined);
  // Two more strong games: the last 10 are now 8 × 7/10 + 2 × 10/10 = 76/100.
  assert.equal(learnedVia([...low, g(day(11), 10, 10), g(day(12), 10, 10)]), undefined);
  // Four: 6 × 7 + 4 × 10 = 82/100.
  const up = learnedVia([...low, ...[11, 12, 13, 14].map((d) => g(day(d), 10, 10))]);
  assert.deepEqual([up.date, up.pct, up.via], [day(14), 82, "10 games"]);
});

test("two days still comes first when both pass", () => {
  const both = [...games(day(1), 5), ...games(day(2), 5)];
  assert.equal(learnedVia(both).via, "2 days");
});

test("after a lapse, the span only counts games from the failed review on", () => {
  // Learned on 10/02 (2 days), due 10/09; lapses on 10/09 at 1/10.
  const gs = [...learnedOn("2026-10-01", "2026-10-02"), g(day(9), 1, 10),
    ...Array.from({ length: 9 }, (_, i) => g(day(10 + i), 10, 10))];
  const relearned = scheduleItem(item(80), gs, "2026-12-01").history.filter((h) => h.event === "learned")[1];
  // 1/10 + 9 × 10/10 = 91/100 over the 10 games since the lapse.
  assert.deepEqual([relearned.date, relearned.via, relearned.pct], [day(18), "10 games", 91]);
});

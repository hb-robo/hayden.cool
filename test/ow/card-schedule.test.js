import assert from "node:assert/strict";
import { test } from "node:test";
import { scheduleCard } from "../../src/ow/schedule.js";

const r = (played_on, grade) => ({ played_on, grade });
const events = (s) => s.history.map((h) => `${h.date} ${h.event}${h.interval ? ` ${h.interval}d` : ""}`);

// Applied on two separate days: the minimal way to learn a card.
const learned = (d1, d2) => [r(d1, "applied"), r(d2, "applied")];

test("a new card with no grades is learning", () => {
  assert.deepEqual(scheduleCard([], "2026-11-30"), {
    status: "learning", mature: false, interval: null, due: null, overdue: 0, history: [],
  });
});

test("applied on two separate days: learned, first review 7 days later", () => {
  const s = scheduleCard(learned("2026-11-01", "2026-11-03"), "2026-11-03");
  assert.deepEqual(events(s), ["2026-11-03 learned 7d"]);
  assert.equal(s.status, "scheduled");
  assert.equal(s.due, "2026-11-10");
});

test("applied twice on one day isn't two sessions", () => {
  const s = scheduleCard([r("2026-11-01", "applied"), r("2026-11-01", "applied")], "2026-11-02");
  assert.equal(s.status, "learning");
});

test("a day with any miss, partly or again doesn't count toward learning", () => {
  for (const bad of ["missed", "partly", "again"]) {
    const s = scheduleCard([r("2026-11-01", "applied"), r("2026-11-02", "applied"), r("2026-11-02", bad)], "2026-11-03");
    assert.equal(s.status, "learning", bad);
  }
});

test("learning needs the two most recent days: a miss in between resets it", () => {
  const s = scheduleCard([
    r("2026-11-01", "applied"), r("2026-11-02", "missed"), r("2026-11-03", "applied"),
  ], "2026-11-04");
  assert.equal(s.status, "learning");
  const later = scheduleCard([
    r("2026-11-01", "applied"), r("2026-11-02", "missed"), r("2026-11-03", "applied"), r("2026-11-05", "applied"),
  ], "2026-11-05");
  assert.deepEqual(events(later), ["2026-11-05 learned 7d"]);
});

test("didn't come up (na) is no evidence: it neither helps nor breaks learning", () => {
  const s = scheduleCard([r("2026-11-01", "applied"), r("2026-11-02", "na"), r("2026-11-03", "applied")], "2026-11-03");
  assert.deepEqual(events(s), ["2026-11-03 learned 7d"]);
  assert.equal(scheduleCard([r("2026-11-01", "na"), r("2026-11-02", "na")], "2026-11-03").status, "learning");
});

test("grades before the due date don't move the schedule", () => {
  const s = scheduleCard([...learned("2026-11-01", "2026-11-02"), r("2026-11-05", "missed")], "2026-11-06");
  assert.equal(s.status, "scheduled");
  assert.equal(s.due, "2026-11-09");
});

test("reviews: applied is good (x2.5), partly is hard (x1.2), missed and again are lapses", () => {
  const review = (grade) => scheduleCard([...learned("2026-11-01", "2026-11-02"), r("2026-11-09", grade)], "2026-11-09");
  assert.equal(events(review("applied")).at(-1), "2026-11-09 good 18d");
  assert.equal(events(review("partly")).at(-1), "2026-11-09 hard 8d");
  assert.equal(events(review("missed")).at(-1), "2026-11-09 lapse");
  assert.equal(events(review("again")).at(-1), "2026-11-09 lapse");
  assert.equal(review("again").status, "learning");
});

test("the history says which grade drove each review", () => {
  const s = scheduleCard([...learned("2026-11-01", "2026-11-02"), r("2026-11-09", "partly")], "2026-11-09");
  assert.equal(s.history.at(-1).as, "partly");
});

test("a na on the due day isn't the review: the next real grade is", () => {
  const s = scheduleCard([...learned("2026-11-01", "2026-11-02"), r("2026-11-09", "na"), r("2026-11-11", "applied")], "2026-11-11");
  assert.equal(events(s).at(-1), "2026-11-11 good 20d"); // 2 days late: (7 + 2/2) × 2.5
});

test("after a lapse, the card relearns from that day: applied the next day isn't enough", () => {
  const s = scheduleCard([
    ...learned("2026-11-01", "2026-11-02"),
    r("2026-11-09", "missed"),   // lapse; that day fails learning too
    r("2026-11-10", "applied"),  // only one good day since
  ], "2026-11-10");
  assert.equal(s.status, "learning");
  const relearned = scheduleCard([
    ...learned("2026-11-01", "2026-11-02"), r("2026-11-09", "missed"), r("2026-11-10", "applied"), r("2026-11-12", "applied"),
  ], "2026-11-12");
  assert.deepEqual(events(relearned), ["2026-11-02 learned 7d", "2026-11-09 lapse", "2026-11-12 learned 7d"]);
});

test("same intervals and maturity as items: 7, 18, 45 on applied reviews", () => {
  const s = scheduleCard([
    ...learned("2026-01-01", "2026-01-02"),
    r("2026-01-09", "applied"),
    r("2026-01-27", "applied"),
  ], "2026-01-28");
  assert.deepEqual(events(s), ["2026-01-02 learned 7d", "2026-01-09 good 18d", "2026-01-27 good 45d"]);
  assert.equal(s.mature, true);
});

test("due and overdue, as for items", () => {
  const reviews = learned("2026-11-01", "2026-11-02"); // due 11-09
  assert.equal(scheduleCard(reviews, "2026-11-08").status, "scheduled");
  assert.equal(scheduleCard(reviews, "2026-11-09").status, "due");
  assert.equal(scheduleCard(reviews, "2026-11-12").overdue, 3);
});

test("again lapses a card even before it's due; other early grades still don't count", () => {
  const early = (grade) => scheduleCard([...learned("2026-11-01", "2026-11-02"), r("2026-11-05", grade)], "2026-11-05");
  assert.deepEqual(events(early("again")), ["2026-11-02 learned 7d", "2026-11-05 lapse"]);
  assert.equal(early("again").status, "learning");
  for (const grade of ["missed", "partly", "applied"]) {
    assert.equal(early(grade).status, "scheduled", grade);
    assert.equal(early(grade).due, "2026-11-09", grade);
  }
});

test("an early again after an applied that day still lapses", () => {
  const s = scheduleCard([...learned("2026-11-01", "2026-11-02"), r("2026-11-05", "applied"), r("2026-11-05", "again")], "2026-11-05");
  assert.equal(events(s).at(-1), "2026-11-05 lapse");
});

test("late cards are credited like items: applied gets half the days late, partly none", () => {
  // Learned 11/02, due 11/09; graded 11/30, 21 days late.
  const late = (grade) => scheduleCard([...learned("2026-11-01", "2026-11-02"), r("2026-11-30", grade)], "2026-11-30");
  assert.equal(events(late("applied")).at(-1), "2026-11-30 good 44d"); // (7 + 10.5) × 2.5
  assert.equal(events(late("partly")).at(-1), "2026-11-30 hard 8d");   // 7 × 1.2
  // An early "again" isn't late at all.
  const early = scheduleCard([...learned("2026-11-01", "2026-11-02"), r("2026-11-05", "again")], "2026-11-05");
  assert.equal(early.history.at(-1).late, 0);
});

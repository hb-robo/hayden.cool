import assert from "node:assert/strict";
import { test } from "node:test";
import { habitVsWins } from "../../src/ow/winlink.js";

// A game at `pct`% (out of 100 attempts) with a result.
const g = (pct, result) => ({ correct: pct, total: 100, result });

test("a 79% win against an 80% goal lands within 5 of the goal, with an 81%", () => {
  const s = habitVsWins(80, [g(79, "W"), g(81, "W"), g(50, "L")]);
  const band = (label) => s.bands.find((b) => b.label === label);
  assert.deepEqual(band("within 5"), { label: "within 5", games: 2, wins: 2, losses: 0 });
  assert.deepEqual(band("15+ under"), { label: "15+ under", games: 1, wins: 0, losses: 1 });
});

test("band edges: -15, -5, +5 and +15 points from the goal", () => {
  const s = habitVsWins(80, [g(65, "W"), g(66, "W"), g(75, "W"), g(74, "W"), g(85, "W"), g(86, "W"), g(95, "W"), g(94, "W")]);
  assert.deepEqual(s.bands.map((b) => b.games), [1, 2, 2, 2, 1]);
  // 65 → 15+ under; 66, 74 → 5–15 under; 75, 85 → within 5; 86, 94 → 5–15 over; 95 → 15+ over
});

test("draws, games without a result and 0/0 games are left out but counted", () => {
  const s = habitVsWins(80, [g(90, "W"), g(60, "L"), g(70, "D"), g(85, null), { correct: 0, total: 0, result: "W" }]);
  assert.equal(s.games, 2);
  assert.equal(s.draws, 1);
  assert.equal(s.noResult, 1);
});

test("no correlation or fit below 15 games, or with fewer than 3 wins or losses", () => {
  const fourteen = Array.from({ length: 14 }, (_, i) => g(60 + i * 2, i % 2 ? "W" : "L"));
  assert.equal(habitVsWins(80, fourteen).enough, false);
  assert.equal(habitVsWins(80, fourteen).correlation, null);

  const twoLosses = [...Array.from({ length: 13 }, () => g(90, "W")), g(50, "L"), g(55, "L")];
  assert.equal(habitVsWins(80, twoLosses).enough, false);

  const ok = [...fourteen, g(95, "W")];
  assert.equal(habitVsWins(80, ok).enough, true);
});

test("strong link: wins mostly above ~75%; correlation clearly positive, 50% point near 75", () => {
  const games = [];
  for (let pct = 50; pct <= 100; pct += 2) games.push(g(pct, pct >= 75 ? "W" : "L"));
  // a little noise: one loss above, one win below
  games.push(g(90, "L"), g(60, "W"));
  const s = habitVsWins(80, games);

  assert.equal(s.enough, true);
  assert.ok(s.correlation.r > 0.6, `r=${s.correlation.r}`);
  assert.ok(s.correlation.low > 0, "95% range should exclude zero");
  assert.ok(Math.abs(s.fit.crossing - 75) < 4, `crossing=${s.fit.crossing}`);
  assert.ok(s.fit.atGoal > 0.5, `win chance at goal=${s.fit.atGoal}`);
});

test("no link: every % has one win and one loss; correlation 0 and the range spans zero", () => {
  const games = [];
  for (let pct = 50; pct <= 100; pct += 5) games.push(g(pct, "W"), g(pct, "L"));
  const s = habitVsWins(80, games);

  assert.equal(s.enough, true);
  assert.ok(Math.abs(s.correlation.r) < 1e-9, `r=${s.correlation.r}`);
  // r = 0 over 22 games: the 95% range is ±tanh(1.96 / sqrt(19)) = ±0.4216.
  assert.ok(Math.abs(s.correlation.low + 0.4216) < 1e-4, `low=${s.correlation.low}`);
  assert.ok(Math.abs(s.correlation.high - 0.4216) < 1e-4, `high=${s.correlation.high}`);
  assert.ok(Math.abs(s.fit.atGoal - 0.5) < 1e-6, `atGoal=${s.fit.atGoal}`);
});

test("reversed link: higher % goes with losing; negative r and no 50% crossing", () => {
  const games = [];
  for (let pct = 50; pct <= 100; pct += 2) games.push(g(pct, pct >= 75 ? "L" : "W"));
  const s = habitVsWins(80, games);

  assert.ok(s.correlation.high < 0);
  assert.equal(s.fit.crossing, null);
});

test("perfect separation stays finite: the 50% point lands between the groups", () => {
  const games = [
    ...Array.from({ length: 8 }, (_, i) => g(82 + i * 2, "W")),
    ...Array.from({ length: 8 }, (_, i) => g(50 + i * 3, "L")),
  ];
  const s = habitVsWins(80, games);
  // Unpenalized, the slope runs away (~10 per point); the ridge holds it near 1.2.
  assert.ok(s.fit.slope > 0 && s.fit.slope < 3, `slope=${s.fit.slope}`);
  assert.ok(s.fit.crossing > 71 && s.fit.crossing < 82, `crossing=${s.fit.crossing}`);
});

test("goal miscalibrated: wins flip at 65% while the goal is 80%", () => {
  const games = [];
  for (let pct = 40; pct <= 100; pct += 2) games.push(g(pct, pct >= 65 ? "W" : "L"));
  games.push(g(70, "L"), g(60, "W"));
  const s = habitVsWins(80, games);
  assert.ok(Math.abs(s.fit.crossing - 65) < 4, `crossing=${s.fit.crossing}`);
  assert.ok(s.fit.atGoal > 0.8, `win chance at the 80% goal=${s.fit.atGoal}`);
});

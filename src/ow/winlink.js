// Does an item's per-game % go with winning? Read-only analysis over games
// that have the item as focus, counted attempts, and a W or L. Draws and
// games without a result are left out (and counted, so the page can say so).
//
// Not pass/fail: each game is placed by how far its % lands from the goal,
// so 79% against an 80% goal sits with 81%, not with 50%.

// Below these, the correlation and fit are mostly noise, so they're withheld.
export const MIN_GAMES = 15;
export const MIN_EACH = 3; // wins and losses

// Bands by points from the goal. `test` gets (pct - goal).
export const BANDS = [
  { label: "15+ under", test: (d) => d <= -15 },
  { label: "5–15 under", test: (d) => d > -15 && d < -5 },
  { label: "within 5", test: (d) => d >= -5 && d <= 5 },
  { label: "5–15 over", test: (d) => d > 5 && d < 15 },
  { label: "15+ over", test: (d) => d >= 15 },
];

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

function pearson(xs, ys) {
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

// 95% range for r via the Fisher z-transform.
function fisherRange(r, n) {
  const z = Math.atanh(Math.max(-0.999999, Math.min(0.999999, r)));
  const se = 1 / Math.sqrt(n - 3);
  return [Math.tanh(z - 1.96 * se), Math.tanh(z + 1.96 * se)];
}

const sigmoid = (t) => 1 / (1 + Math.exp(-t));

// Logistic regression of win on x (points from goal), fit by Newton's
// method. A small ridge penalty on the slope keeps it finite when wins and
// losses separate perfectly, which small samples often do.
function logistic(xs, ys, ridge = 0.01) {
  let b0 = 0, b1 = 0;
  for (let iter = 0; iter < 100; iter++) {
    let g0 = 0, g1 = -ridge * b1, h00 = 0, h01 = 0, h11 = ridge;
    for (let i = 0; i < xs.length; i++) {
      const p = sigmoid(b0 + b1 * xs[i]);
      const w = p * (1 - p);
      g0 += ys[i] - p;
      g1 += (ys[i] - p) * xs[i];
      h00 += w;
      h01 += w * xs[i];
      h11 += w * xs[i] * xs[i];
    }
    const det = h00 * h11 - h01 * h01;
    if (!det) break;
    const d0 = (h11 * g0 - h01 * g1) / det;
    const d1 = (h00 * g1 - h01 * g0) / det;
    b0 += d0;
    b1 += d1;
    if (Math.abs(d0) < 1e-9 && Math.abs(d1) < 1e-9) break;
  }
  return { b0, b1 };
}

// `goal` is the item's goal %. `games` are { correct, total, result }.
export function habitVsWins(goal, games) {
  const counted = games.filter((g) => g.total > 0);
  const usable = counted.filter((g) => g.result === "W" || g.result === "L");
  const draws = counted.filter((g) => g.result === "D").length;
  const noResult = counted.filter((g) => !g.result).length;

  const xs = usable.map((g) => (100 * g.correct) / g.total - goal);
  const ys = usable.map((g) => (g.result === "W" ? 1 : 0));
  const wins = ys.filter(Boolean).length;
  const losses = ys.length - wins;

  const bands = BANDS.map((b) => {
    const inBand = xs.map((x, i) => (b.test(x) ? ys[i] : null)).filter((y) => y !== null);
    const w = inBand.filter(Boolean).length;
    return { label: b.label, games: inBand.length, wins: w, losses: inBand.length - w };
  });

  const enough = usable.length >= MIN_GAMES && wins >= MIN_EACH && losses >= MIN_EACH;
  let correlation = null;
  let fit = null;

  if (enough) {
    const r = pearson(xs, ys);
    if (r !== null) {
      const [low, high] = fisherRange(r, usable.length);
      correlation = { r, low, high };
    }

    const { b0, b1 } = logistic(xs, ys);
    fit = {
      atGoal: sigmoid(b0),
      // Where the fitted win chance is 50%: only meaningful if it rises with %.
      crossing: b1 > 1e-6 ? Math.max(0, Math.min(100, goal - b0 / b1)) : null,
      slope: b1,
    };
  }

  return { games: usable.length, wins, losses, draws, noResult, bands, enough, correlation, fit };
}

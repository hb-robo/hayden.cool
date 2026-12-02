// Spaced-repetition schedules for practice items and cards, computed from
// what's been logged. Nothing here is stored: replaying the same history
// always gives the same state, so editing or deleting a game corrects it.
//
// Both follow one lifecycle (replay below):
//   learning → learned → scheduled (first review FIRST_INTERVAL days later)
//   → due → review graded → next interval, or a lapse back to learning.
// Observations before the due date don't move the schedule. They differ
// only in when learning is done and how a review is graded:
//
// Items: learned either way, on pooled attempts at or above the goal:
//   - two days: the last two play days with the item, each with at least
//     MIN_GAMES_PER_DAY counted games and LEARN_MIN_GAMES between them; or
//   - a span: the last SPAN_GAMES counted games, with no more than
//     SPAN_MAX_PER_DAY of them from one day, for heroes played a game or
//     two at a time. Spread out is fine; one binge isn't.
// A review is the first counted game on or after the due date, graded by
// its % against the goal.
//
// Cards: learned when applied on two separate play days in a row (every
// grade those days "applied"). A review is the first grade on or after the
// due date: applied = good, partly = hard, missed or again = lapse. "Again"
// (the lesson came up as new again) lapses a card even before it's due.
// "Didn't come up" (na) is no evidence and is skipped everywhere.

import { addDays, daysBetween } from "./dates.js";

export const LEARN_MIN_GAMES = 5;
export const MIN_GAMES_PER_DAY = 1;
export const SPAN_GAMES = 10;
export const SPAN_MAX_PER_DAY = 7;
export const FIRST_INTERVAL = 7;
export const MATURE_INTERVAL = 21;

// Item review grades by how far the game's % lands from the goal, in points.
// `min` is the lowest (pct - goal) that earns the grade; checked in order.
// `credit` is the share of days past due that counts toward the next
// interval, as in Anki: holding up after a longer gap is better evidence.
export const GRADES = [
  { grade: "easy", min: 15, factor: 3.5, credit: 1 },
  { grade: "good", min: 0, factor: 2.5, credit: 0.5 },
  { grade: "hard", min: -10, factor: 1.2, credit: 0 },
];

// Card review grades. Anything not listed (missed, again) is a lapse.
export const CARD_GRADES = {
  applied: { grade: "good", factor: 2.5, credit: 0.5 },
  partly: { grade: "hard", factor: 1.2, credit: 0 },
};


// Next interval after a passed review, `late` days after it was due. With
// a first interval of 7 and the smallest factor 1.2, every passed review
// lengthens the interval.
export const grow = (interval, factor, late = 0, credit = 0) => Math.round((interval + credit * late) * factor);

// Group observations by play day, keeping their order.
function byDay(observations) {
  const days = [];
  for (const o of observations) {
    if (days.at(-1)?.date !== o.played_on) days.push({ date: o.played_on, obs: [] });
    days.at(-1).obs.push(o);
  }
  return days;
}

// The shared lifecycle. `learned(days)` gets the play days since learning
// began and returns details for the history when they complete learning,
// else null. `review(obs)` grades a review observation: { grade, factor }
// to pass, or { grade: "lapse" }; extra fields go into the history.
// `lapsesEarly(obs)`, if given, marks observations that lapse the schedule
// even before the due date.
function replay(days, today, { learned, review, lapsesEarly = () => false }) {
  const history = [];
  let phase = "learning";
  let learningDays = [];
  let interval = null;
  let due = null;

  const learn = (day) => {
    learningDays.push(day);
    const done = learned(learningDays);
    if (!done) return;

    phase = "scheduled";
    interval = FIRST_INTERVAL;
    due = addDays(day.date, interval);
    learningDays = [];
    history.push({ date: day.date, event: "learned", ...done, interval, due });
  };

  for (const day of days) {
    if (phase === "learning") {
      learn(day);
      continue;
    }

    // Scheduled: wait for the due date. The day's first observation is the
    // review; later ones fall before the new due date, so they're ignored.
    // An early observation that lapses (a card's "again") is the review.
    const early = day.date < due ? day.obs.find(lapsesEarly) : null;
    if (day.date < due && !early) continue;

    const { grade, factor, credit, ...details } = review(early ?? day.obs[0]);
    const late = Math.max(daysBetween(due, day.date), 0);

    if (grade !== "lapse") {
      interval = grow(interval, factor, late, credit);
      due = addDays(day.date, interval);
      history.push({ date: day.date, event: grade, ...details, late, interval, due });
    } else {
      history.push({ date: day.date, event: "lapse", ...details, late });
      phase = "learning";
      interval = null;
      due = null;
      // The failed review is real practice: the whole day starts learning again.
      learningDays = [];
      learn(day);
    }
  }

  if (phase === "learning") {
    return { status: "learning", mature: false, interval: null, due: null, overdue: 0, history };
  }

  return {
    status: today >= due ? "due" : "scheduled",
    mature: interval >= MATURE_INTERVAL,
    interval,
    due,
    overdue: Math.max(daysBetween(due, today), 0),
    history,
  };
}

// ---------- items ----------

const pct = (correct, total) => Math.round((100 * correct) / total);

// correct/total >= threshold%, compared in integers so rounding can't pass
// a game that's just under.
const atLeast = (correct, total, threshold) => correct * 100 >= threshold * total;

// The last SPAN_GAMES games, if there are that many and no more than
// SPAN_MAX_PER_DAY of them are from one day; else null.
export function spanOf(games) {
  const span = games.slice(-SPAN_GAMES);
  if (span.length < SPAN_GAMES) return null;
  const perDay = new Map();
  for (const g of span) perDay.set(g.played_on, (perDay.get(g.played_on) ?? 0) + 1);
  return Math.max(...perDay.values()) > SPAN_MAX_PER_DAY ? null : span;
}

// `item` needs goal_pct. `games` are the item's games with counts:
// { played_on, correct, total }, in the order they were played.
export function scheduleItem(item, games, today) {
  const goal = item.goal_pct;

  return replay(byDay(games.filter((g) => g.total > 0)), today, {
    learned(days) {
      const pooled = (games) => {
        const correct = games.reduce((n, g) => n + g.correct, 0);
        const total = games.reduce((n, g) => n + g.total, 0);
        return atLeast(correct, total, goal) ? { pct: pct(correct, total), games: games.length } : null;
      };

      // Two days.
      const window = days.slice(-2);
      if (window.length === 2 && window.every((d) => d.obs.length >= MIN_GAMES_PER_DAY)) {
        const counted = window.flatMap((d) => d.obs);
        const done = counted.length >= LEARN_MIN_GAMES && pooled(counted);
        if (done) return { ...done, via: "2 days" };
      }

      // A span of games.
      const span = spanOf(days.flatMap((d) => d.obs));
      const done = span && pooled(span);
      return done && { ...done, via: `${SPAN_GAMES} games` };
    },

    review(game) {
      const g = GRADES.find((x) => atLeast(game.correct, game.total, goal + x.min));
      const p = pct(game.correct, game.total);
      return g ? { grade: g.grade, factor: g.factor, credit: g.credit, pct: p } : { grade: "lapse", pct: p };
    },
  });
}

// ---------- cards ----------

// `reviews` are a card's grades: { played_on, grade }, in the order played.
export function scheduleCard(reviews, today) {
  const applied = (day) => day.obs.every((r) => r.grade === "applied");

  return replay(byDay(reviews.filter((r) => r.grade !== "na")), today, {
    learned(days) {
      const window = days.slice(-2);
      return window.length === 2 && window.every(applied) ? { games: window.reduce((n, d) => n + d.obs.length, 0) } : null;
    },

    review(r) {
      const g = CARD_GRADES[r.grade];
      return g ? { grade: g.grade, factor: g.factor, credit: g.credit, as: r.grade } : { grade: "lapse", as: r.grade };
    },

    lapsesEarly: (r) => r.grade === "again",
  });
}

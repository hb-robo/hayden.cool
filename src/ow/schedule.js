// Spaced-repetition schedule for practice items, computed from the games
// logged so far. Nothing here is stored: replaying the same games always
// gives the same state, so editing or deleting a game corrects the schedule.
//
// Learning: an item is learned when two separate play days with the item,
// each with at least MIN_GAMES_PER_DAY counted games and LEARN_MIN_GAMES
// between them, reach the goal on their pooled attempts.
// Scheduled: the first review is FIRST_INTERVAL days later. Games on the item
// before the due date don't move the schedule.
// Review: the first counted game on or after the due date, graded against
// the goal. A lapse sends the item back to learning.

export const LEARN_MIN_GAMES = 5;
export const MIN_GAMES_PER_DAY = 1;
export const FIRST_INTERVAL = 7;
export const MATURE_INTERVAL = 21;

// Grades by how far the review game's % lands from the goal, in points.
// `min` is the lowest (pct - goal) that earns the grade; checked in order.
export const GRADES = [
  { grade: "easy", min: 15, factor: 3.5 },
  { grade: "good", min: 0, factor: 2.5 },
  { grade: "hard", min: -10, factor: 1.2 },
];

const DAY_MS = 864e5;
const addDays = (iso, days) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from, to) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

const pct = (correct, total) => Math.round((100 * correct) / total);

// correct/total >= threshold%, compared in integers so rounding can't pass
// a game that's just under.
const atLeast = (correct, total, threshold) => correct * 100 >= threshold * total;

function gradeReview(game, goal) {
  for (const g of GRADES) {
    if (atLeast(game.correct, game.total, goal + g.min)) return g;
  }
  return null; // lapse
}

// Next interval after a passed review. Always at least one day longer.
const grow = (interval, factor) => Math.max(Math.round(interval * factor), interval + 1);

// `item` needs goal_pct. `games` are the item's games with counts:
// { played_on, correct, total }, in the order they were played. `today` is
// an ISO date. Returns the current state and the events that led to it.
export function scheduleItem(item, games, today) {
  const goal = item.goal_pct;
  const counted = games.filter((g) => g.total > 0);
  const history = [];

  // Group counted games by play day, keeping their order.
  const days = [];
  for (const g of counted) {
    if (days.at(-1)?.date !== g.played_on) days.push({ date: g.played_on, games: [] });
    days.at(-1).games.push(g);
  }

  let phase = "learning";
  let learningDays = [];
  let interval = null;
  let due = null;

  const learnFrom = (day) => {
    learningDays.push(day);
    const window = learningDays.slice(-2);
    if (window.length < 2) return;
    if (window.some((d) => d.games.length < MIN_GAMES_PER_DAY)) return;

    const games = window.flatMap((d) => d.games);
    if (games.length < LEARN_MIN_GAMES) return;

    const correct = games.reduce((n, g) => n + g.correct, 0);
    const total = games.reduce((n, g) => n + g.total, 0);
    if (!atLeast(correct, total, goal)) return;

    phase = "scheduled";
    interval = FIRST_INTERVAL;
    due = addDays(day.date, interval);
    learningDays = [];
    history.push({ date: day.date, event: "learned", pct: pct(correct, total), games: games.length, interval, due });
  };

  for (const day of days) {
    if (phase === "learning") {
      learnFrom(day);
      continue;
    }

    // Scheduled: wait for the due date, then the first game is the review.
    if (day.date < due) continue;

    // Later games that day fall before the new due date, so they're ignored.
    const review = day.games[0];
    const grade = gradeReview(review, goal);

    if (grade) {
      interval = grow(interval, grade.factor);
      due = addDays(day.date, interval);
      history.push({ date: day.date, event: grade.grade, pct: pct(review.correct, review.total), interval, due });
    } else {
      history.push({ date: day.date, event: "lapse", pct: pct(review.correct, review.total) });
      phase = "learning";
      interval = null;
      due = null;
      // The failed review is real practice: the whole day starts learning again.
      learningDays = [];
      learnFrom(day);
    }
  }

  if (phase === "learning") {
    return { status: "learning", mature: false, interval: null, due: null, overdue: 0, history };
  }

  const overdue = Math.max(daysBetween(due, today), 0);
  return {
    status: today >= due ? "due" : "scheduled",
    mature: interval >= MATURE_INTERVAL,
    interval,
    due,
    overdue,
    history,
  };
}

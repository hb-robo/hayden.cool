import { isAuthenticated } from "../shared/auth.js";
import { escapeHtml, renderBody } from "../shared/html.js";
import { FLAG_LEGEND, QUEUES, andList, flag, focusLabel, missing, notFound, page, ratio } from "./view.js";
import { today } from "./match-form.js";
import { scheduleItem } from "./schedule.js";
import { MIN_EACH, MIN_GAMES, habitVsWins } from "./winlink.js";
import { loadSchedules, practiceOrder, stateLabel } from "./schedules.js";
import { newMatchForm } from "./write.js";
import { percentChart } from "./chart.js";
import { GRADE_WORDS, cardLabel } from "./cards.js";

const RECENT_DAYS = 14;

async function itemsWithSchedules(db) {
  const items = (await db.prepare(
    `SELECT p.id, p.title, p.short_name, p.hero_id, p.role, p.direction, p.goal_pct,
       h.name AS hero
     FROM practice_items p LEFT JOIN heroes h ON h.id = p.hero_id ORDER BY p.id`,
  ).all()).results;
  const schedules = await loadSchedules(db, items);
  return { items, schedules, practice: practiceOrder(items, schedules) };
}

const itemName = (i) => escapeHtml(i.short_name ?? i.title);

const MATCH_COLUMNS = `
  m.id, m.played_on, m.map_id, m.queue, m.stack_size, m.result, m.note,
  m.focus_item_id, m.focus_correct, m.focus_total, m.focus_note, m.has_lesson, m.is_complete,
  mp.name AS map, mp.mode_type, h.name AS hero, h.role,
  p.title AS focus_title, p.short_name AS focus_short, p.goal_pct AS focus_goal`;

const MATCH_FROM = `
  FROM matches_v m
  JOIN maps mp ON mp.id = m.map_id
  JOIN heroes h ON h.id = m.main_hero_id
  LEFT JOIN practice_items p ON p.id = m.focus_item_id`;

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const weekday = (iso) => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];

// Games grouped under a heading row per play day, in one table so the columns
// line up across days. No results here, by design: a game's result is only
// on its own page.
function dayGroups(matches) {
  const days = [];
  for (const m of matches) {
    if (days.at(-1)?.date !== m.played_on) days.push({ date: m.played_on, games: [] });
    days.at(-1).games.push(m);
  }

  if (!days.length) return "";

  return `${matches.some((m) => !m.is_complete) ? FLAG_LEGEND : ""}
    <div class="scroll"><table class="games">${days
      .map(
        (day) => `
      <tbody>
        <tr class="day"><th colspan="5">${day.date} ${weekday(day.date)} <span class="muted">· ${day.games.length} ${day.games.length === 1 ? "game" : "games"}</span></th></tr>${day.games
          .map(
            (m) => `
        <tr>
          <td><a href="/ow/matches/${m.id}">${escapeHtml(m.map)}</a></td>
          <td>${escapeHtml(m.hero)}</td>
          <td>${QUEUES[m.queue]}</td>
          <td>${focusLabel(m)}</td>
          <td>${flag(m)}</td>
        </tr>`,
          )
          .join("")}
      </tbody>`,
      )
      .join("")}
    </table></div>`;
}

function scopeLabel(item) {
  return item.hero ?? item.role?.toLowerCase() ?? "all heroes";
}

// After logging a game: "saved Colosseo · edit", so a typo is one click away.
async function savedLine(db, url) {
  const id = url.searchParams.get("saved");
  if (!/^\d+$/.test(id ?? "")) return "";

  const m = await db.prepare(
    "SELECT m.id, mp.name AS map FROM matches m JOIN maps mp ON mp.id = m.map_id WHERE m.id = ?",
  ).bind(Number(id)).first();

  return m
    ? `<p>saved <a href="/ow/matches/${m.id}">${escapeHtml(m.map)}</a> · <a href="/ow/matches/${m.id}/edit">edit</a></p>`
    : "";
}

export async function renderHome(request, env, url) {
  const db = env.OW_DB;
  const admin = await isAuthenticated(request, env);
  const logForm = admin ? `${await savedLine(db, url)}${await newMatchForm(env)}` : "";
  const [totals, recent, recentHeroes, { practice, schedules }] = await Promise.all([
    db.prepare(
      `SELECT count(*) AS games, count(DISTINCT played_on) AS days,
         coalesce(sum(NOT is_complete), 0) AS incomplete,
         coalesce(sum(trim(coalesce(note, '')) != '' AND note_reviewed_at IS NULL), 0) AS notes
       FROM matches_v`,
    ).first(),
    db.prepare(
      `SELECT ${MATCH_COLUMNS} ${MATCH_FROM}
       WHERE m.played_on >= (SELECT min(d) FROM (
         SELECT DISTINCT played_on AS d FROM matches ORDER BY d DESC LIMIT 2))
       ORDER BY m.played_on DESC, m.id DESC`,
    ).all(),
    db.prepare(
      "SELECT DISTINCT main_hero_id AS id FROM matches WHERE played_on >= date(?, ?)",
    ).bind(today(), `-${RECENT_DAYS} days`).all(),
    itemsWithSchedules(db),
  ]);

  if (!totals.games) {
    return page("ow", `<p class="muted">nothing logged yet.</p>
    ${admin ? `<p><a href="/ow/import">import from the sheet</a></p>${logForm}` : ""}`);
  }

  const incomplete = totals.incomplete
    ? ` · <a href="/ow/matches?incomplete=1">${totals.incomplete} incomplete</a>`
    : "";
  const notes = admin && totals.notes
    ? ` · <a href="/ow/notes">${totals.notes} old ${totals.notes === 1 ? "note" : "notes"} to review</a>`
    : "";

  return page(
    "ow",
    `${logForm}
    <p>${totals.games} games over ${totals.days} play days${incomplete}${notes}</p>

    ${practicingList(practice, schedules, new Set(recentHeroes.results.map((h) => h.id)))}
    <p><a href="/ow/items">all practice items</a> · <a href="/ow/cards">all cards</a> · <a href="/ow/stats">stats</a></p>

    ${dayGroups(recent.results)}
    <p><a href="/ow/matches">all games</a></p>`,
  );
}

// Items to practice now. Hero items for heroes not played in the last
// RECENT_DAYS days wait out of sight: they come up when that hero is picked.
function practicingList(practice, schedules, recentHeroIds) {
  const shown = practice.filter((i) => !i.hero_id || recentHeroIds.has(i.hero_id));
  const waiting = practice.length - shown.length;

  return `
    <h2>practicing</h2>
    ${shown.length
      ? `<ul>${shown
        .map((i) => `<li><a href="/ow/items/${i.id}">${itemName(i)}</a> <span class="muted">· ${escapeHtml(scopeLabel(i))} · ${escapeHtml(stateLabel(schedules.get(i.id)))}</span></li>`)
        .join("")}</ul>`
      : `<p class="muted">nothing to practice right now.</p>`}
    ${waiting ? `<p class="muted">${waiting} more for heroes you haven't played in ${RECENT_DAYS} days</p>` : ""}`;
}

// Filters come from the query string; anything malformed is ignored.
function readFilters(url) {
  const q = url.searchParams;
  const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v : "");
  const id = (v) => (/^\d+$/.test(v ?? "") ? Number(v) : null);

  return {
    from: date(q.get("from")),
    to: date(q.get("to")),
    hero: id(q.get("hero")),
    map: id(q.get("map")),
    queue: q.get("queue") in QUEUES ? q.get("queue") : "",
    incomplete: q.get("incomplete") === "1",
  };
}

const option = (value, label, selected) =>
  `<option value="${escapeHtml(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;

export async function renderMatches(env, url) {
  const db = env.OW_DB;
  const f = readFilters(url);
  const where = [];
  const binds = [];

  if (f.from) { where.push("m.played_on >= ?"); binds.push(f.from); }
  if (f.to) { where.push("m.played_on <= ?"); binds.push(f.to); }
  if (f.hero) { where.push("m.main_hero_id = ?"); binds.push(f.hero); }
  if (f.map) { where.push("m.map_id = ?"); binds.push(f.map); }
  if (f.queue) { where.push("m.queue = ?"); binds.push(f.queue); }
  if (f.incomplete) where.push("NOT m.is_complete");

  const [matches, heroes, maps] = await Promise.all([
    db.prepare(
      `SELECT ${MATCH_COLUMNS} ${MATCH_FROM}
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY m.played_on DESC, m.id DESC`,
    ).bind(...binds).all(),
    db.prepare(
      "SELECT DISTINCT h.id, h.name FROM matches m JOIN heroes h ON h.id = m.main_hero_id ORDER BY h.name",
    ).all(),
    db.prepare(
      "SELECT DISTINCT mp.id, mp.name FROM matches m JOIN maps mp ON mp.id = m.map_id ORDER BY mp.name",
    ).all(),
  ]);

  const form = `
    <form method="get" action="/ow/matches" class="filters">
      <select name="hero" aria-label="hero">${option("", "any hero", !f.hero)}${heroes.results
        .map((h) => option(h.id, h.name, h.id === f.hero)).join("")}</select>
      <select name="map" aria-label="map">${option("", "any map", !f.map)}${maps.results
        .map((m) => option(m.id, m.name, m.id === f.map)).join("")}</select>
      <select name="queue" aria-label="queue">${option("", "any queue", !f.queue)}${Object.entries(QUEUES)
        .map(([value, label]) => option(value, label, value === f.queue)).join("")}</select>
      <input type="date" name="from" value="${f.from}" aria-label="from">
      <input type="date" name="to" value="${f.to}" aria-label="to">
      <label><input type="checkbox" name="incomplete" value="1"${f.incomplete ? " checked" : ""}> incomplete</label>
      <button type="submit">filter</button> <a href="/ow/matches">clear</a>
    </form>`;

  const n = matches.results.length;

  return page(
    "games",
    `${form}
    <p class="muted">${n} ${n === 1 ? "game" : "games"}</p>
    ${dayGroups(matches.results)}`,
  );
}

export async function renderMatch(request, env, id) {
  const m = await env.OW_DB.prepare(`SELECT ${MATCH_COLUMNS} ${MATCH_FROM} WHERE m.id = ?`)
    .bind(id)
    .first();

  if (!m) return notFound();

  const [opponents, lessons, graded] = await Promise.all([
    env.OW_DB.prepare(
      "SELECT h.name FROM match_opponents o JOIN heroes h ON h.id = o.hero_id WHERE o.match_id = ? ORDER BY h.name",
    ).bind(id).all().then((r) => r.results),
    env.OW_DB.prepare(
      `SELECT c.id, c.kind, c.body, mp.name AS map, h.name AS vs FROM cards c
       LEFT JOIN maps mp ON mp.id = c.map_id LEFT JOIN heroes h ON h.id = c.vs_hero_id
       WHERE c.source_match_id = ? ORDER BY c.id`,
    ).bind(id).all().then((r) => r.results),
    env.OW_DB.prepare(
      `SELECT r.grade, c.id, c.kind, c.body, mp.name AS map, h.name AS vs FROM card_reviews r
       JOIN cards c ON c.id = r.card_id
       LEFT JOIN maps mp ON mp.id = c.map_id LEFT JOIN heroes h ON h.id = c.vs_hero_id
       WHERE r.match_id = ? ORDER BY c.kind, c.id`,
    ).bind(id).all().then((r) => r.results),
  ]);

  const stack = m.stack_size === 1 ? "solo" : `stack of ${m.stack_size}`;
  const result = { W: "win", L: "loss", D: "draw" }[m.result] ?? "not recorded";
  const focus = m.focus_item_id
    ? `<p>${escapeHtml(m.focus_title)}${m.focus_total === null ? "" : ` <span class="muted">· ${ratio(m)}</span>`}</p>
    ${m.focus_note ? `<div class="body">${renderBody(m.focus_note)}</div>` : ""}`
    : `<p class="muted">no focus this game</p>`;

  return page(
    `${m.map}, ${m.played_on}`,
    `<h2>${m.played_on} ${weekday(m.played_on)} · <a href="/ow/maps/${m.map_id}">${escapeHtml(m.map)}</a></h2>
    <p>${escapeHtml(m.hero)} <span class="muted">(${m.role.toLowerCase()})</span> · ${escapeHtml(m.mode_type.toLowerCase())} · ${QUEUES[m.queue]} · ${stack} · ${result}</p>
    ${m.is_complete ? "" : `<p class="muted"><span class="flag">○</span> needs ${andList(missing(m))}: left out of game stats until then</p>`}

    ${opponents.length ? `<p class="muted">vs ${opponents.map((o) => escapeHtml(o.name)).join(", ")}</p>` : ""}

    <h2>lessons</h2>
    ${lessons.length
      ? `<ul>${lessons.map((c) => `<li><span class="muted">${escapeHtml(cardLabel(c))}</span> <a href="/ow/cards/${c.id}">${escapeHtml(c.body)}</a></li>`).join("")}</ul>`
      : `<p class="muted">no lessons from this game yet</p>`}
    ${m.note?.trim() ? `<p class="muted">old note</p><div class="body">${renderBody(m.note)}</div>` : ""}
    ${graded.length ? `
    <h2>cards graded</h2>
    <ul>${graded.map((c) => `<li><strong>${GRADE_WORDS[c.grade]}</strong> <span class="muted">${escapeHtml(cardLabel(c))}</span> <a href="/ow/cards/${c.id}">${escapeHtml(c.body)}</a></li>`).join("")}</ul>` : ""}

    <h2>focus</h2>
    ${focus}

    <p>${(await isAuthenticated(request, env)) ? `<a href="/ow/matches/${m.id}/edit">edit</a> · ` : ""}<a href="/ow/matches">all games</a></p>`,
  );
}

export async function renderItems(request, env) {
  const admin = await isAuthenticated(request, env);
  const { items, schedules, practice } = await itemsWithSchedules(env.OW_DB);
  const scheduled = items
    .filter((i) => schedules.get(i.id).status === "scheduled")
    .sort((a, b) => schedules.get(a.id).due.localeCompare(schedules.get(b.id).due));

  const entry = (i) => `
    <section class="item">
      <a href="/ow/items/${i.id}"><strong>${escapeHtml(i.title)}</strong></a>${admin ? ` <a href="/ow/items/${i.id}/edit" class="muted">edit</a>` : ""}
      <div class="muted">${i.short_name ? `${escapeHtml(i.short_name)} · ` : ""}${escapeHtml(scopeLabel(i))} · ${i.direction === "decrease" ? "break a habit" : "build a habit"} · goal ${i.goal_pct}% · ${escapeHtml(stateLabel(schedules.get(i.id)))}</div>
    </section>`;

  return page(
    "practice items",
    `${items.length ? "" : `<p class="muted">no practice items yet.</p>`}
    ${practice.length ? `<h2>practicing</h2>${practice.map(entry).join("")}` : ""}
    ${scheduled.length ? `<h2>scheduled</h2>${scheduled.map(entry).join("")}` : ""}
    ${admin ? `<p><a href="/ow/items/new">new practice item</a></p>` : ""}`,
  );
}

const pctOf = (x) => `${Math.round(100 * x)}%`;

// Does this item's per-game % go with winning? Bands by distance from the
// goal always; the correlation and the fitted win chance only once there's
// enough data for them to mean something.
function winSection(goal, games) {
  const a = habitVsWins(goal, games);
  const left = [
    a.noResult ? `${a.noResult} without a result` : "",
    a.draws ? `${a.draws} ${a.draws === 1 ? "draw" : "draws"}` : "",
  ].filter(Boolean);
  const leftOut = left.length ? `<p class="muted">left out: ${left.join(", ")}</p>` : "";

  if (!a.games) {
    return `<h2>wins</h2>
    <p class="muted">no counted games with this focus have a win or loss yet.</p>${leftOut}`;
  }

  const rows = a.bands.map((b) => `
      <tr>
        <td>${b.label}</td>
        <td>${b.games || ""}</td>
        <td>${b.games ? `${b.wins}–${b.losses}` : ""}</td>
        <td>${b.games ? pctOf(b.wins / b.games) : ""}</td>
      </tr>`).join("");

  let reading;
  if (!a.enough) {
    reading = `<p class="muted">the link to winning and a threshold check need ${MIN_GAMES} games with a win or loss, at least ${MIN_EACH} of each: ${a.games} so far (${a.wins}–${a.losses}).</p>`;
  } else {
    const c = a.correlation;
    const link = !c ? "no variation to compare yet"
      : c.low > 0 ? "higher % went with more wins"
      : c.high < 0 ? "higher % went with fewer wins"
      : "no clear link yet";
    const r = (x) => x.toFixed(2).replace("-", "−");
    const crossing = a.fit.crossing === null
      ? "win chance doesn't rise with this item's %"
      : `50% win chance at ${Math.round(a.fit.crossing)}%`;
    reading = `
    <p>${link}${c ? ` <span class="muted">(r ${r(c.r)}, 95% range ${r(c.low)} to ${r(c.high)}, ${a.games} games)</span>` : ""}</p>
    <p>win chance at your ${goal}% goal: ${pctOf(a.fit.atGoal)} · ${crossing}</p>`;
  }

  return `<h2>wins</h2>
    <div class="scroll"><table class="games">
      <tr class="head"><th>vs ${goal}% goal</th><th>games</th><th>W–L</th><th>win %</th></tr>${rows}
    </table></div>
    ${reading}
    ${leftOut}`;
}

const EVENTS = { learned: "learned", easy: "easy", good: "good", hard: "hard", lapse: "lapse" };

export async function renderItem(request, env, id) {
  const db = env.OW_DB;
  const item = await db.prepare(
    `SELECT p.*, h.name AS hero FROM practice_items p
     LEFT JOIN heroes h ON h.id = p.hero_id WHERE p.id = ?`,
  ).bind(id).first();
  if (!item) return notFound();

  const games = (await db.prepare(
    `SELECT played_on, focus_correct AS correct, focus_total AS total, result FROM matches
     WHERE focus_item_id = ? AND focus_total IS NOT NULL ORDER BY played_on, id`,
  ).bind(id).all()).results;
  const state = scheduleItem(item, games, today());

  // One row per play day with counted attempts; 2-day % pools it with the
  // previous such day, as learning does.
  const days = [];
  for (const g of games.filter((x) => x.total > 0)) {
    if (days.at(-1)?.date !== g.played_on) days.push({ date: g.played_on, games: 0, correct: 0, total: 0 });
    Object.assign(days.at(-1), {
      games: days.at(-1).games + 1,
      correct: days.at(-1).correct + g.correct,
      total: days.at(-1).total + g.total,
    });
  }
  const pct = (c, t) => `${Math.round((100 * c) / t)}%`;
  const events = new Map(state.history.map((h) => [h.date, h]));

  const rows = days.map((d, n) => {
    const prev = days[n - 1];
    const event = events.get(d.date);
    return `
      <tr>
        <td>${d.date}</td>
        <td>${d.games}</td>
        <td>${d.correct}/${d.total}</td>
        <td>${pct(d.correct, d.total)}</td>
        <td>${prev ? pct(d.correct + prev.correct, d.total + prev.total) : ""}</td>
        <td>${event ? `${EVENTS[event.event]}${event.interval ? ` → ${event.interval}d` : ""}` : ""}</td>
      </tr>`;
  }).join("");

  const status = {
    learning: "learning: needs 2 play days at the goal, at least 5 games between them",
    due: `review due${state.overdue ? ` (${state.overdue} ${state.overdue === 1 ? "day" : "days"} over)` : ""}: the next game with this focus counts`,
    scheduled: `next review ${state.due} (${state.interval}-day interval${state.mature ? ", mature" : ""})`,
  }[state.status];

  const admin = await isAuthenticated(request, env);

  return page(
    item.short_name ?? "practice item",
    `<h2>${escapeHtml(item.title)}</h2>
    <p class="muted">${escapeHtml(scopeLabel(item))} · ${item.direction === "decrease" ? "break a habit" : "build a habit"} · goal ${item.goal_pct}%</p>
    <p>${escapeHtml(status)}</p>
    ${item.success_def ? `<p><span class="muted">success:</span> ${escapeHtml(item.success_def)}</p>` : ""}
    ${item.failure_def ? `<p><span class="muted">failure:</span> ${escapeHtml(item.failure_def)}</p>` : ""}

    ${days.length ? percentChart({
      label: `daily and 2-day % against the ${item.goal_pct}% goal`,
      goal: item.goal_pct / 100,
      series: [
        { kind: "dots", points: days.map((d) => ({ value: d.correct / d.total, title: `${d.date}: ${pct(d.correct, d.total)} that day` })) },
        { kind: "line", points: days.map((d, n) => {
          const p = days[n - 1];
          return p ? { value: (d.correct + p.correct) / (d.total + p.total), title: `${d.date}: ${pct(d.correct + p.correct, d.total + p.total)} over 2 days` } : { value: null };
        }) },
      ],
    }) : ""}
    ${days.length ? `<p class="muted legend">dots: each day's % · line: 2-day % · dashed: goal</p>` : ""}
    ${days.length
      ? `<div class="scroll"><table class="games">
      <tr class="head"><th>date</th><th>games</th><th>correct/total</th><th>day %</th><th>2-day %</th><th>schedule</th></tr>${rows}
    </table></div>`
      : `<p class="muted">no counted games yet.</p>`}

    ${winSection(item.goal_pct, games)}

    <p>${admin ? `<a href="/ow/items/${item.id}/edit">edit</a> · ` : ""}<a href="/ow/items">all practice items</a></p>`,
  );
}

import { escapeHtml } from "../shared/html.js";
import { addDays, daysBetween, today } from "./dates.js";
import { percentChart } from "./chart.js";
import { activity, breakdown, calendar, heroDeltas, rolling, windows } from "./stats.js";
import { filterFields, filterGames, filterQuery, readFilters } from "./filters.js";
import { DROP_EMPTY, FORMATS, MODES, TIP_SCRIPT, modeOf, page } from "./view.js";
import { heroSection } from "./hero-section.js";

const pct = (x) => (x === null ? "" : `${Math.round(100 * x)}%`);
const num = (x) => (x === null ? "–" : String(Math.round(x * 10) / 10));
const short = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8))}`;
const option = (value, label, selected) =>
  `<option value="${escapeHtml(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v : "");

// Highest win % first; then more games; no win or loss yet goes last.
const byWinRate = (rows) => [...rows].sort((a, b) =>
  (b.winRate ?? -1) - (a.winRate ?? -1) || b.games - a.games || String(a.key).localeCompare(String(b.key)));

// Calendar cells darken with the day's game count.
const shade = (n) => (n >= 8 ? 4 : n >= 5 ? 3 : n >= 3 ? 2 : n >= 1 ? 1 : 0);

export async function renderStats(env, url) {
  const db = env.OW_DB;
  const now = today();
  const [everything, seasons] = await Promise.all([
    db.prepare(
      `SELECT m.id, m.played_on, m.format, m.competitive, m.stack_size, m.result, m.is_complete,
         m.main_hero_id AS hero_id, h.name AS hero, h.role, mp.id AS map_id, mp.name AS map, mp.mode_type
       FROM matches_v m JOIN heroes h ON h.id = m.main_hero_id JOIN maps mp ON mp.id = m.map_id
       ORDER BY m.played_on, m.id`,
    ).all().then((r) => r.results),
    db.prepare("SELECT id, name, starts_on, ends_on FROM seasons ORDER BY starts_on").all().then((r) => r.results),
  ]);

  if (!everything.length) return page("stats", `<p class="muted">nothing logged yet.</p>`);

  // The filters apply to the whole page; the range only to the breakdown.
  const q = url.searchParams;
  const f = readFilters(q);
  const games = filterGames(f, everything);
  const first = everything[0].played_on;
  const dates = games.map((g) => g.played_on);
  const presets = windows(now, seasons, first);

  // Activity: every game, complete or not; it's about when you played.
  const activityRows = presets.map((w) => {
    const a = activity(dates, w);
    return `<tr><td>${w.label}</td><td class="num">${a.playDays}</td><td class="num">${pct(a.share)}</td><td class="num">${a.games}</td><td class="num">${num(a.median)}</td><td class="num">${num(a.perWeek)}</td></tr>`;
  }).join("");

  // From the first game's week, up to 12 weeks.
  const span = Math.floor((daysBetween(first, now) + new Date(`${first}T00:00:00Z`).getUTCDay()) / 7) + 1;
  const weeks = calendar(dates, now, Math.min(span, 12)).map((w) => `
      <tr><td>${short(w.start)}–${short(w.end)}</td>${w.days
        .map((n, i) => `<td class="num${n ? ` n${shade(n)}` : ""}" title="${addDays(w.start, i)}">${n === null ? "" : n || "·"}</td>`)
        .join("")}<td class="num">${num(w.median)}</td></tr>`).join("");

  // Breakdowns: complete games only, in the chosen range.
  const ranges = [
    ...presets.filter((w) => w.key !== "all" && !w.key.startsWith("s")),
    ...seasons.filter((s) => s.starts_on <= now).reverse().map((s) => ({ key: `s${s.id}`, label: s.name.toLowerCase(), from: s.starts_on, to: s.ends_on })),
    { key: "all", label: "all time", from: first, to: now },
  ];
  const custom = date(q.get("from")) || date(q.get("to"));
  const range = custom
    ? { key: "", from: date(q.get("from")) || first, to: date(q.get("to")) || now }
    : ranges.find((r) => r.key === q.get("range")) ?? ranges.find((r) => r.key === "30d");

  const inRange = games.filter((g) => g.played_on >= range.from && g.played_on <= range.to);
  const counted = inRange.filter((g) => g.is_complete);
  const left = inRange.length - counted.length;

  const record = (r) => (r.W + r.L + r.D ? `${r.W}–${r.L}${r.D ? `–${r.D}` : ""}` : "");
  const section = (title, rows, label = (r) => escapeHtml(r.key)) => rows.length ? `
      <tr class="day"><th colspan="5">${title}</th></tr>
      ${rows.map((r) => `<tr><td>${label(r)}</td><td class="num">${r.games}</td><td class="num">${pct(r.share)}</td><td class="num">${record(r)}</td><td class="num">${pct(r.winRate)}</td></tr>`).join("")}` : "";
  const mapIds = new Map(games.map((g) => [g.map, g.map_id]));
  const roleOf = new Map(counted.map((g) => [g.hero, g.role.toLowerCase()]));

  const filters = `
    <form method="get" action="/ow/stats" class="filters" ${DROP_EMPTY}>
      ${filterFields(f, everything)}
      <span class="muted">breakdown:</span>
      <select name="range" aria-label="breakdown range">${ranges.map((r) => option(r.key, r.label, r.key === range.key)).join("")}</select>
      <input type="date" name="from" value="${custom ? range.from : ""}" aria-label="from">
      <input type="date" name="to" value="${custom ? range.to : ""}" aria-label="to">
      <button type="submit">show</button> <a href="/ow/stats">clear</a>
    </form>`;

  // Trends: complete games, over their own windows.
  const complete = games.filter((g) => g.is_complete);
  const deltas = heroDeltas(complete, now);
  const cell = (r) => `<td class="num">${r?.games ?? ""}</td><td class="num">${r ? pct(r.winRate) : ""}</td>`;
  const deltaRows = deltas.map((d) => `<tr><td>${escapeHtml(d.hero)}</td>${cell(d.before)}${cell(d.now)}</tr>`).join("");
  const roles = ["Tank", "Damage", "Support"].map((role) => {
    const results = complete.filter((g) => g.role === role).map((g) => g.result);
    const decided = results.filter((r) => r === "W" || r === "L").length;
    if (!decided) return "";
    const line = rolling(results);
    const name = role.toLowerCase();
    if (!line.length) return `<p class="muted">${name}: ${decided} ${decided === 1 ? "win or loss" : "wins and losses"} so far; the line starts at 20.</p>`;
    return `<p>${name} <span class="muted">· last 20: ${pct(line.at(-1))}</span></p>
    ${percentChart({ label: `${name} win rate over the last 20 games`, series: [{ kind: "line", points: line.map((v, i) => ({ value: v, title: `games ${i + 1}–${i + 20}: ${pct(v)}` })) }] })}`;
  }).join("");

  return page(
    "stats",
    `${filters}
    ${Object.values(f).some(Boolean) ? `<p class="muted">${games.length} of ${everything.length} games match. <a href="/ow/stats">show all</a></p>` : ""}

    <h2>activity</h2>
    <div class="scroll"><table class="games">
      <tr class="head"><th></th><th class="num">days</th><th class="num">%</th><th class="num">games</th><th class="num">games/day</th><th class="num">days/wk</th></tr>
      ${activityRows}
    </table></div>
    <p class="muted">days you played, as a share of the range; median games on a play day; play days per week. Every game counts here, complete or not.</p>

    <div class="scroll"><table class="games cal">
      <tr class="head"><th>week</th>${["s", "m", "t", "w", "t", "f", "s"].map((d) => `<th class="num">${d}</th>`).join("")}<th class="num">median</th></tr>
      ${weeks}
    </table></div>

    ${await heroSection(db, games)}

    <h2>breakdown</h2>
    <p class="muted">${range.from} to ${range.to} · ${counted.length} ${counted.length === 1 ? "game" : "games"}${left ? ` · <a href="/ow/matches?incomplete=1&amp;from=${range.from}&amp;to=${range.to}${filterQuery(f)}">${left} incomplete</a> left out` : ""}</p>
    ${counted.length ? `<div class="scroll"><table class="games breakdown">
      <tr class="head"><th></th><th class="num">games</th><th class="num">share</th><th class="num">w–l</th><th class="num">win %</th></tr>
      ${f.role || f.hero ? "" : section("role", breakdown(counted, (g) => g.role.toLowerCase()))}
      ${f.hero ? "" : section("hero", breakdown(counted, (g) => g.hero), (r) => `${escapeHtml(r.key)} <span class="muted">${roleOf.get(r.key)}</span>`)}
      ${f.format ? "" : section("format", breakdown(counted, (g) => FORMATS[g.format]))}
      ${f.mode ? "" : section("comp or qp", breakdown(counted, (g) => MODES[modeOf(g)]))}
      ${section("group", breakdown(counted, (g) => (g.stack_size === 1 ? "solo" : `stack of ${g.stack_size}`)))}
      ${f.maptype || f.map ? "" : section("map type", byWinRate(breakdown(counted, (g) => g.mode_type.toLowerCase())))}
      ${f.map ? "" : section("map", byWinRate(breakdown(counted, (g) => g.map)), (r) => `<a href="/ow/maps/${mapIds.get(r.key)}">${escapeHtml(r.key)}</a>`)}
    </table></div>
    <p class="muted">win % leaves out draws.</p>` : ""}

    <h2>trends</h2>
    ${deltas.length ? `<div class="scroll"><table class="games">
      <tr class="head"><th></th><th class="num" colspan="2">30 days before</th><th class="num" colspan="2">last 30 days</th></tr>
      <tr class="head"><th>hero</th><th class="num">games</th><th class="num">win %</th><th class="num">games</th><th class="num">win %</th></tr>
      ${deltaRows}
    </table></div>` : `<p class="muted">no complete games in the last 60 days.</p>`}
    <p class="muted">Win rate over each 20 games with a result, by role. Complete games.</p>
    ${roles || `<p class="muted">no wins or losses yet.</p>`}
    ${TIP_SCRIPT}`,
  );
}

// Filters shared by /ow/stats and /ow/matches: any mix of hero, role, map,
// map type, format, comp or quick play, and solo or stacked. Games are
// filtered in JS: rows need hero_id, hero, role, map_id, map, mode_type,
// format, competitive and stack_size.
import { escapeHtml } from "../shared/html.js";
import { FORMATS, MODES, modeOf } from "./view.js";

const ROLES = ["Tank", "Damage", "Support"];
const GROUPS = { solo: "solo", stacked: "stacked" };

// From the query string; anything malformed is ignored.
export function readFilters(q) {
  const id = (v) => (/^\d+$/.test(v ?? "") ? Number(v) : null);
  const pick = (v, allowed) => (allowed.includes(v) ? v : "");
  return {
    hero: id(q.get("hero")),
    role: pick(q.get("role"), ROLES),
    map: id(q.get("map")),
    maptype: /^[A-Za-z ]{1,20}$/.test(q.get("maptype") ?? "") ? q.get("maptype") : "",
    format: pick(q.get("format"), Object.keys(FORMATS)),
    mode: pick(q.get("mode"), Object.keys(MODES)),
    group: pick(q.get("group"), Object.keys(GROUPS)),
  };
}

export const filterGames = (f, games) => games.filter((g) =>
  (!f.hero || g.hero_id === f.hero)
  && (!f.role || g.role === f.role)
  && (!f.map || g.map_id === f.map)
  && (!f.maptype || g.mode_type === f.maptype)
  && (!f.format || g.format === f.format)
  && (!f.mode || modeOf(g) === f.mode)
  && (!f.group || (f.group === "solo") === (g.stack_size === 1)));

// The set filters as a query string ("&hero=3&mode=comp"), for links.
export const filterQuery = (f) =>
  Object.entries(f).filter(([, v]) => v).map(([k, v]) => `&amp;${k}=${encodeURIComponent(v)}`).join("");

// The selects. Heroes, maps and map types are the ones in `games` (pass
// every game, not the filtered ones, so a choice can always be changed).
export function filterFields(f, games) {
  const option = (value, label, selected) =>
    `<option value="${escapeHtml(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const distinct = (key, label) => [...new Map(games.map((g) => [g[key], g[label]]))].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const select = (name, any, options, current) =>
    `<select name="${name}" aria-label="${name}">${option("", any, !current)}${options.map(([v, l]) => option(v, l, v === current)).join("")}</select>`;

  return [
    select("hero", "any hero", distinct("hero_id", "hero"), f.hero),
    select("role", "any role", ROLES.map((r) => [r, r.toLowerCase()]), f.role),
    select("map", "any map", distinct("map_id", "map"), f.map),
    select("maptype", "any map type", distinct("mode_type", "mode_type").map(([v]) => [v, v.toLowerCase()]), f.maptype),
    select("format", "any format", Object.entries(FORMATS), f.format),
    select("mode", "comp or qp", Object.entries(MODES), f.mode),
    select("group", "solo or stacked", Object.entries(GROUPS), f.group),
  ].join("\n      ");
}

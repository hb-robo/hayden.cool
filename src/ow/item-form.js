import { escapeHtml } from "../shared/html.js";

const ROLES = ["Tank", "Damage", "Support"];
const key = (value) => String(value ?? "").trim().toLowerCase();

// Scope is one select: "all", "role:Tank", or "hero:12".
export function scopeValue(item) {
  if (item.hero_id) return `hero:${item.hero_id}`;
  if (item.role) return `role:${item.role}`;
  return "all";
}

export function itemToValues(item) {
  const s = (v) => (v === null || v === undefined ? "" : String(v));
  return {
    title: s(item.title),
    short_name: s(item.short_name),
    scope: scopeValue(item),
    direction: s(item.direction),
    goal_pct: s(item.goal_pct),
    min_attempts: s(item.min_attempts),
    status: s(item.status),
    success_def: s(item.success_def),
    failure_def: s(item.failure_def),
  };
}

export const NEW_ITEM = {
  title: "",
  short_name: "",
  scope: "all",
  direction: "decrease",
  goal_pct: "75",
  min_attempts: "10",
  status: "in_progress",
  success_def: "",
  failure_def: "",
};

// Validates against the schema's rules, plus case-insensitive uniqueness
// for title and short name (the database's UNIQUE is case-sensitive).
// `items` are the existing items; `id` is the one being edited, if any.
export function parseItemForm(form, { heroes, items, id = null }) {
  const field = (name) => String(form.get(name) ?? "").trim();
  const values = {
    title: field("title"),
    short_name: field("short_name"),
    scope: field("scope"),
    direction: field("direction"),
    goal_pct: field("goal_pct"),
    min_attempts: field("min_attempts"),
    status: field("status"),
    success_def: String(form.get("success_def") ?? ""),
    failure_def: String(form.get("failure_def") ?? ""),
  };
  const errors = {};
  const others = items.filter((i) => i.id !== id);

  if (!values.title) errors.title = "required";
  else if (others.some((i) => key(i.title) === key(values.title))) errors.title = "another item has this title";

  if (values.short_name.length > 16) errors.short_name = "16 characters at most";
  else if (values.short_name && others.some((i) => key(i.short_name) === key(values.short_name))) {
    errors.short_name = "another item uses this";
  }

  let heroId = null;
  let role = null;
  if (values.scope.startsWith("hero:")) {
    heroId = Number(values.scope.slice(5));
    if (!heroes.some((h) => h.id === heroId)) errors.scope = "unknown hero";
  } else if (values.scope.startsWith("role:")) {
    role = values.scope.slice(5);
    if (!ROLES.includes(role)) errors.scope = "unknown role";
  } else if (values.scope !== "all") {
    errors.scope = "pick who this applies to";
  }

  if (!["increase", "decrease"].includes(values.direction)) errors.direction = "build or break";

  const goal = Number(values.goal_pct);
  if (!Number.isInteger(goal) || goal < 1 || goal > 100) errors.goal_pct = "1 to 100";

  const min = Number(values.min_attempts);
  if (!Number.isInteger(min) || min < 1) errors.min_attempts = "at least 1";

  if (!["in_progress", "complete"].includes(values.status)) errors.status = "in progress or complete";

  const row = {
    title: values.title,
    short_name: values.short_name || null,
    hero_id: heroId,
    role,
    success_def: values.success_def.trim() ? values.success_def : null,
    failure_def: values.failure_def.trim() ? values.failure_def : null,
    direction: values.direction,
    goal_pct: goal,
    min_attempts: min,
    status: values.status,
  };

  return { values, errors, row };
}

const err = (errors, name) =>
  errors[name] ? ` <span class="error">${escapeHtml(errors[name])}</span>` : "";

export function renderItemForm({ values, errors = {}, heroes, action, submit }) {
  const v = (name) => escapeHtml(values[name] ?? "");
  const option = (value, label, selected) =>
    `<option value="${escapeHtml(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;

  // Heroes grouped by role; typing a name in the open select jumps to it.
  const scopeOptions = [
    option("all", "all heroes", values.scope === "all"),
    `<optgroup label="roles">${ROLES.map((r) => option(`role:${r}`, r.toLowerCase(), values.scope === `role:${r}`)).join("")}</optgroup>`,
    ...ROLES.map(
      (r) => `<optgroup label="${r.toLowerCase()}">${heroes
        .filter((h) => h.role === r)
        .map((h) => option(`hero:${h.id}`, h.name, values.scope === `hero:${h.id}`))
        .join("")}</optgroup>`,
    ),
  ].join("");

  return `
    <form method="post" action="${escapeHtml(action)}" class="ow-form">
      <label for="if-title">item</label>
      <input id="if-title" type="text" name="title" value="${v("title")}" required${values.title ? "" : " autofocus"}>${err(errors, "title")}

      <div class="row">
        <label>short name <input type="text" name="short_name" value="${v("short_name")}" maxlength="16" class="short"></label>${err(errors, "short_name")}
        <label>applies to <select name="scope">${scopeOptions}</select></label>${err(errors, "scope")}
      </div>
      <div class="row">
        <label><select name="direction">${option("decrease", "break a habit", values.direction === "decrease")}${option("increase", "build a habit", values.direction === "increase")}</select></label>${err(errors, "direction")}
        <label>goal % <input type="number" name="goal_pct" min="1" max="100" value="${v("goal_pct")}" class="narrow"></label>${err(errors, "goal_pct")}
        <label>min attempts <input type="number" name="min_attempts" min="1" value="${v("min_attempts")}" class="narrow"></label>${err(errors, "min_attempts")}
        <label><select name="status">${option("in_progress", "in progress", values.status === "in_progress")}${option("complete", "complete", values.status === "complete")}</select></label>${err(errors, "status")}
      </div>

      <label for="if-success">what counts as a success</label>
      <textarea id="if-success" name="success_def" rows="2">${v("success_def")}</textarea>
      <label for="if-failure">what counts as a failure</label>
      <textarea id="if-failure" name="failure_def" rows="2">${v("failure_def")}</textarea>

      <p><button type="submit">${escapeHtml(submit)}</button></p>
    </form>`;
}

import { escapeHtml, layout } from "../shared/html.js";
import { htmlResponse } from "../shared/http.js";

// Each section of the site. Add a line here when a new one ships.
const SECTIONS = [
  { name: "blog", href: "/blog", blurb: "a microblog about my life" },
  { name: "ow", href: "/ow", blurb: "overwatch practice tracker" },
];

export function renderHome() {
  const list = SECTIONS.map(
    (section) => `
      <li>
        <a href="${escapeHtml(section.href)}">${escapeHtml(section.name)}</a>
        <div class="muted">${escapeHtml(section.blurb)}</div>
      </li>`,
  ).join("");

  return htmlResponse(
    layout({
      title: "hayden.cool",
      body: `<ul class="sections">${list}
    </ul>`,
    }),
  );
}

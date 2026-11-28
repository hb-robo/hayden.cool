export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function escapeXml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function inlineMarkdown(value) {
  return value
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.+?)`/g, "<code>$1</code>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
}

export function renderBody(body) {
  const escaped = escapeHtml(body).replace(/\r\n?/g, "\n");
  return inlineMarkdown(escaped).replace(/\n/g, "<br>\n");
}

export function formatDate(timestamp) {
  return new Date(timestamp * 1000).toISOString().slice(0, 10);
}

export function formatRssDate(timestamp) {
  return new Date(timestamp * 1000).toUTCString();
}

// One page shell for every section. `section` is { name, href } and shows
// as "hayden.cool / name" in the header; omit it on the home page.
export function layout({ title, section = null, description = "", head = "", body }) {
  const crumb = section
    ? ` / <a href="${escapeHtml(section.href)}">${escapeHtml(section.name)}</a>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${description ? `<meta name="description" content="${escapeHtml(description)}">` : ""}
  ${head}
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  <main>
    <header class="site-header">
      <h1><a href="/">hayden.cool</a>${crumb}</h1>
    </header>

    ${body}
  </main>
</body>
</html>`;
}

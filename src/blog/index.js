import { requireAdmin } from "../shared/auth.js";
import {
  escapeHtml,
  escapeXml,
  formatDate,
  formatRssDate,
  inlineMarkdown,
  layout,
  renderBody,
} from "../shared/html.js";
import { redirect } from "../shared/http.js";

const SECTION = { name: "blog", href: "/blog" };

async function getNotes(env) {
  const result = await env.DB.prepare(
    "SELECT id, created_at, title, body FROM blog_notes ORDER BY created_at DESC, id DESC",
  ).all();

  return result.results;
}

async function getNote(env, id) {
  return env.DB.prepare(
    "SELECT id, created_at, title, body FROM blog_notes WHERE id = ?",
  )
    .bind(id)
    .first();
}

async function renderFeed(env) {
  const notes = await getNotes(env);

  const notesHtml = notes
    .map(
      (note) => `
<article id="note-${escapeHtml(note.id)}">
  <header>
    <time datetime="${new Date(note.created_at * 1000).toISOString()}">${escapeHtml(formatDate(note.created_at))}</time>
    ${
      note.title
        ? `<h2>${inlineMarkdown(escapeHtml(note.title))}</h2>`
        : ""
    }
  </header>
  <div class="body">${renderBody(note.body)}</div>
</article>`,
    )
    .join("\n");

  const html = layout({
    title: "blog — hayden.cool",
    section: SECTION,
    description: "a microblog about my life",
    head: `<link rel="alternate" type="application/rss+xml" title="notes" href="/blog/feed.xml">`,
    body: `
    ${notesHtml}

    <footer>
      <a href="/blog/feed.xml">feed.xml</a>
    </footer>`,
  });

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
    },
  });
}

async function renderFeedXml(request, env) {
  const notes = await getNotes(env);
  const origin = new URL(request.url).origin;

  const items = notes
    .map((note) => {
      const id = encodeURIComponent(note.id);
      const title = note.title || formatDate(note.created_at);
      const link = `${origin}/blog#note-${id}`;
      // Keep the pre-/blog URL as the guid so readers don't re-show old posts.
      const guid = `${origin}/?note=${id}#note-${id}`;

      return `    <item>
      <title>${escapeXml(title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="false">${escapeXml(guid)}</guid>
      <pubDate>${escapeXml(formatRssDate(note.created_at))}</pubDate>
    </item>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>notes</title>
    <link>${escapeXml(`${origin}/blog`)}</link>
    <description>Personal notes</description>
${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=UTF-8",
      "Cache-Control": "no-store",
    },
  });
}

function adminPage(notes, editingNote = null) {
  const editor = editingNote
    ? `
      <h2>edit note</h2>
      <form method="post" action="/blog/admin/save">
        <input type="hidden" name="id" value="${escapeHtml(editingNote.id)}">

        <label for="title">title (optional)</label>
        <input id="title" name="title" type="text" value="${escapeHtml(editingNote.title || "")}">

        <label for="body">body</label>
        <textarea id="body" name="body" required>${escapeHtml(editingNote.body)}</textarea>

        <p>
          <button type="submit">save</button>
          <a href="/blog/admin">cancel</a>
        </p>
      </form>
    `
    : `
      <h2>new note</h2>
      <form method="post" action="/blog/admin/publish">
        <label for="title">title (optional)</label>
        <input id="title" name="title" type="text">

        <label for="body">body</label>
        <textarea id="body" name="body" required></textarea>

        <p><button type="submit">publish</button></p>
      </form>
    `;

  const list = notes.length
    ? notes
        .map(
          (note) => `
        <section class="note">
          <div>
            <strong>${escapeHtml(formatDate(note.created_at))}</strong>
            ${note.title ? ` — ${inlineMarkdown(escapeHtml(note.title))}` : ""}
          </div>
          <div class="muted">${escapeHtml(note.body.slice(0, 160))}${
            note.body.length > 160 ? "…" : ""
          }</div>
          <div class="note-actions">
            <a href="/blog/admin/edit?id=${encodeURIComponent(note.id)}">edit</a>
            <form method="post" action="/blog/admin/delete" style="margin:0">
              <input type="hidden" name="id" value="${escapeHtml(note.id)}">
              <button class="danger" type="submit">delete</button>
            </form>
          </div>
        </section>
      `,
        )
        .join("\n")
    : `<p class="muted">No notes yet.</p>`;

  return layout({
    title: "admin — blog",
    section: SECTION,
    body: `
    ${editor}

    <h2>notes</h2>
    ${list}

    <form method="post" action="/logout">
      <button class="danger" type="submit">log out</button>
    </form>`,
  });
}

async function handleAdmin(request, env, url) {
  const authRedirect = await requireAdmin(request, env);
  if (authRedirect) return authRedirect;

  if (request.method === "GET" && url.pathname === "/blog/admin") {
    const notes = await getNotes(env);

    return new Response(adminPage(notes), {
      headers: { "Content-Type": "text/html; charset=UTF-8" },
    });
  }

  if (request.method === "GET" && url.pathname === "/blog/admin/edit") {
    const id = url.searchParams.get("id");

    if (!id) {
      return redirect("/blog/admin");
    }

    const note = await getNote(env, id);

    if (!note) {
      return new Response("Not Found", { status: 404 });
    }

    const notes = await getNotes(env);

    return new Response(adminPage(notes, note), {
      headers: { "Content-Type": "text/html; charset=UTF-8" },
    });
  }

  if (request.method === "POST" && url.pathname === "/blog/admin/publish") {
    const form = await request.formData();
    const title = String(form.get("title") || "").trim();
    const body = String(form.get("body") || "");

    if (!body.trim()) {
      return new Response("Body is required.", { status: 400 });
    }

    await env.DB.prepare(
      "INSERT INTO blog_notes (id, created_at, title, body) VALUES (?, ?, ?, ?)",
    )
      .bind(
        crypto.randomUUID(),
        Math.floor(Date.now() / 1000),
        title || null,
        body,
      )
      .run();

    return redirect("/blog/admin");
  }

  if (request.method === "POST" && url.pathname === "/blog/admin/save") {
    const form = await request.formData();
    const id = String(form.get("id") || "");
    const title = String(form.get("title") || "").trim();
    const body = String(form.get("body") || "");

    if (!id || !body.trim()) {
      return new Response("Invalid note.", { status: 400 });
    }

    await env.DB.prepare(
      "UPDATE blog_notes SET title = ?, body = ? WHERE id = ?",
    )
      .bind(title || null, body, id)
      .run();

    return redirect("/blog/admin");
  }

  if (request.method === "POST" && url.pathname === "/blog/admin/delete") {
    const form = await request.formData();
    const id = String(form.get("id") || "");

    if (!id) {
      return new Response("Invalid note.", { status: 400 });
    }

    await env.DB.prepare("DELETE FROM blog_notes WHERE id = ?").bind(id).run();

    return redirect("/blog/admin");
  }

  return new Response("Not Found", { status: 404 });
}

export async function handleBlog(request, env, url) {
  if (url.pathname === "/blog" && request.method === "GET") {
    return renderFeed(env);
  }

  if (url.pathname === "/blog/feed.xml") {
    return renderFeedXml(request, env);
  }

  if (url.pathname.startsWith("/blog/admin")) {
    return handleAdmin(request, env, url);
  }

  return new Response("Not Found", { status: 404 });
}

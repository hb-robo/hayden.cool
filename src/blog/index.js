import { requireAuth } from "../shared/auth.js";
import {
  escapeHtml,
  escapeXml,
  formatDate,
  formatRssDate,
  inlineMarkdown,
  layout,
  renderBody,
} from "../shared/html.js";
import { htmlResponse, notFound, redirect } from "../shared/http.js";
import { deleteNote, getNote, getNotes, insertNote, updateNote } from "./db.js";

const SECTION = { name: "blog", href: "/blog" };

// ---------- public ----------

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

  return htmlResponse(html, { headers: { "Cache-Control": "no-store" } });
}

async function renderFeedXml(request, env) {
  const notes = await getNotes(env);
  const origin = new URL(request.url).origin;

  const items = notes
    .map((note) => {
      const id = encodeURIComponent(note.id);
      const title = note.title || formatDate(note.created_at);
      const link = `${origin}/blog#note-${id}`;
      // The guid keeps the pre-/blog URL so feed readers don't see every
      // existing post as new. It is an identifier, not a link, hence
      // isPermaLink="false".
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

// ---------- admin ----------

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
  const authRedirect = await requireAuth(request, env);
  if (authRedirect) return authRedirect;

  const path = url.pathname;

  if (request.method === "GET" && path === "/blog/admin") {
    return htmlResponse(adminPage(await getNotes(env)));
  }

  if (request.method === "GET" && path === "/blog/admin/edit") {
    const id = url.searchParams.get("id");

    if (!id) {
      return redirect("/blog/admin");
    }

    const note = await getNote(env, id);

    if (!note) {
      return notFound();
    }

    return htmlResponse(adminPage(await getNotes(env), note));
  }

  if (request.method === "POST" && path === "/blog/admin/publish") {
    const form = await request.formData();
    const title = String(form.get("title") || "").trim();
    const body = String(form.get("body") || "");

    if (!body.trim()) {
      return new Response("Body is required.", { status: 400 });
    }

    await insertNote(env, { title, body });
    return redirect("/blog/admin");
  }

  if (request.method === "POST" && path === "/blog/admin/save") {
    const form = await request.formData();
    const id = String(form.get("id") || "");
    const title = String(form.get("title") || "").trim();
    const body = String(form.get("body") || "");

    if (!id || !body.trim()) {
      return new Response("Invalid note.", { status: 400 });
    }

    await updateNote(env, { id, title, body });
    return redirect("/blog/admin");
  }

  if (request.method === "POST" && path === "/blog/admin/delete") {
    const form = await request.formData();
    const id = String(form.get("id") || "");

    if (!id) {
      return new Response("Invalid note.", { status: 400 });
    }

    await deleteNote(env, id);
    return redirect("/blog/admin");
  }

  return notFound();
}

// ---------- router ----------

export async function handleBlog(request, env, url) {
  const path = url.pathname;

  if (path === "/blog/") {
    return redirect(`/blog${url.search}`, {}, 301);
  }

  if (path === "/blog" && request.method === "GET") {
    return renderFeed(env);
  }

  if (path === "/blog/feed.xml" && request.method === "GET") {
    return renderFeedXml(request, env);
  }

  if (path === "/blog/admin/") {
    return redirect("/blog/admin");
  }

  if (path === "/blog/admin" || path.startsWith("/blog/admin/")) {
    return handleAdmin(request, env, url);
  }

  return notFound();
}

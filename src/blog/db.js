export async function getNotes(env) {
  const result = await env.DB.prepare(
    "SELECT id, created_at, title, body FROM blog_notes ORDER BY created_at DESC, id DESC",
  ).all();

  return result.results;
}

export async function getNote(env, id) {
  return env.DB.prepare(
    "SELECT id, created_at, title, body FROM blog_notes WHERE id = ?",
  )
    .bind(id)
    .first();
}

export async function insertNote(env, { title, body }) {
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
}

export async function updateNote(env, { id, title, body }) {
  await env.DB.prepare(
    "UPDATE blog_notes SET title = ?, body = ? WHERE id = ?",
  )
    .bind(title || null, body, id)
    .run();
}

export async function deleteNote(env, id) {
  await env.DB.prepare("DELETE FROM blog_notes WHERE id = ?").bind(id).run();
}

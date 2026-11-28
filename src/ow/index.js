import { layout } from "../shared/html.js";

// Placeholder until phase 1.
export async function handleOw(request, env, url) {
  if (url.pathname !== "/ow" || request.method !== "GET") {
    return new Response("Not Found", { status: 404 });
  }

  const html = layout({
    title: "ow — hayden.cool",
    section: { name: "ow", href: "/ow" },
    body: `<p class="muted">nothing logged yet.</p>`,
  });

  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=UTF-8" },
  });
}
